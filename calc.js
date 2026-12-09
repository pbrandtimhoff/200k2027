// Shared math used by the page and the background service worker.
(function(root){
  const iso = d => d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  const isWeekday = d => d.getDay()>=1 && d.getDay()<=5;
  const fmt = n => '$' + Math.round(n).toLocaleString('en-US');
  const fmtH = h => { if(!(h>0)) return '0h'; const t=Math.round(h*60), H=Math.floor(t/60), M=t%60; return H? (M? `${H}h ${M}m` : `${H}h`) : `${M}m`; };

  const parseD = s => { const [y,m,d]=s.split('-').map(Number); return new Date(y,m-1,d); };
  const countWd = (a,b) => { let n=0; for(let t=new Date(a);t<=b;t.setDate(t.getDate()+1)) if(isWeekday(t)) n++; return n; };

  // The tracking period: a practice run from practiceStart to Dec 31 before the goal year,
  // then the real goal year (Jan 1 – Dec 31) starting from $0.
  function getPeriod(state, nowIn){
    const now = new Date(nowIn||Date.now()); now.setHours(0,0,0,0);
    const Y = state.year;
    const mainStart = new Date(Y,0,1), mainEnd = new Date(Y,11,31);
    const vacFull = Math.round((state.weeksOff??4)*5);
    const wdFull = countWd(mainStart,mainEnd);
    const dailyFull = state.goal/Math.max(wdFull-vacFull,1);
    const mk = (o) => { const s=iso(o.start), e=iso(o.end); return {...o, startIso:s, endIso:e, contains:d=>d>=s&&d<=e}; };
    if(state.practice!==false && state.practiceStart && now<mainStart){
      const ps = parseD(state.practiceStart), pe = new Date(Y-1,11,31);
      if(ps<=pe){
        const wd = countWd(ps,pe);
        const vac = Math.min(Math.ceil(vacFull*wd/wdFull), Math.max(wd-1,0));
        return mk({ id:'practice-'+state.practiceStart, isPractice:true, start:ps, end:pe, year:Y,
          goal: Math.round(dailyFull*Math.max(wd-vac,1)), vacBudget:vac, name:'the practice run' });
      }
    }
    return mk({ id:String(Y), isPractice:false, start:mainStart, end:mainEnd, year:Y, goal:state.goal, vacBudget:vacFull, name:'the year' });
  }

  function computeStatus(state, nowIn){
    const now = new Date(nowIn||Date.now()); now.setHours(0,0,0,0);
    const P = getPeriod(state, now);
    const year = P.year, goal = P.goal;
    const start = new Date(P.start), end = new Date(P.end);
    const todayIso = iso(now);
    const entries = (state.entries||[]).filter(e=>P.contains(e.date));
    const off = new Set((state.off||[]).filter(P.contains));
    const total = entries.reduce((a,e)=>a+e.amount,0);
    const todayEarned = entries.filter(e=>e.date===todayIso).reduce((a,e)=>a+e.amount,0);
    const todayHoursLogged = entries.filter(e=>e.date===todayIso&&e.hours>0).reduce((a,e)=>a+e.hours,0);

    const vacBudget = P.vacBudget;
    let weekdaysTotal=0, workedSoFar=0, weekdaysLeft=0, futureOff=0;
    for(let t=new Date(start);t<=end;t.setDate(t.getDate()+1)){
      if(!isWeekday(t)) continue;
      weekdaysTotal++;
      const o = off.has(iso(t));
      if(t<now){ if(!o) workedSoFar++; } else { weekdaysLeft++; if(o) futureOff++; }
    }
    const workdaysTotal = Math.max(weekdaysTotal-vacBudget,1);
    const daily = goal/workdaysTotal;
    const vacLeft = Math.max(vacBudget-off.size,0);
    const inRange = now>=start && now<=end;
    const isWorkday = inRange && isWeekday(now) && !off.has(todayIso);
    const todayCounts = isWorkday && entries.some(e=>e.date===todayIso);
    const elapsedWork = Math.min(workedSoFar+(todayCounts?1:0), workdaysTotal);
    const remaining = Math.max(goal-total,0);
    const workdaysLeft = Math.max(weekdaysLeft-futureOff-vacLeft-(todayCounts?1:0),0);
    const needPerWorkday = workdaysLeft>0 ? remaining/workdaysLeft : remaining;
    const covered = total/daily;
    const aheadDays = covered-elapsedWork;

    // What's still needed today: today's share of the remaining goal, minus what's logged today.
    // If you're already a full day or more ahead, today is covered.
    const workdaysLeftInclToday = Math.max(weekdaysLeft-futureOff-vacLeft,1);
    const todayShare = (remaining+todayEarned)/workdaysLeftInclToday;
    const coveredToday = covered >= workedSoFar+1;
    const needToday = isWorkday && !coveredToday ? Math.max(todayShare-todayEarned,0) : 0;

    const rate = state.rate>0 ? state.rate : 70;
    const hours = { rate, base: daily/rate, perWorkday: needPerWorkday/rate, today: needToday/rate,
      perWeek: needPerWorkday*5/rate, bank: aheadDays*daily/rate, todayLogged: todayHoursLogged>0 ? todayHoursLogged : todayEarned/rate, todayActual: todayHoursLogged>0 };

    return { hours, now, todayIso, year, goal, periodId:P.id, periodName:P.name, isPractice:P.isPractice, total, todayEarned, daily, covered, elapsedWork, aheadDays,
      remaining, workdaysLeft, needPerWorkday, needToday, isWorkday, coveredToday,
      beforeStart: now<start, afterEnd: now>end, goalMet: total>=goal, pct: total/goal };
  }

  // Alerts the board can show; each has a key so it only notifies once per day (or once ever).
  function buildAlerts(s){
    const out=[];
    if(s.goalMet){ out.push({key:'goal-'+s.periodId, once:true, level:'win', title:s.isPractice?'Practice goal met! 🏆':'Goal met! 🏆', body:`You hit ${fmt(s.goal)} for ${s.isPractice?'the practice run':s.year}. Everything from here is a bonus.`}); return out; }
    [.25,.5,.75].forEach(m=>{ if(s.pct>=m) out.push({key:`ms-${s.periodId}-${m}`, once:true, level:'win', title:`${m*100}% of the way there 🎯`, body:`${fmt(s.total)} earned toward ${fmt(s.goal)}.`}); });
    if(s.beforeStart||s.afterEnd) return out;
    const d=Math.abs(s.aheadDays), days=d.toFixed(d<10?1:0)+(d.toFixed(1)==='1.0'?' day':' days');
    if(s.elapsedWork>0||s.total>0){
      if(s.aheadDays>=0.05) out.push({key:'pace', variant:':a', level:'good', title:`You're ${days} ahead for ${s.periodName} 🚀`, body:`Covered through workday ${Math.floor(s.covered)}. Keep stacking.`});
      else if(s.aheadDays<=-0.05) out.push({key:'pace', variant:':b', level:'warn', title:`You're ${days} behind for ${s.periodName}`, body:`${fmt(s.needPerWorkday)} per workday from here gets you to ${fmt(s.goal)}.`});
      else out.push({key:'pace', variant:':p', level:'good', title:`Right on pace`, body:`Exactly where you need to be.`});
    }
    if(s.isWorkday){
      if(s.needToday>0) out.push({key:'today', variant:':need', level:s.todayEarned>0?'good':'info', title:`You need to make ${fmt(s.needToday)} today`, body: `About ${fmtH(s.hours.today)} at ${fmt(s.hours.rate)}/hr. `+(s.todayEarned>0?`${fmt(s.todayEarned)} logged so far. Finish strong.`:`That's today's share of the ${fmt(s.remaining)} left.`)});
      else out.push({key:'today', variant:':done', level:'good', title:`Today is covered ✅`, body: s.todayEarned>0?`${fmt(s.todayEarned)} logged today.`:`You're far enough ahead that today is already paid for.`});
    }
    return out;
  }

  root.GoalCalc = { getPeriod, computeStatus, buildAlerts, iso, fmt, fmtH };
})(typeof self!=='undefined'?self:window);

// Tiny IndexedDB key/value store, shared by page and service worker.
(function(root){
  function db(){ return new Promise((res,rej)=>{ const r=indexedDB.open('road-to-goal',1); r.onupgradeneeded=()=>r.result.createObjectStore('kv'); r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error); }); }
  async function get(k){ const d=await db(); return new Promise((res,rej)=>{ const q=d.transaction('kv').objectStore('kv').get(k); q.onsuccess=()=>res(q.result); q.onerror=()=>rej(q.error); }); }
  async function set(k,v){ const d=await db(); return new Promise((res,rej)=>{ const tx=d.transaction('kv','readwrite'); tx.objectStore('kv').put(v,k); tx.oncomplete=()=>res(); tx.onerror=()=>rej(tx.error); }); }
  root.KV={get,set};
})(typeof self!=='undefined'?self:window);
