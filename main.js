const KEY = 'road-to-goal-v1';
const fmt = n => '$' + Math.round(n).toLocaleString('en-US');
const fmt2 = n => '$' + n.toLocaleString('en-US',{minimumFractionDigits:Number.isInteger(n)?0:2,maximumFractionDigits:2});
const iso = d => d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const parse = s => { const [y,m,d]=s.split('-').map(Number); return new Date(y,m-1,d); };
const isWeekday = d => d.getDay()>=1 && d.getDay()<=5;
const pick = a => a[Math.floor(Math.random()*a.length)];

let state = { goal:200000, year:2027, weeksOff:4, rate:70, practice:true, practiceStart:null, entries:[], off:[] };
function load(){ try{ const s=JSON.parse(localStorage.getItem(KEY)); if(s&&Array.isArray(s.entries)) state={...state,...s}; if(!Array.isArray(state.off)) state.off=[]; }catch(e){} }
function save(){
  try{ localStorage.setItem(KEY, JSON.stringify(state)); }catch(e){ toast('Could not save in this browser'); }
  mirror(); setTimeout(maybeNotify,300);
  if(window.Sync) Sync.schedule();
}
// used by sync.js to read and replace the board after merging with the cloud copy
window.App={
  getState:()=>JSON.parse(JSON.stringify(state)),
  setState:s=>{ state={...state,...s}; try{ localStorage.setItem(KEY, JSON.stringify(state)); }catch(e){} mirror(); render(); },
  toast:m=>toast(m)
};
const now=()=>Date.now();
const tomb=k=>{ state.deleted=state.deleted||{}; state.deleted[String(k)]=now(); };
const untomb=k=>{ if(state.deleted) delete state.deleted[String(k)]; };
const markOff=d=>{ state.offAt=state.offAt||{}; state.offAt[d]=now(); untomb('off-'+d); };
// copy data to IndexedDB so the background worker can check your numbers
function mirror(){ try{ KV.set('state',JSON.parse(JSON.stringify(state))).catch(()=>{}); }catch(e){} }

