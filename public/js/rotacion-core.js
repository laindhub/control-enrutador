'use strict';
const PEOPLE=['Renzo','Thomas','Nahuel','Keren','Nicolás'];
const ZONE='America/Argentina/Buenos_Aires';
const START_DAY='2026-12-12';
function dayKey(now=new Date()){const p=new Intl.DateTimeFormat('en-CA',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);return ['year','month','day'].map(k=>p.find(x=>x.type===k).value).join('-');}
function fresh(day=dayKey()){const today=day===START_DAY;return {version:2,day,present:today?[0,1,2]:[0,1,2,3,4],manual:false,opening:today,step:0,lastPair:null,lastRoom:null,mealReverse:false,balanceBase:PEOPLE.map(()=>[0,0]),balanceSeq:0,balanceSince:null,rooms:[{pair:today?[]:[0,1],n:0},{pair:today?[]:[2,3],n:0}],meal:null,meals:[],mealReversePeople:[],counts:PEOPLE.map(()=>[0,0]),last:PEOPLE.map(()=>[0,0]),seq:0,history:[]};}
function mealPeople(s){return Array.isArray(s.meals)?s.meals:(s.meal==null?[]:[s.meal]);}
function syncMealState(s){s.meal=s.meals[0]??null;s.mealReverse=s.mealReversePeople.length>0;}
function active(s){return s.present.filter(i=>!mealPeople(s).includes(i));}
function canMeal(s){return mealPeople(s).length<2&&active(s).length>2;}
function balanceCounts(s,i){return s.counts[i].map((n,role)=>n-(s.balanceBase?.[i]?.[role]||0));}
function restartBalance(s){s.balanceBase=s.counts.map(row=>row.slice());s.balanceSeq=s.seq;s.balanceSince=new Date().toISOString();}
function balanceLast(s,i,role){return Math.max(0,s.last[i][role]-(s.balanceSeq||0));}
function reduced(s){return active(s).length<4;}
function freeFor(s,room){return reduced(s)?active(s):active(s).filter(i=>!s.rooms[1-room].pair.includes(i));}
function floaters(s){return active(s).filter(i=>!s.rooms.some(r=>r.pair.includes(i)));}
function historyTalks(s){
 const talks=[],fixes=new Map();
 for(const event of s.history){
  if(/^(Inicio de hoy|Inicio manual):/.test(event.msg))break;
  const fix=event.historyFix;
  if(fix){const key=fix.room+':'+fix.n;if(!fixes.has(key))fixes.set(key,fix.pair);continue;}
  const launch=launchInfo(event);if(!launch)continue;
  const key=launch.room+':'+launch.n,pair=fixes.has(key)?fixes.get(key):launch.pair;
  if(pair)talks.push({...launch,pair:pair.slice()});
 }
 return talks;
}
function lastTalk(s){return historyTalks(s)[0]??(s.lastPair&&[0,1].includes(s.lastRoom)?{room:s.lastRoom,pair:s.lastPair}:null);}
function nextRoomIndex(s){const last=lastTalk(s);return last?1-last.room:0;}
function canStart(s,room){if(freeFor(s,room).length<2)return false;return active(s).length>=3||nextRoomIndex(s)===room;}
function roleStep(s,last){
 const free=active(s);
 if(free.length<2)return [];
 if(last){
  const [p,e]=last,available=free.filter(i=>i!==p&&i!==e);
  const anchor=s.mealReverse?e:p;
  if(free.includes(anchor)){const other=available[0]??free.find(i=>i!==anchor);return s.mealReverse?[anchor,other]:[other,anchor];}
  const remaining=free.find(i=>last.includes(i));
  if(remaining!==undefined){const other=available[0]??free.find(i=>i!==remaining);return remaining===p?[other,remaining]:[remaining,other];}
 }
 if(s.opening&&free.includes(1)&&free.includes(0))return [1,0];
 return free.slice().sort((a,b)=>balanceCounts(s,a)[0]-balanceCounts(s,b)[0]||a-b).slice(0,2);
}
function anchorPair(s){
 const last=lastTalk(s);
 if(!last)return s.lastPair;
 // The recorded launch determines chronology; current coverage may change its roles.
 return s.lastPair&&s.lastRoom===last.room?s.lastPair:last.pair;
}
function assertState(s){
 const [a,b]=s.rooms.map(r=>r.pair),ids=[...a,...b],shared=a.filter(i=>b.includes(i));
 if(s.rooms.some(r=>r.pair.length!==0&&r.pair.length!==2)||a.length===2&&a[0]===a[1]||b.length===2&&b[0]===b[1]||shared.length>1||shared.some(i=>a.indexOf(i)===b.indexOf(i))||ids.some(i=>!active(s).includes(i)))throw Error('Asignación inválida.');
 if(mealPeople(s).length>2||new Set(mealPeople(s)).size!==mealPeople(s).length||mealPeople(s).some(i=>!s.present.includes(i)))throw Error('Pausa inválida.');
}
function note(s,msg){s.history.unshift({at:new Date().toISOString(),msg});}
function credit(s,i,role){s.counts[i][role]++;s.last[i][role]=++s.seq;}
function suggestion(s,room){
 const r=s.rooms[room],free=freeFor(s,room),available=floaters(s),candidates=[];
 if(reduced(s)){
  const target=nextRoomIndex(s);let next=roleStep(s,anchorPair(s));
  if(active(s).length===3&&target!==null){const other=s.rooms[1-target].pair;if(other.length===2){const common=next.filter(i=>other.includes(i));if(common.length!==1||common.some(i=>next.indexOf(i)===other.indexOf(i)))next=roleStep(s,other);}}
  // Keep the staggered forecast, but allow either room to start when three are available.
  let proposed=target!==null&&target!==room&&next.length===2?roleStep(s,next):next;
  const other=s.rooms[1-room].pair;
  if(active(s).length===3&&other.length===2){
   const shared=proposed.filter(i=>other.includes(i));
   if(shared.length!==1||shared.some(i=>proposed.indexOf(i)===other.indexOf(i)))proposed=roleStep(s,other);
  }
  return proposed;
 }
 if(r.n===0&&s.history.length===0&&r.pair.length===2)return r.pair.slice();
 for(const p of free)for(const e of free){if(p===e)continue;if(r.pair.length===2&&available.length&&!available.includes(p)&&!available.includes(e))continue;
 const total=i=>balanceCounts(s,i).reduce((a,b)=>a+b,0);
 candidates.push({pair:[p,e],score:[balanceCounts(s,p)[0]+balanceCounts(s,e)[1],total(p)+total(e),Number(p===r.pair[0])+Number(e===r.pair[1]),balanceLast(s,p,0)+balanceLast(s,e,1),p,e]});}
 candidates.sort((a,b)=>{for(let i=0;i<a.score.length;i++){const d=a.score[i]-b.score[i];if(d)return d;}return 0;});
 return candidates[0]?.pair||[];
}
function nextRoom(s,room,pair=suggestion(s,room)){
 const free=freeFor(s,room);
 if(!canStart(s,room))throw Error(active(s).length<2?'No hay dos personas disponibles.':'Con dos personas, primero prepará la charla de la otra sala.');
 if(!Array.isArray(pair)||pair.length!==2||pair[0]===pair[1]||!pair.every(i=>free.includes(i)))throw Error('Elegí dos personas disponibles y distintas.');
 const other=s.rooms[1-room],r=s.rooms[room];
 if(reduced(s)&&other.pair.length){
  if(active(s).length===2){other.pair=[];note(s,'Charla '+(2-room)+' liberada: solo hay dos personas disponibles.');}
  else{
   const common=pair.filter(i=>other.pair.includes(i));
   if(common.length!==1||common.some(i=>pair.indexOf(i)===other.pair.indexOf(i)))throw Error('Con tres personas, ambas charlas deben compartir una sola persona en roles diferentes. Liberá la anterior si ya terminó o ajustá el equipo.');
  }
 }
 r.pair=pair.slice();s.lastPair=pair.slice();s.lastRoom=room;r.n++;
 pair.forEach((i,role)=>credit(s,i,role));if(s.opening)s.step++;
 note(s,'Charla '+(room+1)+' · #'+r.n+': '+PEOPLE[pair[0]]+' presenta · '+PEOPLE[pair[1]]+' enruta');
 assertState(s);
}
// A handoff changes the current assignment, not the talk's identity or launch order.
function activeEditPlan(s,room,pair){
 const r=s.rooms[room],other=s.rooms[1-room].pair,free=active(s);
 if(r.pair.length!==2||!Array.isArray(pair)||pair.length!==2||pair[0]===pair[1]||!pair.every(i=>free.includes(i)))return null;
 const compatible=q=>{const shared=pair.filter(i=>q.includes(i));return shared.length<=1&&!shared.some(i=>pair.indexOf(i)===q.indexOf(i));};
 if(compatible(other)&& (reduced(s)||pair.every((i,role)=>!other.includes(i)||r.pair[role]===i)))return {pair:pair.slice(),other:other.slice()};
 if(free.length!==3||other.length!==2)return null;
 // Keep the other room staffed, preserving its presenter and existing roles whenever possible.
 const choices=[];
 for(const p of free)for(const e of free){if(p===e||!compatible([p,e]))continue;choices.push([p,e]);}
 choices.sort((a,b)=>(Number(a[0]!==other[0])+Number(a[1]!==other[1]))-(Number(b[0]!==other[0])+Number(b[1]!==other[1]))||Number(a[0]!==other[0])-Number(b[0]!==other[0])||a[0]-b[0]||a[1]-b[1]);
 return choices.length?{pair:pair.slice(),other:choices[0]}:null;
}
function activeEditPairs(s,room){
 const free=active(s),pairs=[];
 for(const p of free)for(const e of free)if(activeEditPlan(s,room,[p,e]))pairs.push([p,e]);
 return pairs;
}
function launchInfo(event){
 const m=/^Charla ([12]) · #(\d+): (.+) presenta · (.+) enruta$/.exec(event.msg);
 if(!m)return null;
 const pair=[PEOPLE.indexOf(m[3]),PEOPLE.indexOf(m[4])];
 return pair.every(i=>i>=0)&&pair[0]!==pair[1]?{room:Number(m[1])-1,n:Number(m[2]),pair}:null;
}
function historyRecord(s,room,n){
 const launchIndex=s.history.findIndex(e=>{const x=launchInfo(e);return x&&x.room===room&&x.n===n;});
 if(launchIndex<0)return null;
 const launch=s.history[launchIndex],original=launchInfo(launch).pair;
 let credits=original.map(person=>({person,index:launchIndex})),latest=launch,cancelled=false,corrected=false;
 for(let i=launchIndex-1;i>=0;i--){
  const ev=s.history[i],edit=ev.activeEdit,fix=ev.historyFix;
  if(edit?.room===room&&edit.n===n&&Array.isArray(edit.credits)&&!cancelled){
   for(const item of edit.credits)if([0,1].includes(item.role)&&PEOPLE[item.person]!==undefined)credits[item.role]={person:item.person,index:i};
   latest=ev;
  }
  if(fix?.room===room&&fix.n===n){
   if(fix.pair===null){cancelled=true;credits=[];}
   else if(!cancelled&&Array.isArray(fix.pair)&&fix.pair.length===2){credits=credits.map((x,role)=>({...x,person:fix.pair[role]}));}
   corrected=true;latest=ev;
  }
 }
 const pair=cancelled?null:credits.map(x=>x.person);
 return {room,n,at:launch.at,pair,original,credits,cancelled,corrected,token:JSON.stringify([launch.at,launch.msg,latest.at,latest.msg,pair])};
}
function creditedRole(s,room,n,role){
 const rec=historyRecord(s,room,n);
 return rec&&!rec.cancelled?rec.credits[role]:null;
}
function rebuildRoleRecency(s){
 const sequence=new Map();let ordinal=0;
 for(let i=s.history.length-1;i>=0;i--){
  const ev=s.history[i],launch=launchInfo(ev);
  if(launch){for(let role=0;role<2;role++)sequence.set(i+':'+role,++ordinal);}
  else if(Array.isArray(ev.activeEdit?.credits)){for(const item of ev.activeEdit.credits)sequence.set(i+':'+item.role,++ordinal);}
 }
 const offset=Math.max(0,s.seq-ordinal);
 const next=PEOPLE.map(()=>[0,0]);
 for(const ev of s.history){
  const launch=launchInfo(ev);if(!launch)continue;
  const rec=historyRecord(s,launch.room,launch.n);if(!rec||rec.cancelled)continue;
  rec.credits.forEach(({person,index},role)=>{const rank=sequence.get(index+':'+role)||0;next[person][role]=Math.max(next[person][role],rank?offset+rank:0);});
 }
 s.last=next;
}
function fixHistory(s,a){
 const room=a.room,n=a.n,rec=historyRecord(s,room,n),pair=a.pair;
 if(!rec||rec.cancelled||a.token!==rec.token)throw Error('El registro cambió. Volvé a abrir la edición.');
 if(pair!==null&&(!Array.isArray(pair)||pair.length!==2||pair[0]===pair[1]||!pair.every(i=>Number.isInteger(i)&&PEOPLE[i]!==undefined)))throw Error('Elegí dos integrantes distintos.');
 if(pair&&pair.join(',')===rec.pair.join(','))return 'El registro no cambió.';
 const boundary=s.history.findIndex(e=>/^(Inicio de hoy|Inicio manual):/.test(e.msg)||PEOPLE.some(name=>e.msg===name+' llegó al salón.'||e.msg.startsWith(name+' salió del salón.')));
 for(let role=0;role<2;role++){
  const old=rec.credits[role],replacement=pair?.[role];
  if(old.person===replacement)continue;
  if(s.counts[old.person][role]<1)throw Error('No se encontró la asignación original.');
  const before=boundary>=0?old.index>boundary:s.balanceSince!==null&&Date.parse(s.history[old.index].at)<Date.parse(s.balanceSince);
  s.counts[old.person][role]--;
  if(before&&s.balanceBase[old.person][role]>0||s.balanceBase[old.person][role]>s.counts[old.person][role])s.balanceBase[old.person][role]--;
  if(replacement!==undefined){s.counts[replacement][role]++;if(before)s.balanceBase[replacement][role]++;}
 }
 const wasLatest=lastTalk(s)?.room===room&&lastTalk(s)?.n===n;
 const current=s.rooms[room],isCurrent=current.n===n&&current.pair.length===2;
 let liveChanged=false;
 if(isCurrent&&pair===null){current.pair=[];liveChanged=true;}
 else if(isCurrent&&pair&&current.pair.join(',')===rec.pair.join(',')){
  const plan=activeEditPlan(s,room,pair);
  if(plan&&plan.other.join(',')===s.rooms[1-room].pair.join(',')){current.pair=pair.slice();liveChanged=true;}
 }
 const message='Charla '+(room+1)+' · #'+n+(pair?' · Corrección de historial: '+PEOPLE[pair[0]]+' presenta · '+PEOPLE[pair[1]]+' enruta':' · Anulada: no se realizó');
 note(s,message);s.history[0].historyFix={room,n,pair:pair===null?null:pair.slice()};
 if(wasLatest){
  const last=historyTalks(s)[0],effective=last?historyRecord(s,last.room,last.n):null;
  s.lastRoom=last?.room??null;s.lastPair=effective?.pair?.slice()??null;
 }
 rebuildRoleRecency(s);
 assertState(s);
 return (pair?'Historial corregido.':'Charla anulada.')+(isCurrent&&!liveChanged?' El equipo activo no se modificó.':liveChanged?' Se actualizó también la sala activa.':'');
}
function applyHandoff(s,room,pair){
 const r=s.rooms[room];
 const previous=r.pair.slice(),changes=[],credits=[];
 for(let role=0;role<2;role++){
  if(previous[role]===pair[role])continue;
  changes.push((role===0?'Presentación':'Enrutamiento')+': '+PEOPLE[previous[role]]+' → '+PEOPLE[pair[role]]);
  const old=creditedRole(s,room,r.n,role);
  if(old&&old.person!==pair[role]){
   if(s.counts[old.person][role]<1)throw Error('No se encontró el crédito original de la charla.');
   const boundary=s.history.findIndex(e=>/^(Inicio de hoy|Inicio manual):/.test(e.msg)||PEOPLE.some(name=>e.msg===name+' llegó al salón.'||e.msg.startsWith(name+' salió del salón.')));
   const wasBefore=boundary>=0?old.index>boundary:s.balanceSince!==null&&Date.parse(s.history[old.index].at)<Date.parse(s.balanceSince);
   s.counts[old.person][role]--;
   if((wasBefore&&s.balanceBase[old.person][role]>0)||s.balanceBase[old.person][role]>s.counts[old.person][role])s.balanceBase[old.person][role]--;
   credit(s,pair[role],role);
   credits.push({role,person:pair[role]});
  }
 }
 if(!changes.length)return 'El equipo actual no cambió.';
 r.pair=pair.slice();
 if(lastTalk(s)?.room===room){s.lastPair=pair.slice();s.lastRoom=room;}
 note(s,'Charla '+(room+1)+' · #'+r.n+' · Relevo: '+changes.join(' · '));
 s.history[0].activeEdit={room,n:r.n,credits};
 return 'Equipo actual de Charla '+(room+1)+' actualizado.';
}
function editActive(s,room,pair,expected){
 const r=s.rooms[room],other=s.rooms[1-room];
 if(!expected||expected.n!==r.n||!Array.isArray(expected.pair)||expected.pair.join(',')!==r.pair.join(','))throw Error('La charla activa cambió. Volvé a abrir la edición.');
 const plan=activeEditPlan(s,room,pair);
 if(!plan)throw Error('Elegí dos integrantes disponibles, sin conflictos con la otra charla.');
 const adjusts=plan.other.join(',')!==other.pair.join(',');
 if(adjusts&&(!expected.other||expected.other.n!==other.n||expected.other.pair?.join(',')!==other.pair.join(',')||expected.other.next?.join(',')!==plan.other.join(',')))throw Error('Revisá y confirmá el ajuste de la otra charla antes de guardar.');
 if(adjusts)applyHandoff(s,1-room,plan.other);
 const msg=applyHandoff(s,room,plan.pair);
 assertState(s);return msg+(adjusts?' También se ajustó Charla '+(2-room)+'.':'');
}
function release(s,room){s.rooms[room].pair=[];note(s,'Charla '+(room+1)+' liberada.');}
function coverOrRelease(s,i){
 const last=lastTalk(s),order=last?[last.room,1-last.room]:[0,1],messages=[];
 if(active(s).length<3&&s.rooms.every(r=>r.pair.length)){
  const older=order[1];s.rooms[older].pair=[];messages.push('Charla '+(older+1)+' liberada por equipo reducido.');
 }
 for(const room of order){
  const r=s.rooms[room],role=r.pair.indexOf(i);if(role<0)continue;
  const other=s.rooms[1-room].pair;
  const sharedCover=active(s).length===3&&other.length===2&&!other.includes(r.pair[1-role])&&active(s).includes(other[1-role])&&other[1-role]!==r.pair[1-role]?other[1-role]:undefined;
  const cover=floaters(s)[0]??sharedCover;
  if(cover===undefined){r.pair=[];messages.push('Charla '+(room+1)+' liberada por falta de cobertura.');continue;}
  r.pair[role]=cover;if(s.lastRoom===room)s.lastPair=r.pair.slice();
  messages.push(PEOPLE[cover]+' cubre '+(role===0?'presentación':'enrutamiento')+' de Charla '+(room+1)+'.');
 }
 // When the last room loses its team, continue from the room still covered.
 if(last&&!s.rooms[last.room].pair.length&&s.rooms[1-last.room].pair.length){
  s.lastPair=s.rooms[1-last.room].pair.slice();s.lastRoom=last.room;
 }
 return messages.length?' '+messages.join(' '):'';
}
function presence(s,i,on){if(on){if(!s.present.includes(i))s.present.push(i);s.present.sort((a,b)=>a-b);if(s.present.length>3)s.opening=false;note(s,PEOPLE[i]+' llegó al salón.');}else{ s.present=s.present.filter(x=>x!==i);if(mealPeople(s).includes(i)){s.meals=s.meals.filter(x=>x!==i);s.mealReversePeople=s.mealReversePeople.filter(x=>x!==i);syncMealState(s);}note(s,PEOPLE[i]+' salió del salón.'+coverOrRelease(s,i));}restartBalance(s);assertState(s);}
function startMeal(s,i){
 if(mealPeople(s).length>=2)throw Error('Ya hay dos personas comiendo.');
 if(!active(s).includes(i))throw Error('Seleccioná una persona disponible.');
 if(!canMeal(s))throw Error('Deben quedar al menos dos personas disponibles para cubrir una charla.');
 const latest=lastTalk(s),latestPair=latest?s.rooms[latest.room].pair:[];
 const reverse=(latestPair.length?latestPair:s.lastPair||[])[1]===i||(!latestPair.includes(i)&&s.rooms.some(r=>r.pair[1]===i));
 s.meals.push(i);if(reverse)s.mealReversePeople.push(i);syncMealState(s);
 const msg=PEOPLE[i]+' salió a comer.'+coverOrRelease(s,i)+(reverse?' Rotación inversa durante la pausa si quedan menos de cuatro activos.':'');
 note(s,msg);assertState(s);return msg;
}
function endMeal(s,i){
 const paused=mealPeople(s);
 if(i===undefined){if(paused.length!==1)throw Error('Seleccioná quién volvió al salón.');i=paused[0];}
 if(!paused.includes(i))throw Error('Esa persona no está en pausa.');
 s.meals=s.meals.filter(x=>x!==i);s.mealReversePeople=s.mealReversePeople.filter(x=>x!==i);syncMealState(s);
 const msg=PEOPLE[i]+' volvió al salón y queda disponible.';note(s,msg);assertState(s);return msg;
}
function preset(s){s.present=[0,1,2];s.meal=null;s.meals=[];s.mealReversePeople=[];s.rooms.forEach(r=>r.pair=[]);s.manual=false;s.opening=true;s.step=0;s.lastPair=null;s.lastRoom=null;s.mealReverse=false;note(s,'Inicio de hoy: Thomas, Renzo y Nahuel presentes.');restartBalance(s);assertState(s);}

