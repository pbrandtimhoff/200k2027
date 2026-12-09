importScripts('./calc.js?v=13');
const CACHE='road-to-goal-v13';
const SHELL=['./','./supabase.js?v=13','./config.js?v=13','./sync.js?v=13','./index.html','./calc.js','./calc.js?v=13','./main.js?v=13','./manifest.json','./icon-192.png','./icon-512.png','./apple-touch-icon.png'];

self.addEventListener('install',e=>{ e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())); });
self.addEventListener('activate',e=>{ e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())); });

// Network first so updates you push to GitHub show up; fall back to cache when offline.
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin) return;
  e.respondWith(fetch(e.request,{cache:'no-cache'}).then(r=>{ const c=r.clone(); caches.open(CACHE).then(ca=>ca.put(e.request,c)); return r; })
    .catch(()=>caches.match(e.request).then(r=>r||caches.match('./index.html'))));
});

// Android Chrome only: the browser wakes this roughly once a day for an installed app.
self.addEventListener('periodicsync',e=>{ if(e.tag==='daily-check') e.waitUntil(dailyCheck()); });

async function dailyCheck(){
  const state=await KV.get('state'); if(!state) return;
  const s=GoalCalc.computeStatus(state);
  const sent=(await KV.get('notified'))||{};
  const alerts=GoalCalc.buildAlerts(s);
  for(const a of alerts){
    const stamp=a.once?'done':s.todayIso+(a.variant||'');
    if(sent[a.key]===stamp) continue;
    await self.registration.showNotification(a.title,{body:a.body,icon:'./icon-192.png',badge:'./icon-192.png',tag:a.key});
    sent[a.key]=stamp;
  }
  await KV.set('notified',sent);
}

self.addEventListener('notificationclick',e=>{
  e.notification.close();
  e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(cs=>{
    for(const c of cs){ if('focus' in c) return c.focus(); }
    return clients.openWindow('./');
  }));
});