function toast(msg){ const t=document.getElementById('toast'); t.textContent=msg; t.classList.add('show'); clearTimeout(t._h); t._h=setTimeout(()=>t.classList.remove('show'),2600); }
function esc(s){ return s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

const isProject = e => e.type==='project';
const isProduct = e => e.type==='product';
const isDaily = e => !isProject(e)&&!isProduct(e);
const curP = () => GoalCalc.getPeriod(state);
const inYear = e => curP().contains(e.date);
// daily earnings only, keyed by date (project fees are tracked separately)
function byDay(){
  const m={};
  state.entries.forEach(e=>{ if(isDaily(e)&&inYear(e)) m[e.date]=(m[e.date]||0)+e.amount; });
  return m;
}

function dailyLabel(e){
  if(e.kind==='off') return '';
  const who=[e.client,e.project].filter(Boolean).map(esc).join(' · ');
  const hrs=e.hours>0?`${GoalCalc.fmtH(e.hours)}${e.rate>0?' @ '+fmt2(e.rate)+'/hr':''}`:'';
  return (who?`<div class="n">${who}</div>`:'')+(hrs?`<div class="meta">${hrs}</div>`:'')+(!who&&e.note?`<div class="n">${esc(e.note)}</div>`:'');
}

function render(){
  const P=curP(), goal=P.goal, year=P.year;
  const days=byDay();
  const offSet=new Set(state.off.filter(P.contains));
  const dailyTotal=Object.values(days).reduce((a,b)=>a+b,0);
  const projects=state.entries.filter(e=>isProject(e)&&inYear(e));
  const projTotal=projects.reduce((a,e)=>a+e.amount,0);
  const products=state.entries.filter(e=>isProduct(e)&&inYear(e));
  const prodTotal=products.reduce((a,e)=>a+e.amount,0);
  const total=dailyTotal+projTotal+prodTotal;
  const start=new Date(P.start), end=new Date(P.end);
  const now=new Date(); now.setHours(0,0,0,0);
  const todayIso=iso(now);

  // Calendar math: only Mon–Fri are workdays; vacation budget comes out of those.
  const vacBudget=P.vacBudget;
  let weekdaysTotal=0, workedSoFar=0, weekdaysLeft=0, futureOff=0;
  for(let t=new Date(start);t<=end;t.setDate(t.getDate()+1)){
    if(!isWeekday(t)) continue;
    weekdaysTotal++;
    const k=iso(t), off=offSet.has(k);
    if(t<now){ if(!off) workedSoFar++; }          // past workdays (not today)
    else { weekdaysLeft++; if(off) futureOff++; } // today + future
  }
  const workdaysTotal=Math.max(weekdaysTotal-vacBudget,1);
  const daily=goal/workdaysTotal;
  const offUsed=offSet.size;
  const vacLeft=Math.max(vacBudget-offUsed,0);
  // today counts toward pace once it's a weekday and you've logged it
  const todayCounts=now>=start&&now<=end&&isWeekday(now)&&!offSet.has(todayIso)&&state.entries.some(e=>e.date===todayIso);
  const elapsedWork=Math.min(workedSoFar+(todayCounts?1:0),workdaysTotal);
  const expected=daily*elapsedWork;
  const diff=total-expected;
  const workdaysLeft=Math.max(weekdaysLeft-futureOff-vacLeft-(todayCounts?1:0),0);
  const remaining=Math.max(goal-total,0);
  const pct=Math.min(total/goal*100,100);

  const md=d=>d.toLocaleDateString('en-US',{month:'short',day:'numeric'});
  document.getElementById('yearLabel').textContent=P.isPractice?`Practice run · ${md(P.start)}–${md(P.end)} · resets Jan 1`:year+' Goal · Mon–Fri · '+state.weeksOff+' wks off';
  document.getElementById('goalTitle').textContent=state.goal>=1000?('$'+(state.goal/1000).toLocaleString()+'K'):fmt(state.goal);
  document.getElementById('calTitle').textContent=P.isPractice?'Practice run calendar':year+' workday calendar';
  document.getElementById('practiceNote').hidden=!P.isPractice;
  if(P.isPractice) document.getElementById('practiceNote').innerHTML=`🧪 <b>Practice run.</b> Same ${fmt(goal/Math.max(workdaysTotal,1))}/workday target, scaled to ${workdaysTotal} workdays (${fmt(goal)}). On Jan 1 the board resets to $0 for the real ${year} goal.`;
  document.getElementById('breakdown').innerHTML=`Daily <b>${fmt(dailyTotal)}</b> · Project fees <b>${fmt(projTotal)}</b> · Products <b>${fmt(prodTotal)}</b>`;
  document.getElementById('prodTotal').textContent=fmt(prodTotal);
  document.getElementById('projTotal').textContent=fmt(projTotal);
  document.getElementById('total').textContent=fmt(total);
  document.getElementById('ofGoal').textContent='of '+fmt(goal)+(P.isPractice?' practice goal':'')+(remaining>0?' · '+fmt(remaining)+' to go':' · GOAL SMASHED');
  document.getElementById('pct').textContent=pct.toFixed(1)+'%';
  requestAnimationFrame(()=>document.getElementById('fill').style.width=pct+'%');
  const pm=document.getElementById('paceMark');
  pm.style.display=(elapsedWork>0&&elapsedWork<workdaysTotal)?'block':'none';
  pm.style.left=Math.min(expected/goal*100,100)+'%';

  const ms=[.25,.5,.75,1].map(f=>goal*f);
  document.getElementById('milestones').innerHTML='<span>$0</span>'+ms.map(v=>`<span class="${total>=v?'hit':''}">${total>=v?'✓ ':''}${v>=1000?'$'+(v/1000)+'K':fmt(v)}</span>`).join('');

  const paceVal=document.getElementById('paceVal'), paceSub=document.getElementById('paceSub');
  if(elapsedWork===0){ paceVal.textContent='—'; paceVal.className='val mono'; paceSub.textContent=now<start?'starts Jan 1':'log your first workday'; }
  else{ paceVal.textContent=(diff>=0?'+':'−')+fmt(Math.abs(diff)); paceVal.className='val mono '+(diff>=0?'good':'warn'); paceSub.textContent=(diff>=0?'ahead':'behind')+` · ${elapsedWork} of ${workdaysTotal} workdays`; }

  const need=workdaysLeft>0?remaining/workdaysLeft:remaining;
  document.getElementById('needVal').textContent=remaining>0?fmt(need):'Done 🎉';
  const projSaves=workdaysLeft>0&&remaining>0?Math.min(projTotal+prodTotal,goal-dailyTotal)/workdaysLeft:0;
  document.getElementById('needSub').textContent=remaining>0?`base ${fmt(daily)} · ${workdaysLeft} workdays left`+(projSaves>0?` · projects & products cut ${fmt(projSaves)}/day`:''):'you did it';

  // streak: consecutive workdays hitting target; weekends and days off don't break it
  let streak=0; const d=new Date(now);
  if(!(days[iso(d)]>=daily)) d.setDate(d.getDate()-1);
  for(let guard=0;guard<400;guard++){
    const k=iso(d);
    if(!isWeekday(d)||offSet.has(k)){ if(days[k]>=daily) streak++; d.setDate(d.getDate()-1); continue; }
    if(days[k]>=daily){ streak++; d.setDate(d.getDate()-1); } else break;
  }
  document.getElementById('streakVal').textContent=streak+(streak>=5?' 🔥':'');

  const offVal=document.getElementById('offVal');
  offVal.textContent=`${vacLeft} / ${vacBudget}`;
  offVal.className='val mono '+(offUsed>vacBudget?'warn':'');
  document.getElementById('offSub').textContent=offUsed>vacBudget?`${offUsed-vacBudget} over budget`:`${offUsed} used`;

  const best=Object.entries(days).sort((a,b)=>b[1]-a[1])[0];
  document.getElementById('bestVal').textContent=best?fmt(best[1]):'—';
  document.getElementById('bestSub').textContent=best?parse(best[0]).toLocaleDateString('en-US',{month:'short',day:'numeric'}):'log your first day';

  // message
  const msg=document.getElementById('message'); msg.classList.remove('behind');
  const todayAmt=days[todayIso]||0;
  const todayProj=projects.filter(p=>p.date===todayIso).reduce((a,p)=>a+p.amount,0);
  let text;
  if(todayProj>0&&total<goal&&now>=start) text=`Project fee landed: ${fmt(todayProj)}. That covers ${(todayProj/daily).toFixed(1)} workdays. 💼`;
  else if(total>=goal) text=pick([`You hit ${fmt(goal)}. Every entry from here is a bonus. 🏆`,`Goal crushed. Time to set the next one higher.`]);
  else if(now<start){ const until=Math.round((start-now)/864e5); text=`${until} day${until===1?'':'s'} until ${year} starts. ${workdaysTotal} workdays, ${vacBudget} days off, ${fmt(daily)} per workday. Plan your first week now.`; }
  else if(offSet.has(todayIso)) text=pick([`Day off. Rest up; it's part of the plan. 🌴`,`Recharging today. You've budgeted for this, so enjoy it.`]);
  else if(!isWeekday(now)) text=todayAmt>0?`Weekend bonus: ${fmt(todayAmt)} logged on a day off the clock. 💪`:pick([`It's the weekend. You're ${diff>=0?fmt(diff)+' ahead':fmt(-diff)+' behind'}. Reset and hit Monday hard.`,`Weekend. ${fmt(need)} per workday gets you there.`]);
  else if(todayAmt>=daily*2) text=pick([`Huge day: ${fmt(todayAmt)}. That's ${(todayAmt/daily).toFixed(1)}× your daily target. 🚀`,`${fmt(todayAmt)} today. That's how $200K years are built.`]);
  else if(todayAmt>=daily) text=pick([`Target hit today (${fmt(todayAmt)}). Stack another one tomorrow.`,`Today's in the bank. ${streak>1?streak+' workdays in a row.':'Start a streak.'}`]);
  else if(diff>=0) text=pick([`You're ${fmt(diff)} ahead of pace. Keep the gap growing.`,`Ahead of schedule at ${pct.toFixed(1)}%. Momentum is on your side.`,`${fmt(remaining)} left and you're ahead. Stay consistent.`]);
  else { msg.classList.add('behind'); text=pick([`You're ${fmt(-diff)} behind pace. Averaging ${fmt(need)} per workday from here closes the gap.`,`Behind is temporary. One big week (${fmt(need*5)}) puts you back on track.`,`Every dollar counts. ${fmt(need)} a workday gets you to ${fmt(goal)}.`]); }
  msg.textContent=text;

  // entries list (earnings + days off)
  const items=[...state.entries.filter(isDaily).map(e=>({...e,kind:'earn'})),...state.off.map(o=>({date:o,kind:'off',id:'off-'+o}))]
    .sort((a,b)=>b.date.localeCompare(a.date)).slice(0,60);
  document.getElementById('entries').innerHTML=items.length?items.map(e=>`
    <div class="entry${editingIds().includes(String(e.id))?' editing':''}"><div><div class="d">${parse(e.date).toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',year:'numeric'})}</div>${dailyLabel(e)}</div>
    <div style="display:flex;align-items:center;gap:6px">${e.kind==='off'?'<span class="a offtag">🌴 Day off</span>':`<span class="a">${fmt2(e.amount)}</span><button class="edit" title="Edit" onclick="startEdit('${e.id}')">✎</button>`}<button class="del" title="Delete" onclick="del('${e.id}')">✕</button></div></div>`).join('')
    :'<div class="empty">No entries yet. Log your first earnings to get started.</div>';

  const dailies=state.entries.filter(isDaily);
  const uniq=a=>[...new Set(a.filter(Boolean))];
  document.getElementById('clientList').innerHTML=uniq(dailies.map(e=>e.client)).map(n=>`<option value="${esc(n)}">`).join('');
  updateProjectList();

  // projects list
  const plist=[...state.entries.filter(isProject)].sort((a,b)=>b.date.localeCompare(a.date));
  document.getElementById('projects').innerHTML=plist.length?plist.map(p=>`
    <div class="entry${editingIds().includes(String(p.id))?' editing':''}"><div><div>${esc(p.note||'Project')}</div><div class="d">${parse(p.date).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})} · covers ${(p.amount/daily).toFixed(1)} workdays</div></div>
    <div style="display:flex;align-items:center;gap:6px"><span class="a amt-proj">${fmt2(p.amount)}</span><button class="edit" title="Edit" onclick="startEdit('${p.id}')">✎</button><button class="del" title="Delete" onclick="del('${p.id}')">✕</button></div></div>`).join('')
    :'<div class="empty">No project fees yet. Add a lump sum and watch the calendar jump ahead.</div>';

  // products list + stats
  const units=products.reduce((a,p)=>a+(p.qty||1),0);
  const gross=products.reduce((a,p)=>a+(p.qty||1)*(p.unitPrice??p.amount),0);
  const byName={}; products.forEach(p=>{ byName[p.note]=(byName[p.note]||0)+(p.qty||1); });
  const top=Object.entries(byName).sort((a,b)=>b[1]-a[1])[0];
  document.getElementById('prodStats').innerHTML=`<div>Units sold<b>${units}</b></div><div>Avg net / unit<b>${units?fmt(prodTotal/units):'—'}</b></div><div>Fees paid<b>${fmt(gross-prodTotal)}</b></div>`+(top?`<p class="prod-top" style="grid-column:1/-1;margin:2px 0 0">Best seller: ${esc(top[0])} (${top[1]} sold)</p>`:'');
  const names=[...new Set(state.entries.filter(isProduct).map(p=>p.note))];
  document.getElementById('prodList').innerHTML=names.map(n=>`<option value="${esc(n)}">`).join('');
  const prl=[...state.entries.filter(isProduct)].sort((a,b)=>b.date.localeCompare(a.date)||b.id-a.id);
  document.getElementById('products').innerHTML=prl.length?prl.map(p=>`
    <div class="entry${editingIds().includes(String(p.id))?' editing':''}"><div><div>${esc(p.note)}${(p.qty||1)>1?` <span class="d">×${p.qty}</span>`:''}</div><div class="d">${parse(p.date).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})}${p.channel?' · '+esc(p.channel):''}${p.fees?' · fees '+fmt2(p.fees):''}</div></div>
    <div style="display:flex;align-items:center;gap:6px"><span class="a amt-prod">${fmt2(p.amount)}</span><button class="edit" title="Edit" onclick="startEdit('${p.id}')">✎</button><button class="del" title="Delete" onclick="del('${p.id}')">✕</button></div></div>`).join('')
    :'<div class="empty">No product sales yet. Prints, canvases, anything you sell.</div>';

  // workday calendar: fill workdays in order from Jan 1 with everything earned (total ÷ daily target)
  const covered=total/daily;
  let left=covered, lastFilled=null, idx=0;
  const fillMap={};
  for(let t=new Date(start);t<=end;t.setDate(t.getDate()+1)){
    const k=iso(t);
    if(!isWeekday(t)||offSet.has(k)) continue;
    idx++;
    const f=Math.max(Math.min(left,1),0); left-=f;
    fillMap[k]={f,idx};
    if(f>0) lastFilled=k;
  }
  const aheadDays=covered-elapsedWork;
  const sum=document.getElementById('calSummary');
  sum.innerHTML=`
    <div class="pill">Workdays banked<b class="good">${covered.toFixed(1)}</b></div>
    <div class="pill">Workdays passed<b>${elapsedWork}</b></div>
    <div class="pill">${aheadDays>=0?'Ahead by':'Behind by'}<b class="${aheadDays>=0?'good':'warn'}">${Math.abs(aheadDays).toFixed(1)} days</b></div>
    <div class="pill">Covered through<b>${lastFilled?parse(lastFilled).toLocaleDateString('en-US',{month:'short',day:'numeric'}):'—'}</b></div>`;

  const MN=['January','February','March','April','May','June','July','August','September','October','November','December'];
  let mhtml='';
  for(let mc=new Date(start.getFullYear(),start.getMonth(),1); mc<=end; mc=new Date(mc.getFullYear(),mc.getMonth()+1,1)){
    const yy=mc.getFullYear(), m=mc.getMonth();
    let g='<div class="mgrid">'+['S','M','T','W','T','F','S'].map(x=>`<div class="dow">${x}</div>`).join('');
    const first=new Date(yy,m,1), dim=new Date(yy,m+1,0).getDate();
    for(let i=0;i<first.getDay();i++) g+='<div class="dc blank"></div>';
    for(let dd=1;dd<=dim;dd++){
      const t=new Date(yy,m,dd), k=iso(t), isToday=k===todayIso;
      let cls='', style='', tip='';
      const passed=t<now||(isToday&&todayCounts);
      if(!P.contains(k)){ cls='wknd'; tip='outside this period'; }
      else if(!isWeekday(t)){ cls='wknd'; tip='weekend'; }
      else if(offSet.has(k)){ cls='off'; tip='day off'; }
      else{
        const {f,idx}=fillMap[k];
        if(f>=1){ cls=passed?'done':'banked'; tip=`workday ${idx}: covered`; }
        else if(f>0){ cls=passed?'missed':''; style=`background:linear-gradient(to top,var(${passed?'--cal-fill':'--cal-ahead'}) ${f*100}%,var(--cal-base) ${f*100}%)`; tip=`workday ${idx}: ${Math.round(f*100)}% covered`; }
        else { cls=passed?'missed':''; tip=`workday ${idx}: ${passed?'not covered yet':'to earn'}`; }
      }
      const amt=(days[k]||0);
      if(amt) tip+=` · earned ${fmt2(amt)}`;
      g+=`<div class="dc ${cls} ${isToday?'today':''}" style="${style}" title="${t.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})}: ${tip}">${dd}</div>`;
    }
    mhtml+=`<div class="month"><h3>${MN[m]}${yy!==year?' '+yy:''}</h3>${g}</div></div>`;
  }
  document.getElementById('months').innerHTML=mhtml;
  renderHours();
  renderAlerts();
}

// ---------- Hours ----------
function renderHours(){
  const s=GoalCalc.computeStatus(state), h=s.hours, H=GoalCalc.fmtH;
  const set=(id,t,cls)=>{ const el=document.getElementById(id); el.textContent=t; if(cls!==undefined) el.className='val mono '+cls; };
  document.getElementById('rateChip').textContent=fmt2(h.rate)+'/hr';
  if(s.goalMet){ set('hToday','Done 🎉','good'); document.getElementById('hTodaySub').textContent='goal met, every hour is a bonus'; }
  else if(s.beforeStart){ set('hToday',H(h.base),''); document.getElementById('hTodaySub').textContent=`base target per workday once ${s.year} starts`; }
  else if(!s.isWorkday){ set('hToday','Off',''); document.getElementById('hTodaySub').textContent='weekend or day off'; }
  else if(h.today<=0){ set('hToday','0h ✅','good'); document.getElementById('hTodaySub').textContent=s.todayEarned>0?(h.todayActual?`${H(h.todayLogged)} worked today`:`${H(h.todayLogged)} worth logged today`):'today is already covered'; }
  else { set('hToday',H(h.today),h.today>h.base*1.05?'warn':''); document.getElementById('hTodaySub').textContent=(s.todayEarned>0?`${H(h.todayLogged)} ${h.todayActual?'worked':'logged'} · `:'')+`base ${H(h.base)}`; }

  const diff=h.perWorkday-h.base, mins=Math.round(Math.abs(diff)*60);
  set('hPer',s.goalMet?'—':H(h.perWorkday), s.goalMet?'':(diff>0.02?'warn':diff<-0.02?'good':''));
  document.getElementById('hPerSub').textContent=s.goalMet?'':mins<2?`on base pace (${H(h.base)})`:`${diff>0?'+':'−'}${H(Math.abs(diff))} vs base ${H(h.base)}`;
  set('hWeek',s.goalMet?'—':H(h.perWeek));
  set('hBank',(h.bank>=0?'+':'−')+H(Math.abs(h.bank)),h.bank>=0?'good':'warn');
  document.getElementById('hBankSub').textContent=h.bank>=0?'ahead of schedule':'behind schedule';
}

// ---------- Alerts ----------
const ICONS={win:'🏆',good:'📈',warn:'⚠️',info:'💵'};
function currentAlerts(){
  const s=GoalCalc.computeStatus(state);
  let a=GoalCalc.buildAlerts(s);
  const ms=a.filter(x=>x.key.startsWith('ms-'));  // show only the highest milestone on the board
  a=a.filter(x=>!x.key.startsWith('ms-')||x===ms[ms.length-1]);
  return {s,a};
}
function renderAlerts(){
  const {a}=currentAlerts();
  document.getElementById('alerts').innerHTML=a.map(x=>`<div class="alert ${x.level}"><div class="ic">${ICONS[x.level]||'🔔'}</div><div><b>${esc(x.title)}</b><span>${esc(x.body)}</span></div></div>`).join('');
  updateAlertBtn();
}
const canNotify=()=>'Notification' in window && 'serviceWorker' in navigator;
const isStandalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const isIOS=()=>/iphone|ipad|ipod/i.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);