// Migrate existing browser data without losing the day's assignment history.
function migrate(s){
 if(s.version===1)Object.assign(s,{version:2,present:[0,1,2,3,4],manual:false,opening:false,step:0});
 if(!Object.hasOwn(s,'lastPair')){
  const p=PEOPLE.map((_,i)=>i).sort((a,b)=>s.last[b][0]-s.last[a][0])[0];
  const e=PEOPLE.map((_,i)=>i).sort((a,b)=>s.last[b][1]-s.last[a][1])[0];
  s.lastPair=s.seq>0&&p!==e?[p,e]:null;
  s.lastRoom=s.lastPair?s.rooms.findIndex(r=>r.pair.join(',')===s.lastPair.join(',')):null;
  if(s.lastRoom===-1)s.lastRoom=null;
 }
 s.mealReverse=Boolean(s.mealReverse);
 if(!Object.hasOwn(s,'meals'))s.meals=s.meal==null?[]:[s.meal];
 if(!Object.hasOwn(s,'mealReversePeople'))s.mealReversePeople=s.mealReverse?s.meals.slice():[];
 if(Array.isArray(s.meals)&&Array.isArray(s.mealReversePeople))syncMealState(s);
 if(!Object.hasOwn(s,'balanceBase')){
  const boundary=s.history.findIndex(e=>/^(Inicio de hoy|Inicio manual):/.test(e.msg)||PEOPLE.some(name=>e.msg===name+' llegó al salón.'||e.msg.startsWith(name+' salió del salón.')));
  if(boundary<0){s.balanceBase=PEOPLE.map(()=>[0,0]);s.balanceSeq=0;s.balanceSince=null;}
  else{
   const recent=historyTalks({...s,history:s.history.slice(0,boundary)}),delta=PEOPLE.map(()=>[0,0]);
   recent.forEach(({pair})=>pair.forEach((i,role)=>delta[i][role]++));
   s.balanceBase=s.counts.map((row,i)=>row.map((n,role)=>Math.max(0,n-delta[i][role])));
   s.balanceSeq=Math.max(0,s.seq-recent.length*2);s.balanceSince=s.history[boundary].at;
  }
 }
 validate(s);return s;
}
function validate(s){
 const validId=i=>Number.isInteger(i)&&i>=0&&i<5;
 const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000;
 const matrix=a=>Array.isArray(a)&&a.length===5&&a.every(row=>Array.isArray(row)&&row.length===2&&row.every(count));
 if(!s||s.version!==2||!/^\d{4}-\d{2}-\d{2}$/.test(s.day)||!Array.isArray(s.present)||s.present.length>5||!s.present.every(validId)||new Set(s.present).size!==s.present.length||!Array.isArray(s.rooms)||s.rooms.length!==2||!s.rooms.every(r=>r&&Array.isArray(r.pair)&&r.pair.every(validId)&&count(r.n))||!matrix(s.counts)||!matrix(s.last)||!count(s.seq)||!count(s.step)||typeof s.manual!=='boolean'||typeof s.opening!=='boolean'||typeof s.mealReverse!=='boolean'||!(s.meal===null||validId(s.meal))||!(s.lastRoom===null||s.lastRoom===0||s.lastRoom===1)||!(s.lastPair===null||(Array.isArray(s.lastPair)&&s.lastPair.length===2&&s.lastPair.every(validId)&&s.lastPair[0]!==s.lastPair[1]))||!Array.isArray(s.history)||s.history.length>3000||!s.history.every(e=>e&&typeof e.msg==='string'&&e.msg.length<=350&&typeof e.at==='string'&&Number.isFinite(Date.parse(e.at))))throw Error('Estado de rotación inválido.');
 if(!Array.isArray(s.meals)||s.meals.length>2||!s.meals.every(validId)||new Set(s.meals).size!==s.meals.length||!Array.isArray(s.mealReversePeople)||new Set(s.mealReversePeople).size!==s.mealReversePeople.length||!s.mealReversePeople.every(i=>s.meals.includes(i))||s.meal!==(s.meals[0]??null)||s.mealReverse!==(s.mealReversePeople.length>0))throw Error('Pausas inválidas.');
 if(!matrix(s.balanceBase)||s.balanceBase.some((row,i)=>row.some((n,role)=>n>s.counts[i][role]))||!count(s.balanceSeq)||s.balanceSeq>s.seq||!(s.balanceSince===null||typeof s.balanceSince==='string'&&Number.isFinite(Date.parse(s.balanceSince))))throw Error('Tramo de reparto inválido.');
 assertState(s);return s;
}
function apply(s,a){
 if(!a||typeof a!=='object')throw Error('Acción inválida.');
 const room=a.room,person=a.person;
 const isRoom=room===0||room===1;
 const isPerson=Number.isInteger(person)&&person>=0&&person<5;
 let msg;
 switch(a.type){
 case 'new':if(!isRoom)throw Error('Charla inválida.');nextRoom(s,room,a.pair===null||a.pair===undefined?undefined:a.pair);msg='Charla '+(room+1)+' preparada.';break;
 case 'fixHistory':if(!isRoom||!Number.isSafeInteger(a.n)||a.n<1)throw Error('Registro inválido.');msg=fixHistory(s,a);break;
 case 'editActive':if(!isRoom)throw Error('Charla inválida.');msg=editActive(s,room,a.pair,a.expected);break;
 case 'release':if(!isRoom)throw Error('Charla inválida.');release(s,room);break;
 case 'presence':if(!isPerson||typeof a.on!=='boolean')throw Error('Persona inválida.');if(s.present.includes(person)!==a.on)presence(s,person,a.on);break;
 case 'manual':if(typeof a.on!=='boolean')throw Error('Modo inválido.');s.manual=a.on;break;
 case 'preset':preset(s);break;
 case 'both':if(reduced(s))throw Error('No hay cuatro personas disponibles.');nextRoom(s,0);nextRoom(s,1);break;
 case 'meal':if(!isPerson)throw Error('Persona inválida.');msg=startMeal(s,person);break;
 case 'back':if(person!==undefined&&!isPerson)throw Error('Persona inválida.');msg=endMeal(s,person);break;
 case 'reset':Object.assign(s,fresh(s.day));break;
 default:throw Error('Acción desconocida.');
 }
 validate(s);return msg||'Equipos actualizados.';
}
export {PEOPLE,ZONE,START_DAY,dayKey,fresh,active,mealPeople,canMeal,reduced,freeFor,floaters,suggestion,nextRoomIndex,canStart,historyTalks,balanceCounts,activeEditPairs,activeEditPlan,historyRecord,launchInfo,migrate,validate,apply};
