// Cloud sync with Supabase: one row per person holding the whole board as JSON.
// Each device keeps working offline; changes from every device are merged, never overwritten.
(function(){
  const cfg = window.SYNC_CONFIG || {};
  const ready = !!(cfg.url && cfg.anonKey && window.supabase && window.supabase.createClient);
  let client = null, user = null, timer = null, busy = false, again = false;
  let status = ready ? 'signed-out' : 'not-set-up', lastSync = 0, lastError = '';

  // ---------- merge two copies of the board ----------
  const SETTINGS = ['goal','year','weeksOff','rate','practice'];
  function merge(a, b){
    a = a || {}; b = b || {};
    const deleted = {...(a.deleted||{})};
    for (const [k,v] of Object.entries(b.deleted||{})) deleted[k] = Math.max(deleted[k]||0, v);

    const byId = new Map();
    for (const e of [...(a.entries||[]), ...(b.entries||[])]) {
      const k = String(e.id), cur = byId.get(k);
      if (!cur || (e.u||0) > (cur.u||0)) byId.set(k, e);
    }
    const entries = [...byId.values()].filter(e => !((deleted[String(e.id)]||0) >= (e.u||0) && deleted[String(e.id)]));

    const offAt = {...(a.offAt||{})};
    for (const [k,v] of Object.entries(b.offAt||{})) offAt[k] = Math.max(offAt[k]||0, v);
    const offAll = [...new Set([...(a.off||[]), ...(b.off||[])])];
    const off = offAll.filter(d => !(deleted['off-'+d] && deleted['off-'+d] >= (offAt[d]||0))).sort();

    const S = (a.settingsAt||0) >= (b.settingsAt||0) ? a : b, O = S === a ? b : a;
    const out = {...a};
    for (const k of SETTINGS) if (S[k] !== undefined) out[k] = S[k];
    const ps = [a.practiceStart, b.practiceStart].filter(Boolean).sort();
    out.practiceStart = ps[0] || null;
    out.clientRates = {...(O.clientRates||{}), ...(S.clientRates||{})};
    out.rateV2 = !!(a.rateV2 || b.rateV2);
    out.settingsAt = Math.max(a.settingsAt||0, b.settingsAt||0);
    out.entries = entries; out.off = off; out.offAt = offAt; out.deleted = deleted;
    return out;
  }
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);

  // ---------- talking to Supabase ----------
  async function fetchRemote(){
    const { data, error } = await client.from('boards').select('data').eq('user_id', user.id).maybeSingle();
    if (error) throw error;
    return data ? data.data : null;
  }
  async function writeRemote(board){
    const { error } = await client.from('boards').upsert({ user_id: user.id, data: board, updated_at: new Date().toISOString() });
    if (error) throw error;
  }

  async function syncNow(){
    if (!client || !user) return;
    if (busy) { again = true; return; }
    busy = true; setStatus('syncing');
    try {
      const remote = await fetchRemote();
      const local = App.getState();
      const merged = merge(local, remote);
      if (!same(merged, local)) App.setState(merged);
      if (!remote || !same(remote, merged)) await writeRemote(merged);
      lastSync = Date.now(); lastError = ''; setStatus('synced');
    } catch (e) {
      lastError = (e && e.message) || String(e);
      setStatus(navigator.onLine === false ? 'offline' : 'error');
    } finally {
      busy = false;
      if (again) { again = false; schedule(300); }
    }
  }
  function schedule(ms){ if (!user) return; clearTimeout(timer); timer = setTimeout(syncNow, ms ?? 1200); }

  // ---------- status + UI ----------
  function setStatus(s){ status = s; paint(); }
  function ago(t){ if(!t) return 'never'; const s=Math.round((Date.now()-t)/1000); return s<10?'just now':s<60?s+'s ago':s<3600?Math.round(s/60)+'m ago':Math.round(s/3600)+'h ago'; }
  function paint(){
    const b = document.getElementById('syncBtn'); if (!b) return;
    const map = { 'not-set-up':'☁ Sync off', 'signed-out':'☁ Sign in to sync', 'syncing':'☁ Syncing…', 'synced':'☁ Synced', 'offline':'☁ Offline', 'error':'☁ Sync issue' };
    b.textContent = map[status] || '☁ Sync';
    b.classList.toggle('sync-warn', status==='error'||status==='offline');
    const info = document.getElementById('syncInfo');
    if (info && user) info.innerHTML = `Signed in as <b>${escapeHtml(user.email||'')}</b><br>Last synced ${ago(lastSync)}${lastError?`<br><span class="sync-err">${escapeHtml(lastError)}</span>`:''}`;
  }
  function escapeHtml(s){ return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  function msg(t, bad){ const m=document.getElementById('syncMsg'); if(m){ m.textContent=t||''; m.className='sync-msg'+(bad?' bad':''); } }

  function open(){
    const d = document.getElementById('syncDlg');
    document.getElementById('syncOut').hidden = !!user;
    document.getElementById('syncIn').hidden = !user;
    document.getElementById('syncNotSet').hidden = ready;
    if (!ready) { document.getElementById('syncOut').hidden = true; document.getElementById('syncIn').hidden = true; }
    msg(''); paint(); d.showModal();
  }
  async function signIn(create){
    const email = document.getElementById('syncEmail').value.trim();
    const password = document.getElementById('syncPass').value;
    if (!email || password.length < 6) { msg('Enter your email and a password of at least 6 characters.', true); return; }
    msg(create ? 'Creating your account…' : 'Signing in…');
    const res = create
      ? await client.auth.signUp({ email, password })
      : await client.auth.signInWithPassword({ email, password });
    if (res.error) { msg(res.error.message, true); return; }
    if (create && !res.data.session) { msg('Account created. Check your email to confirm it, then come back and sign in.'); return; }
    document.getElementById('syncPass').value = '';
    document.getElementById('syncDlg').close();
    App.toast('Signed in. Syncing your board ☁');
  }
  async function signOut(){
    await client.auth.signOut();
    document.getElementById('syncDlg').close();
    App.toast('Signed out. Your board stays on this device.');
  }

  async function init(){
    paint();
    if (!ready) return;
    client = window.supabase.createClient(cfg.url, cfg.anonKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'road-200k-auth' } });
    client.auth.onAuthStateChange((_evt, session) => {
      const was = user && user.id; user = session ? session.user : null;
      if (!user) { setStatus('signed-out'); return; }
      if (was !== user.id) schedule(50); else paint();
    });
    const { data } = await client.auth.getSession();
    user = data.session ? data.session.user : null;
    if (user) schedule(50); else setStatus('signed-out');
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedule(200); });
    window.addEventListener('online', () => schedule(200));
    setInterval(() => { if (document.visibilityState === 'visible') schedule(0); }, 120000);
    setInterval(paint, 30000);
  }

  window.Sync = { init, schedule, syncNow, open, signIn, signOut, merge, get ready(){ return ready; }, get user(){ return user; } };
})();