function updateAlertBtn(){
  const b=document.getElementById('alertBtn');
  if(canNotify()&&Notification.permission==='granted') b.textContent='🔔 Alerts on';
  else if(canNotify()&&Notification.permission==='denied') b.textContent='🔕 Alerts blocked';
  else b.textContent='🔔 Turn on alerts';
}

async function enableAlerts(){
  if(!canNotify()){
    toast(isIOS()&&!isStandalone()?'On iPhone: Share → Add to Home Screen first, then open the app':'This browser does not support alerts');
    return;
  }
  if(Notification.permission==='denied'){ toast('Alerts are blocked. Allow them in your phone settings for this app.'); return; }
  const p=Notification.permission==='granted'?'granted':await Notification.requestPermission();
  updateAlertBtn();
  if(p!=='granted') return;
  const reg=await navigator.serviceWorker.ready;
  try{
    if('periodicSync' in reg){
      const st=await navigator.permissions.query({name:'periodic-background-sync'});
      if(st.state==='granted') await reg.periodicSync.register('daily-check',{minInterval:12*60*60*1000});
    }
  }catch(e){}
  const {a}=currentAlerts();
  const first=a[a.length-1]||{title:'Alerts are on 🔔',body:'You will hear from me when it matters.'};
  reg.showNotification(first.title,{body:first.body,icon:'icon-192.png',badge:'icon-192.png',tag:'test'});
  toast('Alerts on ✅');
}

// Send a phone notification for anything new (once per day for daily alerts, once ever for milestones).
async function maybeNotify(){
  if(!canNotify()||Notification.permission!=='granted') return;
  try{
    const reg=await navigator.serviceWorker.ready;
    const {s,a}=currentAlerts();
    const sent=(await KV.get('notified'))||{};
    for(const x of a){
      const stamp=x.once?'done':s.todayIso+(x.variant||'');
      if(sent[x.key]===stamp) continue;
      await reg.showNotification(x.title,{body:x.body,icon:'icon-192.png',badge:'icon-192.png',tag:x.key});
      sent[x.key]=stamp;
    }
    // mark every milestone already passed as sent so old ones don't fire later
    GoalCalc.buildAlerts(s).filter(x=>x.once).forEach(x=>sent[x.key]='done');
    await KV.set('notified',sent);
  }catch(e){}
}

// install prompt / hint
let deferredInstall=null;
window.addEventListener('beforeinstallprompt',e=>{ e.preventDefault(); deferredInstall=e; showInstall(); });
function showInstall(){
  if(isStandalone()) return;
  try{ if(localStorage.getItem('hide-install')) return; }catch(e){}
  const c=document.getElementById('installCard');
  if(deferredInstall) c.innerHTML=`<span>📲 Install this board as an app on your phone.</span><span><button class="settings-btn" onclick="doInstall()">Install</button> <button class="x" onclick="hideInstall()">✕</button></span>`;
  else if(isIOS()) c.innerHTML=`<span>📲 To install on iPhone, tap <b>Share</b> ⬆️ then <b>Add to Home Screen</b>. Open it from your home screen to turn on alerts.</span><button class="x" onclick="hideInstall()">✕</button>`;
  else return;
  c.hidden=false;
}
async function doInstall(){ if(!deferredInstall) return; deferredInstall.prompt(); await deferredInstall.userChoice; deferredInstall=null; hideInstall(); }
function hideInstall(){ document.getElementById('installCard').hidden=true; try{ localStorage.setItem('hide-install','1'); }catch(e){} }

function del(id){
  id=String(id);
  if(id.startsWith('off-')){
    const d=id.slice(4); state.off=state.off.filter(x=>x!==d); tomb('off-'+d); save(); render();
    toastAction('Day off removed','Undo',()=>{ state.off.push(d); markOff(d); save(); render(); });
    return;
  }
  const i=state.entries.findIndex(e=>String(e.id)===id); if(i<0) return;
  const [gone]=state.entries.splice(i,1); tomb(gone.id);
  Object.keys(editing).forEach(t=>{ if(editing[t]===id) cancelEdit(t); });
  save(); render();
  toastAction('Entry deleted','Undo',()=>{ gone.u=now(); untomb(gone.id); state.entries.splice(i,0,gone); save(); render(); toast('Restored'); });
}
function toastAction(msg,label,fn){
  const t=document.getElementById('toast'); t.innerHTML=''; t.append(document.createTextNode(msg));
  const b=document.createElement('button'); b.textContent=label; b.onclick=()=>{ t.classList.remove('show'); fn(); }; t.append(b);
  t.classList.add('show'); clearTimeout(t._h); t._h=setTimeout(()=>t.classList.remove('show'),6000);
}

// ---------- Editing ----------
const editing={daily:null,project:null,product:null};
const FORM={daily:{form:'entryForm',btn:'Add to the board →'},project:{form:'projectForm',btn:'Add project fee →'},product:{form:'productForm',btn:'Add product sale →'}};
const editingIds=()=>Object.values(editing).filter(Boolean);
const typeOf=e=>isProject(e)?'project':isProduct(e)?'product':'daily';
function setEditUI(t,on){
  const f=document.getElementById(FORM[t].form);
  f.querySelector('button[type=submit]').textContent=on?'Save changes ✓':FORM[t].btn;
  document.getElementById('cancel-'+t).hidden=!on;
  if(t==='daily') document.getElementById('offBtn').hidden=on;
  f.closest('.card').classList.toggle('editing',on);
}
function startEdit(id){
  const e=state.entries.find(x=>String(x.id)===String(id)); if(!e) return;
  const t=typeOf(e); editing[t]=String(e.id);
  const v=(k,val)=>document.getElementById(k).value=val??'';
  if(t==='daily'){ v('dClient',e.client||(!e.project?e.note:'')); v('dProject',e.project); v('dHours',e.hours||''); v('dRate',e.rate||''); v('amount',e.amount); v('date',e.date); amountTouched=!(e.hours>0&&e.rate>0); updateAmount(); }
  else if(t==='project'){ v('projName',e.note); v('projAmount',e.amount); v('projDate',e.date); }
  else { v('prodName',e.note); v('prodQty',e.qty||1); v('prodPrice',e.unitPrice??e.amount); v('prodFees',e.fees||''); v('prodChannel',e.channel); v('prodDate',e.date); document.getElementById('prodQty').dispatchEvent(new Event('input')); }
  setEditUI(t,true); render();
  const card=document.getElementById(FORM[t].form).closest('.card');
  card.scrollIntoView({behavior:'smooth',block:'center'});
  setTimeout(()=>document.getElementById(t==='daily'?'dHours':t==='project'?'projAmount':'prodPrice').focus({preventScroll:true}),350);
}
function cancelEdit(t){
  editing[t]=null; setEditUI(t,false);
  const today=iso(new Date());
  if(t==='daily'){ resetDaily(); }
  else if(t==='project'){ ['projName','projAmount'].forEach(k=>document.getElementById(k).value=''); document.getElementById('projDate').value=today; }
  else { ['prodName','prodPrice','prodFees'].forEach(k=>document.getElementById(k).value=''); document.getElementById('prodQty').value=1; document.getElementById('prodDate').value=today; document.getElementById('prodNet').textContent='Net: $0'; }
  render();
}
// unique, increasing ids even when two entries are saved in the same millisecond
function newId(){ const max=state.entries.reduce((a,e)=>Math.max(a,+e.id||0),0); return Math.max(Date.now(),max+1); }
// add a new entry, or replace the one being edited (keeps its id and position)
function upsert(t,entry){
  if(editing[t]){
    const i=state.entries.findIndex(x=>String(x.id)===editing[t]);
    if(i>=0) state.entries[i]={...state.entries[i],...entry,id:state.entries[i].id,u:now()};
    return true;
  }
  state.entries.push({id:newId(),...entry,u:now()}); return false;
}

function logOff(){
  const date=document.getElementById('date').value; if(!date) return;
  if(!isWeekday(parse(date))){ toast("That's a weekend. It's already off."); return; }
  if(state.off.includes(date)){ toast('Already marked as a day off'); return; }
  state.off.push(date); markOff(date); save(); render();
  toast('Day off logged 🌴');
}

document.getElementById('entryForm').addEventListener('submit',e=>{
  e.preventDefault();
  const hours=parseFloat(document.getElementById('dHours').value)||0, rate=parseFloat(document.getElementById('dRate').value)||0;
  const client=document.getElementById('dClient').value.trim(), project=document.getElementById('dProject').value.trim();
  const amount=parseFloat(document.getElementById('amount').value);
  const date=document.getElementById('date').value;
  if(!(amount>=0)||!date) return;
  const wasEdit=upsert('daily',{type:'daily',date,amount,client,project,hours,rate,note:''});
  if(client&&rate>0){ state.clientRates=state.clientRates||{}; state.clientRates[client]=rate; }
  save();
  if(wasEdit) cancelEdit('daily'); else { resetDaily(true); render(); }
  if(!curP().contains(date)) toast(`Saved, but it's outside the current period, so it doesn't count yet.`);
  else toast(wasEdit?'Entry updated ✓':pick(['Logged! 💸','On the board!','Another brick in the wall 🧱','Stacking it up!']));
});

document.getElementById('projectForm').addEventListener('submit',e=>{
  e.preventDefault();
  const amount=parseFloat(document.getElementById('projAmount').value);
  const date=document.getElementById('projDate').value;
  const name=document.getElementById('projName').value.trim();
  if(!(amount>0)||!date||!name) return;
  const wasEdit=upsert('project',{type:'project',date,amount,note:name});
  save();
  if(wasEdit) cancelEdit('project'); else { render(); document.getElementById('projAmount').value=''; document.getElementById('projName').value=''; }
  if(!curP().contains(date)) toast(`Saved, but it's outside the current period, so it doesn't count yet.`);
  else toast(wasEdit?'Project fee updated ✓':'Project fee added 💼');
});

function prodNet(){
  const q=parseFloat(document.getElementById('prodQty').value)||0, pr=parseFloat(document.getElementById('prodPrice').value)||0, f=parseFloat(document.getElementById('prodFees').value)||0;
  return {q,pr,f,net:Math.max(q*pr-f,0)};
}
['prodQty','prodPrice','prodFees'].forEach(id=>document.getElementById(id).addEventListener('input',()=>{
  const {q,pr,f,net}=prodNet(); document.getElementById('prodNet').innerHTML=`Net: <b>${fmt2(net)}</b>`+(q>1&&pr?` <span>(${q} × ${fmt2(pr)}${f?' − '+fmt2(f)+' fees':''})</span>`:'');
}));
document.getElementById('productForm').addEventListener('submit',e=>{
  e.preventDefault();
  const name=document.getElementById('prodName').value.trim(), date=document.getElementById('prodDate').value;
  const {q,pr,f,net}=prodNet();
  if(!name||!date||!(q>0)) return;
  const ch=document.getElementById('prodChannel').value.trim();
  const wasEdit=upsert('product',{type:'product',date,amount:net,qty:q,unitPrice:pr,fees:f,channel:ch,note:name});
  try{ localStorage.setItem('last-channel',ch); }catch(err){}
  save();
  if(wasEdit) cancelEdit('product'); else { render(); document.getElementById('prodName').value=''; document.getElementById('prodPrice').value=''; document.getElementById('prodFees').value=''; document.getElementById('prodQty').value=1; document.getElementById('prodNet').textContent='Net: $0'; }
  toast(!curP().contains(date)?`Saved, but it's outside the current period, so it doesn't count yet.`:wasEdit?'Sale updated ✓':`Sold! +${fmt2(net)} 🖼`);
});

// ---------- Daily form: hours × rate ----------
function updateProjectList(){
  const c=document.getElementById('dClient').value.trim();
  const ps=[...new Set(state.entries.filter(e=>isDaily(e)&&e.project&&(!c||e.client===c)).map(e=>e.project))];
  document.getElementById('projectList').innerHTML=ps.map(n=>`<option value="${esc(n)}">`).join('');
}
let amountTouched=false;
function rateFor(client){ return (state.clientRates&&state.clientRates[client])||state.rate||70; }
function updateAmount(){
  const h=parseFloat(document.getElementById('dHours').value), r=parseFloat(document.getElementById('dRate').value);
  const hint=document.getElementById('amountHint');
  if(h>0&&r>0&&!amountTouched){ document.getElementById('amount').value=Math.round(h*r*100)/100; hint.textContent=`= ${GoalCalc.fmtH(h)} × ${fmt2(r)}/hr`; }
  else hint.textContent=amountTouched&&h>0&&r>0?'(entered by hand)':'= hours × rate';
}
function resetDaily(keepClient){
  const c=document.getElementById('dClient').value, p=document.getElementById('dProject').value;
  ['dClient','dProject','dHours','amount'].forEach(k=>document.getElementById(k).value='');
  if(keepClient){ document.getElementById('dClient').value=c; document.getElementById('dProject').value=p; }
  document.getElementById('dRate').value=rateFor(document.getElementById('dClient').value.trim());
  document.getElementById('date').value=iso(new Date());
  amountTouched=false; updateAmount();
}
['dHours','dRate'].forEach(id=>document.getElementById(id).addEventListener('input',()=>{ amountTouched=false; updateAmount(); }));
document.getElementById('amount').addEventListener('input',()=>{ amountTouched=document.getElementById('amount').value!==''; updateAmount(); });
document.getElementById('dClient').addEventListener('change',()=>{
  const c=document.getElementById('dClient').value.trim();
  if(!editing.daily) { document.getElementById('dRate').value=rateFor(c); amountTouched=false; updateAmount(); }
  updateProjectList();
});

function openSettings(){
  document.getElementById('setGoal').value=state.goal;
  document.getElementById('setYear').value=state.year;
  document.getElementById('setWeeksOff').value=state.weeksOff;
  document.getElementById('setRate').value=state.rate;
  document.getElementById('setPractice').checked=state.practice!==false;
  document.getElementById('settings').showModal();
}
document.getElementById('settings').addEventListener('close',function(){
  if(this.returnValue!=='save') return;
  const g=parseFloat(document.getElementById('setGoal').value), y=parseInt(document.getElementById('setYear').value), w=parseFloat(document.getElementById('setWeeksOff').value), r=parseFloat(document.getElementById('setRate').value);
  if(g>0) state.goal=g; if(y>1999&&y<2101) state.year=y; if(w>=0&&w<=26) state.weeksOff=w; if(r>0) state.rate=r; state.practice=document.getElementById('setPractice').checked; state.settingsAt=now(); save(); render();
});

function exportData(){
  const blob=new Blob([JSON.stringify(state,null,2)],{type:'application/json'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=`earnings-backup-${iso(new Date())}.json`; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
document.getElementById('importFile').addEventListener('change',async e=>{
  const f=e.target.files[0]; if(!f) return;
  try{ const s=JSON.parse(await f.text()); if(!Array.isArray(s.entries)) throw 0;
    if(!confirm(`Replace current data with ${s.entries.length} entries from backup?`)) return;
    state={goal:s.goal||200000,year:s.year||2027,weeksOff:s.weeksOff??4,rate:s.rate||70,rateV2:true,practice:s.practice!==false,practiceStart:s.practiceStart||state.practiceStart,entries:s.entries.map(e=>({...e,u:now()})),off:Array.isArray(s.off)?s.off:[],offAt:{},deleted:{},settingsAt:now(),clientRates:s.clientRates||{}}; (state.off||[]).forEach(d=>state.offAt[d]=now()); save(); render(); toast('Backup restored');
  }catch(err){ toast('That file is not a valid backup'); }
  e.target.value='';
});

load();
// one-time switch from the old $75 default to $70/hr
if(!state.rateV2){ if(state.rate===75||!(state.rate>0)) state.rate=70; state.rateV2=true; try{ localStorage.setItem(KEY, JSON.stringify(state)); }catch(e){} }
if(!state.practiceStart && new Date()<new Date(state.year,0,1)){ state.practiceStart=iso(new Date()); try{ localStorage.setItem(KEY, JSON.stringify(state)); }catch(e){} }
document.getElementById('date').value=iso(new Date());
document.getElementById('projDate').value=iso(new Date());
document.getElementById('dRate').value=rateFor('');
document.getElementById('prodDate').value=iso(new Date());
try{ document.getElementById('prodChannel').value=localStorage.getItem('last-channel')||'Etsy'; }catch(e){ document.getElementById('prodChannel').value='Etsy'; }
render();
if(window.Theme) Theme.apply();
if(window.Sync) Sync.init();
mirror();
showInstall();
if('serviceWorker' in navigator && location.protocol!=='file:'){
  navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).then(()=>maybeNotify()).catch(()=>{});
}
// re-check when you come back to the app (e.g. next morning)
document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='visible'){ render(); maybeNotify(); } });
