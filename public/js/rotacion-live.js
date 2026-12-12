import {PEOPLE,ZONE,START_DAY,dayKey,fresh,active,mealPeople,canMeal,reduced,freeFor,suggestion,nextRoomIndex,canStart,balanceCounts,activeEditPairs,activeEditPlan,historyRecord,migrate,validate,apply} from './rotacion-core.js?v=history-fix-9';
const $=id=>document.getElementById(id),PREFIX='masduenos.rotation.live.',LEGACY='masduenos.rotation.v1';
const clone=x=>JSON.parse(JSON.stringify(x));
const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'_'+Math.random().toString(36).slice(2)+'_'+Math.random().toString(36).slice(2);
let storageOK=true,network='connecting',errorText='',busy=false,retryDelay=1000,lastDay=dayKey(),wake;
const memory=new Map();
function getRaw(key){try{return localStorage.getItem(key);}catch{storageOK=false;return null;}}
function store(day,r){memory.set(day,r);try{localStorage.setItem(PREFIX+day,JSON.stringify(r));storageOK=true;}catch{storageOK=false;}}
function record(day){
 try{const raw=getRaw(PREFIX+day);if(raw){const r=JSON.parse(raw);migrate(r.state);if(!Array.isArray(r.queue)||!Number.isInteger(r.revision))throw Error('cache');memory.set(day,r);return r;}}catch{storageOK=false;}
 if(memory.has(day))return memory.get(day);
 let state=fresh(day),legacy=false;
 try{const raw=getRaw(LEGACY);if(raw){const v=JSON.parse(raw);if(v.day===day){state=migrate(v);legacy=v.history.length>0||v.rooms.some(r=>r.n>0)||v.meal!==null||JSON.stringify(v.present)!==JSON.stringify(fresh(day).present)||v.manual!==fresh(day).manual;}}}catch{}
 const r={state,revision:0,queue:legacy?[{id:uid(),action:{type:'seed'},seed:clone(state)}]:[],conflict:null};
 store(day,r);return r;
}
let current=record(lastDay),state=current.state;
function updateCurrent(force=false){const day=dayKey(),next=record(day),changed=force||day!==lastDay||JSON.stringify(current.state)!==JSON.stringify(next.state);lastDay=day;current=next;state=next.state;if(changed)render();else renderSync();}
function locked(name,fn){return navigator.locks?.request?navigator.locks.request(name,fn):Promise.resolve().then(fn);}
function localLock(day,fn){return locked(PREFIX+'local.'+day,fn);}
function renderSync(){
 const queued=current.queue.length,conflict=current.conflict;
 let previous=0;try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k?.startsWith(PREFIX)&&/^\d{4}-\d{2}-\d{2}$/.test(k.slice(PREFIX.length))&&k!==PREFIX+lastDay){const r=JSON.parse(localStorage.getItem(k));previous+=r.queue?.length||0;}}}catch{}
 const pending=queued+previous;
 let label=conflict?'Conflicto de cambios · requiere revisión':network==='offline'?'Sin conexión · reintento automático':pending?pending+' cambio(s) pendiente(s) · sincronización automática':network==='online'?'Sincronizado con el servidor':'Conectando con el servidor…';
 if(!storageOK)label+=' · copia local no disponible';
 const indicator=$('syncText'),mode=conflict||!storageOK?'error':network==='offline'?'offline':pending||network!=='online'?'pending':'online';
 indicator.dataset.mode=mode;indicator.title=label;indicator.setAttribute('aria-label',label);
 if(indicator.classList?.contains('sync-indicator'))indicator.textContent='';else indicator.textContent=label;
 const warning=$('syncWarning');if(warning)warning.hidden=!conflict&&storageOK;
 $('syncConflict').hidden=!conflict&&storageOK;
 $('syncConflictText').textContent=conflict?conflict.message:!storageOK?'No se pudo guardar la copia local. Mantené la app abierta hasta recuperar la sincronización.':'';
 $('syncUseServer').hidden=!conflict;
 $('syncReapply').hidden=!conflict||current.queue.some(q=>q.action.type==='seed');
 const storage=$('storage');if(storage)storage.textContent=storageOK?'Copia local activa · servidor central MySQL':'Sin copia local persistente';
}
const editing=[false,false];
let currentEdit=null;
function updateCurrentEditor(keep=true,changed=null){
 if(!currentEdit)return;
 const {room,expected}=currentEdit,r=state.rooms[room],pairs=activeEditPairs(state,room);
 if(r.n!==expected.n||r.pair.join(',')!==expected.pair.join(',')||!pairs.length){
  $('currentDialog').close();currentEdit=null;status('La charla cambió. Volvé a abrir la edición.',true);return;
 }
 let p=keep?Number($('currentP').value):r.pair[0],e=keep?Number($('currentE').value):r.pair[1];
 const all=active(state),three=all.length===3;
 if(three){
  if(!all.includes(p))p=r.pair[0];
  if(!all.includes(e))e=r.pair[1];
  if(p===e){const other=changed==='e'?currentEdit.selection?.[1]:currentEdit.selection?.[0];const replacement=all.includes(other)&&other!==p?other:all.find(i=>i!==p);if(changed==='e')p=replacement;else e=replacement;}
  fillSelect('currentP',all,p);fillSelect('currentE',all,e);
 }else{
  const presenters=[...new Set(pairs.map(x=>x[0]))];fillSelect('currentP',presenters,p);
  p=Number($('currentP').value);
  fillSelect('currentE',pairs.filter(x=>x[0]===p).map(x=>x[1]),e);e=Number($('currentE').value);
 }
 currentEdit.selection=[p,e];
 const other=state.rooms[1-room],plan=activeEditPlan(state,room,[p,e]);
 const adjusts=plan&&plan.other.join(',')!==other.pair.join(',');
 currentEdit.adjustment=adjusts?{n:other.n,pair:other.pair.slice(),next:plan.other.slice()}:null;
 const note=$('currentAdjustNote');
 if(note){note.hidden=!adjusts;note.textContent=adjusts?'Para mantener ambas salas cubiertas, Charla '+(2-room)+' quedará con '+PEOPLE[plan.other[0]]+' presentando y '+PEOPLE[plan.other[1]]+' enrutando.':'';}
 $('currentSave').textContent=adjusts?'Guardar y ajustar ambas':'Guardar cambios';
 $('currentSave').disabled=!plan;
}
function openCurrentEditor(room){
 const dialog=$('currentDialog'),r=state.rooms[room];if(!dialog)return;
 if(!activeEditPairs(state,room).length){status('No hay una charla actual disponible para editar.',true);return;}
 currentEdit={room,expected:{n:r.n,pair:r.pair.slice()}};
 $('currentTitle').textContent='Editar actual · Charla '+(room+1);
 updateCurrentEditor(false);
 if(!dialog.open)dialog.showModal();
}
function actionPair(room){return editing[room]?[Number($('mp'+room).value),Number($('me'+room).value)]:null;}
function closeEditor(room){editing[room]=false;}
function renderEditor(room){$('manual'+room).hidden=!editing[room];$('nextTeam'+room).hidden=editing[room];$('edit'+room).textContent=editing[room]?'Cancelar edición':'Editar equipo';$('edit'+room).setAttribute('aria-expanded',String(editing[room]));$('new'+room).textContent=editing[room]?'Confirmar equipo':canStart(state,room)?'+ Nueva charla':active(state).length<2?'Sin equipo disponible':'Esperando turno';}
async function act(action){
 const day=dayKey();
 try{await localLock(day,()=>{const r=record(day);if(r.conflict)throw Error('Resolvé primero los cambios pendientes.');const draft=clone(r.state),msg=apply(draft,action);r.queue.push({id:uid(),action:clone(action)});r.state=draft;store(day,r);status(msg);});updateCurrent(true);kick();void flush(day).then(()=>updateCurrent()).catch(e=>{network='offline';updateCurrent();});}
 catch(e){updateCurrent(true);status(e.message,true);}
}
async function request(day,{method='GET',since,wait=false,body}={}){
 const query=new URLSearchParams({day});if(since!==undefined)query.set('since',String(since));if(wait)query.set('wait','1');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),wait?16000:9000);
 try{const res=await fetch('/api/rotacion?'+query,{method,credentials:'omit',cache:'no-store',headers:method==='POST'?{'Content-Type':'application/json'}:{Accept:'application/json'},body:body?JSON.stringify(body):undefined,signal:controller.signal});let data;try{data=await res.json();}catch{throw Error('Servidor no disponible');}if(!res.ok&&![409,422].includes(res.status))throw Error(data.error||'Servidor no disponible');network='online';errorText='';return {status:res.status,...data};}finally{clearTimeout(timer);}
}
function optimistic(server,queue){let s=clone(server);for(const q of queue){if(q.action.type==='seed')s=clone(q.seed);else apply(s,q.action);}return s;}
async function markConflict(day,snapshot,message){await localLock(day,()=>{const r=record(day);r.conflict={revision:snapshot.revision,state:snapshot.state,message};store(day,r);});}
async function flush(day){
 return locked(PREFIX+'sync.'+day,async()=>{
  let r=record(day);if(r.conflict)return;
  // Always read once after startup or reconnect, to refresh CSRF and discover remote state.
  if(!r.queue.length){
   const remote=await request(day);
   await localLock(day,()=>{const latest=record(day);if(!latest.queue.length&&!latest.conflict&&remote.state&&remote.revision>=latest.revision){latest.state=migrate(remote.state);latest.revision=remote.revision;store(day,latest);}});r=record(day);
  }
  while(r.queue.length&&!r.conflict){
   const q=r.queue[0],expected=r.revision;
   const result=await request(day,{method:'POST',body:{day,id:q.id,expected,action:q.action,seed:q.seed}});
   if(result.status===409){await markConflict(day,result,'Otro dispositivo cambió la organización. Revisá antes de aplicar tus cambios pendientes.');break;}
   if(result.status===422){const remote=await request(day);await markConflict(day,remote,result.error||'El cambio ya no es válido.');break;}
   await localLock(day,()=>{const latest=record(day);if(latest.queue[0]?.id!==q.id)return;latest.queue.shift();latest.revision=result.revision;try{latest.state=optimistic(migrate(result.state),latest.queue);}catch(e){latest.conflict={state:result.state,revision:result.revision,message:'Un cambio pendiente dejó de ser válido: '+e.message};}store(day,latest);});r=record(day);
  }
 });
}
async function resolveConflict(reapply){
 const day=dayKey();try{await localLock(day,()=>{const r=record(day),c=r.conflict;if(!c)return;const server=c.state||fresh(day);
 // Preserve a separate backup of the local branch before any resolution.
 try{localStorage.setItem(PREFIX+'backup.'+day+'.'+uid(),JSON.stringify(r));}catch{}
 if(reapply){if(r.queue.some(q=>q.action.type==='seed'))throw Error('El historial inicial no puede fusionarse automáticamente.');r.state=optimistic(server,r.queue);r.queue=r.queue.map(q=>({...q,id:uid()}));}else{r.queue=[];r.state=clone(server);}
 r.revision=c.revision;r.conflict=null;store(day,r);});updateCurrent(true);kick();}catch(e){status(e.message,true);}
}
function pendingDays(){const days=new Set([dayKey()]);try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k?.startsWith(PREFIX)){const day=k.slice(PREFIX.length);if(/^\d{4}-\d{2}-\d{2}$/.test(day)&&record(day).queue.length&&!record(day).conflict)days.add(day);}}}catch{}return [...days];}
function kick(){if(wake){const fn=wake;wake=null;fn();}}
function delay(ms){return new Promise(resolve=>{const t=setTimeout(()=>{wake=null;resolve();},ms);wake=()=>{clearTimeout(t);resolve();};});}
async function loop(){
 if(busy)return;busy=true;
 while(true){
  try{
   for(const day of pendingDays())await flush(day);
   retryDelay=1000;updateCurrent();
   const day=dayKey(),r=record(day);
   // Long polling wakes immediately on a committed mutation; timeout also covers proxy/worker failures.
   if(r.conflict){await delay(2500);continue;}
   if(r.queue.length){await delay(100);continue;}
   const remote=await request(day,{since:r.revision,wait:true});
   await localLock(day,()=>{const latest=record(day);if(!latest.queue.length&&!latest.conflict&&remote.state&&remote.revision>=latest.revision){latest.state=migrate(remote.state);latest.revision=remote.revision;store(day,latest);}});
   updateCurrent();
  }catch(e){network='offline';errorText=e.message;updateCurrent();await delay(retryDelay);retryDelay=Math.min(30000,retryDelay*2);}
 }
}
 function el(tag,txt){const n=document.createElement(tag);n.textContent=txt;return n;}
 function status(msg,error=false){$('status').textContent=msg;$('status').classList.toggle('error',error);}
 function fillSelect(id,ids,value){const field=$(id);field.replaceChildren(...ids.map(i=>{const o=el('option',PEOPLE[i]);o.value=String(i);return o;}));if(ids.includes(value))field.value=String(value);field.disabled=ids.length===0;}
let statsMode='day';
 function renderStats(){
  const phase=statsMode==='phase';
  $('statsDay')?.setAttribute('aria-pressed',String(!phase));
  $('statsPhase')?.setAttribute('aria-pressed',String(phase));
  const detail=$('balanceNote'),since=state.balanceSince?new Date(state.balanceSince).toLocaleTimeString('es-AR',{timeZone:ZONE,hour:'2-digit',minute:'2-digit'}):null;
  if(detail)detail.textContent=phase?(since?'Desde las '+since+' · último cambio de integrantes.':'Desde el inicio del día.')+' El reparto se equilibra en este período.':(since?'Acumulado de todo el día. El equilibrio se calcula desde las '+since+'.':'Acumulado desde el inicio del día.');
  const rows=PEOPLE.map((name,i)=>{const values=phase?balanceCounts(state,i):state.counts[i];return {name,p:values[0],e:values[1],total:values[0]+values[1]};});
  const totalP=rows.reduce((sum,r)=>sum+r.p,0),totalE=rows.reduce((sum,r)=>sum+r.e,0);
  const max=Math.max(1,...rows.map(r=>r.total));
  $('statsTotal').textContent=String(totalP+totalE);$('statsPresent').textContent=String(totalP);$('statsRoute').textContent=String(totalE);
  $('stats').replaceChildren(...rows.map(r=>{
   const item=el('div','');item.className='reparto-person';item.setAttribute('role','listitem');
   const head=el('div','');head.className='reparto-row-head';
   const name=el('div','');name.className='reparto-person-name';const initial=el('span',r.name[0]);initial.className='reparto-initial';initial.setAttribute('aria-hidden','true');name.append(initial,el('span',r.name));
   const total=el('strong',String(r.total));total.className='reparto-total';total.append(el('small','total'));head.append(name,total);
   const track=el('div','');track.className='reparto-track';track.setAttribute('aria-hidden','true');
   for(const [role,n] of [['present',r.p],['route',r.e]]){const segment=el('span','');segment.className='reparto-segment '+role;segment.style.width=(n/max*100)+'%';track.append(segment);}
   const values=el('div','');values.className='reparto-values';const p=el('span',r.p+' presentó');p.className='present';const e=el('span',r.e+' enrutó');e.className='route';values.append(p,e);
   item.append(head,track,values);return item;
  }));
  const ticks=[...new Set([0,Math.floor(max/2),max])];
  $('statsAxis').replaceChildren(...ticks.map(n=>el('span',String(n))));
 }

const timelineIcons={
 edit:['M12 20h9','M16 4l4 4','M4 16l12-12a2.8 2.8 0 0 1 4 4L8 20H4z'],
 talk:['M3 4h18v12H3z','M12 16v4','M8 20h8'],
 present:['M4 4h16v12H4z','M8 20h8','M12 16v4'],
 route:['M5 5h4v4H5z','M15 15h4v4h-4z','M9 7h6a2 2 0 0 1 2 2v6','M7 9v6a2 2 0 0 0 2 2h6'],
 handoff:['M3 7h17','m16 3 4 4-4 4','M21 17H4','m8 13-4 4 4 4'],
 arrival:['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2','M19 8v6','M16 11h6','M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8'],
 departure:['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2','M16 11h6','M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8'],
 meal:['M3 2v7a3 3 0 0 0 6 0V2','M6 2v20','M18 2c-3 3-4 6-4 10h5','M19 2v20'],
 return:['M9 10H3V4','M3 10l4-4a8 8 0 1 1-1 12'],
 release:['M5 5h14v14H5z','m9 9 6 6','m15 9-6 6'],
 start:['M12 3v4','M12 17v4','M3 12h4','M17 12h4','M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6'],
 arrow:['M4 12h16','m14 6 6 6-6 6'],
 other:['M3 12a9 9 0 1 0 3-6.7','M3 4v6h6','M12 7v5l3 2']
};
function historyIcon(kind){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 for(const [key,val] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(key,val);
 for(const d of timelineIcons[kind]||timelineIcons.other){const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d',d);svg.append(path);}
 return svg;
}
function describeHistory(msg){
 let m;
 const roomColor=room=>room==='1'?'blue':'orange';
 if((m=/^Charla ([12]) · #(\d+): (.+) presenta · (.+) enruta$/.exec(msg)))return {kind:'talk',color:roomColor(m[1]),tag:'Charla '+m[1]+' · #'+m[2],title:'Nueva charla',roles:[m[3],m[4]]};
 if((m=/^Charla ([12]) · #(\d+) · Relevo: (.+)$/.exec(msg))){
  const changes=m[3].split(' · ').map(part=>/^(Presentación|Enrutamiento): (.+) → (.+)$/.exec(part));
  return {kind:'handoff',color:roomColor(m[1]),tag:'Charla '+m[1]+' · #'+m[2],title:'Relevo de equipo',changes:changes.every(Boolean)?changes.map(x=>x.slice(1)):null,detail:changes.every(Boolean)?'':m[3]};
 }
 if((m=/^(.+?) llegó al salón\.(.*)$/.exec(msg)))return {kind:'arrival',tag:'Ingreso',title:m[1]+' llegó al salón',detail:m[2].trim()};
 if((m=/^(.+?) salió del salón\.(.*)$/.exec(msg)))return {kind:'departure',tag:'Salida',title:m[1]+' salió del salón',detail:m[2].trim()};
 if((m=/^(.+?) salió a comer\.(.*)$/.exec(msg)))return {kind:'meal',tag:'Pausa',title:m[1]+' salió a comer',detail:m[2].trim()};
 if((m=/^(.+?) volvió al salón y queda disponible\.(.*)$/.exec(msg)))return {kind:'return',tag:'Regreso',title:m[1]+' volvió al salón',detail:('Disponible para trabajar. '+m[2]).trim()};
 if((m=/^Charla ([12]) liberada(.*)$/.exec(msg)))return {kind:'release',color:roomColor(m[1]),tag:'Charla '+m[1],title:'Charla liberada',detail:msg};
 if((m=/^(Inicio de hoy|Inicio manual): (.+)$/.exec(msg)))return {kind:'start',tag:'Inicio',title:'Inicio de jornada',detail:m[2]};
 return {kind:'other',tag:'Actividad',title:msg};
}
let historyEditor=null;
function openHistoryEditor(room,n){
 const rec=historyRecord(state,room,n),dialog=$('historyDialog');
 if(!rec||rec.cancelled||!dialog){status('Este registro no está disponible para editar.',true);return;}
 historyEditor={room,n,token:rec.token};
 $('historyEditTitle').textContent='Editar · Charla '+(room+1)+' #'+n;
 $('historyEditInfo').textContent='Registro de las '+new Date(rec.at).toLocaleTimeString('es-AR',{timeZone:ZONE,hour:'2-digit',minute:'2-digit'})+'. Elegí quiénes realizaron realmente la charla.';
 const all=PEOPLE.map((_,i)=>i);fillSelect('historyEditP',all,rec.pair[0]);fillSelect('historyEditE',all,rec.pair[1]);
 validateHistoryEditor();dialog.showModal();
}
function validateHistoryEditor(){
 if(!historyEditor)return;
 const rec=historyRecord(state,historyEditor.room,historyEditor.n);
 const valid=rec&&!rec.cancelled&&rec.token===historyEditor.token;
 $('historyEditSave').disabled=!valid||$('historyEditP').value===$('historyEditE').value;
 $('historyEditVoid').disabled=!valid;
 if(!valid)$('historyEditInfo').textContent='El registro cambió desde otro dispositivo. Cerrá y volvé a abrir la edición.';
}
function submitHistoryEditor(pair){
 if(!historyEditor)return;
 const rec=historyRecord(state,historyEditor.room,historyEditor.n);
 if(!rec||rec.token!==historyEditor.token||rec.cancelled){validateHistoryEditor();return;}
 if(pair===null&&!confirm('¿Anular esta charla? Se descontarán ambas asignaciones y quedará un registro de la anulación.'))return;
 const action={type:'fixHistory',...historyEditor,pair};historyEditor=null;$('historyDialog').close();act(action);
}
function renderHistory(){
 const host=$('history'),count=$('historyCount'),events=state.history,records=new Map();
 if(historyEditor)validateHistoryEditor();
 if(count)count.textContent=events.length+' '+(events.length===1?'movimiento':'movimientos')+' · más recientes primero';
 if(!events.length){const empty=el('div','');empty.className='timeline-empty';empty.append(historyIcon('other'),el('span','Todavía no se registraron movimientos.'));host.replaceChildren(empty);return;}
 host.replaceChildren(...events.map(ev=>{
  let info=describeHistory(ev.msg);
  const fix=ev.historyFix;
  if(fix){info={kind:'correction',color:fix.room===0?'blue':'orange',tag:'Charla '+(fix.room+1)+' · #'+fix.n,title:fix.pair?'Historial corregido':'Charla anulada',roles:fix.pair?.map(i=>PEOPLE[i]),detail:fix.pair?'Corrección de las asignaciones registradas.':'No se realizó. No suma al reparto.'};}
  const match=/^Charla ([12]) · #(\d+)(?::| · Relevo:)/.exec(ev.msg);
  const room=fix?fix.room:match?Number(match[1])-1:null,n=fix?fix.n:match?Number(match[2]):null,key=room+':'+n;
  let rec=null;
  if(room!==null&&n!==null){if(!records.has(key))records.set(key,historyRecord(state,room,n));rec=records.get(key);}
  const item=el('div','');item.className='timeline-item '+info.kind+(info.color?' '+info.color:'')+(rec?.cancelled?' cancelled':'');item.setAttribute('role','listitem');
  const marker=el('div','');marker.className='timeline-marker';marker.append(historyIcon(info.kind==='correction'?'edit':info.kind));
  const card=el('div','');card.className='timeline-card';
  const head=el('div','');head.className='timeline-card-head';
  const tag=el('span',info.tag);tag.className='timeline-tag';
  const time=el('time',new Date(ev.at).toLocaleTimeString('es-AR',{timeZone:ZONE,hour:'2-digit',minute:'2-digit'}));time.className='timeline-time';time.setAttribute('datetime',ev.at);head.append(tag,time);
  if(rec&&!rec.cancelled){const edit=el('button','');edit.type='button';edit.className='timeline-edit';edit.title='Editar registro';edit.setAttribute('aria-label','Editar historial de Charla '+(room+1)+' número '+n);edit.append(historyIcon('edit'));edit.addEventListener('click',()=>openHistoryEditor(room,n));head.append(edit);}
  const title=el('div',info.title);title.className='timeline-title';card.append(head,title);
  if(info.roles){const roles=el('div','');roles.className='timeline-roles';info.roles.forEach((person,i)=>{const role=el('div','');role.className='timeline-role';const words=el('div','');words.append(el('small',i?'Enrutador':'Presentador'),el('strong',person));role.append(historyIcon(i?'route':'present'),words);roles.append(role);});card.append(roles);}
  if(info.changes)for(const [role,from,to] of info.changes){const change=el('div','');change.className='timeline-handoff';const label=el('span',role);label.className='handoff-role';const previous=el('span',from);previous.className='handoff-from';change.append(label,previous,historyIcon('arrow'),el('strong',to));card.append(change);}
  if(info.detail){const detail=el('p',info.detail);detail.className='timeline-detail';card.append(detail);}
  if(rec&&(rec.corrected||rec.cancelled)&&!fix){const original=el('div',rec.cancelled?'Registro original · charla anulada':'Registro original · corregido posteriormente');original.className='timeline-original';card.append(original);}
  item.append(marker,card);return item;
 }));
}

function renderMeals(){
 const paused=mealPeople(state),available=active(state),allowed=canMeal(state),list=$('mealList');
 const capacity=$('mealCapacity');if(capacity)capacity.textContent=paused.length+' de 2';
 $('mealNote').textContent=paused.length===2?'Hay dos personas en pausa. Registrá cada regreso por separado.':!allowed?'Deben quedar al menos dos personas disponibles.':paused.length===1?'Podés enviar a una persona más a comer.':'Seleccioná quién se retira temporalmente.';
 if(list)list.replaceChildren(...paused.map(person=>{
  const row=el('div','');row.className='meal-row';
  const icon=el('div','');icon.className='meal-icon';icon.append(historyIcon('meal'));
  const name=el('div','');name.className='meal-name';name.append(el('strong',PEOPLE[person]),el('small','En pausa'));
  const back=el('button','Volvió');back.type='button';back.setAttribute('aria-label',PEOPLE[person]+' volvió al salón');back.addEventListener('click',()=>act({type:'back',person}));
  row.append(icon,name,back);return row;
 }));
 const legacyBack=$('back');legacyBack.hidden=Boolean(list)||paused.length!==1;
 const field=$('mealPerson'),button=$('meal');
 field.hidden=!allowed;button.hidden=!allowed;button.disabled=!allowed;
 const prev=Number(field.value);fillSelect('mealPerson',available,prev);
}

 function render(){
 $('date').textContent=new Intl.DateTimeFormat('es-AR',{timeZone:ZONE,weekday:'long',day:'numeric',month:'long'}).format(new Date());
 $('attendanceNote').textContent=state.present.length+' de 5 presentes · '+active(state).length+' disponibles para trabajar';
 
 $('attendance').replaceChildren(...PEOPLE.map((name,i)=>{const label=el('label','');const present=state.present.includes(i);label.className='person-toggle'+(present?' active':'');const input=el('input','');input.type='checkbox';input.checked=present;input.addEventListener('change',()=>act({type:'presence',person:i,on:input.checked}));label.append(input,el('span',name));return label;}));
 state.rooms.forEach((r,room)=>{const free=freeFor(state,room),next=suggestion(state,room);$('round'+room).dataset.active=String(r.pair.length===2);$('round'+room).title=r.pair.length===2?'Equipo asignado':'Sin equipo asignado';
 for(let role=0;role<2;role++){const i=r.pair[role];$('p'+room+role).textContent=i===undefined?'—':PEOPLE[i];$('av'+room+role).textContent=i===undefined?'–':PEOPLE[i][0];}
 const p=Number($('mp'+room).value),e=Number($('me'+room).value);if(free.length<2||!free.includes(p)||!free.includes(e)||p===e)closeEditor(room);const proposed=editing[room]?[p,e]:next;fillSelect('mp'+room,free,proposed[0]);fillSelect('me'+room,free.filter(i=>i!==Number($('mp'+room).value)),proposed[1]);$('nextP'+room).textContent=PEOPLE[next[0]]||'—';$('nextE'+room).textContent=PEOPLE[next[1]]||'—';const ready=canStart(state,room),later=reduced(state)&&nextRoomIndex(state)!==null&&nextRoomIndex(state)!==room;$('nextLabel'+room).textContent='Próxima charla';$('nextLabel'+room).title=later?'Equipo previsto para esta sala; podés iniciarla si hay tres disponibles':'Siguiente equipo previsto';$('new'+room).disabled=!ready;$('edit'+room).disabled=!ready&&!activeEditPairs(state,room).length;if(!ready)closeEditor(room);$('release'+room).disabled=!r.pair.length;renderEditor(room);});

 renderMeals();
 renderStats();
 if(currentEdit)updateCurrentEditor();
 renderHistory();
 renderSync();
 }

for(let room=0;room<2;room++){
 $('mp'+room).addEventListener('change',()=>{const p=Number($('mp'+room).value),e=Number($('me'+room).value);fillSelect('me'+room,freeFor(state,room).filter(i=>i!==p),e);});
 const editButton=$('edit'+room);
 let holdTimer=null,pressed=null,suppressClick=false;
 const clearHold=()=>{if(holdTimer!==null)clearTimeout(holdTimer);holdTimer=null;pressed=null;editButton.classList.remove('holding');};
 editButton.addEventListener('pointerdown',ev=>{
  if(!ev.isPrimary||ev.button!==0||editButton.disabled)return;
  clearHold();suppressClick=false;pressed={id:ev.pointerId,x:ev.clientX,y:ev.clientY};
  if(!activeEditPairs(state,room).length)return;
  editButton.classList.add('holding');
  holdTimer=setTimeout(()=>{holdTimer=null;suppressClick=true;pressed=null;editButton.classList.remove('holding');openCurrentEditor(room);},550);
 });
 editButton.addEventListener('pointermove',ev=>{if(pressed&&ev.pointerId===pressed.id&&Math.hypot(ev.clientX-pressed.x,ev.clientY-pressed.y)>12){suppressClick=true;clearHold();}});
 for(const event of ['pointerup','pointercancel','pointerleave','lostpointercapture'])editButton.addEventListener(event,clearHold);
 editButton.addEventListener('contextmenu',ev=>{ev.preventDefault();});
 editButton.addEventListener('keydown',ev=>{if(ev.shiftKey&&['Enter',' '].includes(ev.key)){ev.preventDefault();clearHold();openCurrentEditor(room);}});
 editButton.addEventListener('click',ev=>{
  if(suppressClick&&ev.detail!==0){suppressClick=false;ev.preventDefault();return;}
  if(!canStart(state,room)){status('No hay cobertura suficiente para iniciar esta charla ahora. Mantené pulsado Editar equipo para cambiar la actual.',true);return;}
  if(!editing[room]){const next=suggestion(state,room),free=freeFor(state,room);fillSelect('mp'+room,free,next[0]);fillSelect('me'+room,free.filter(i=>i!==next[0]),next[1]);}
  editing[room]=!editing[room];renderEditor(room);
 });
 $('new'+room).addEventListener('click',()=>{const pair=actionPair(room);closeEditor(room);act({type:'new',room,pair});});
 $('release'+room).addEventListener('click',()=>act({type:'release',room}));
}

$('currentP')?.addEventListener('change',()=>updateCurrentEditor(true,'p'));
$('currentE')?.addEventListener('change',()=>updateCurrentEditor(true,'e'));
$('currentCancel')?.addEventListener('click',()=>$('currentDialog').close());
$('currentDialog')?.addEventListener('close',()=>{currentEdit=null;});
$('currentForm')?.addEventListener('submit',ev=>{
 ev.preventDefault();if(!currentEdit)return;
 const {room,expected,adjustment}=currentEdit,pair=[Number($('currentP').value),Number($('currentE').value)];
 if(adjustment&&!confirm('¿Guardar el cambio y ajustar también el equipo de Charla '+(2-room)+' como se indica?'))return;
 $('currentDialog').close();currentEdit=null;act({type:'editActive',room,pair,expected:{...expected,...(adjustment?{other:adjustment}:{})}});
});
$('historyEditClose')?.addEventListener('click',()=>$('historyDialog').close());
$('historyDialog')?.addEventListener('close',()=>{historyEditor=null;});
$('historyEditP')?.addEventListener('change',validateHistoryEditor);
$('historyEditE')?.addEventListener('change',validateHistoryEditor);
$('historyEditForm')?.addEventListener('submit',ev=>{ev.preventDefault();if(!$('historyEditSave').disabled)submitHistoryEditor([Number($('historyEditP').value),Number($('historyEditE').value)]);});
$('historyEditVoid')?.addEventListener('click',()=>submitHistoryEditor(null));
$('preset').addEventListener('click',()=>{if(confirm('¿Preparar el inicio con Thomas, Renzo y Nahuel? Se liberan las charlas actuales, pero se conserva el historial.'))act({type:'preset'});});

$('meal').addEventListener('click',()=>act({type:'meal',person:Number($('mealPerson').value)}));
$('back')?.addEventListener('click',()=>{const paused=mealPeople(state);if(paused.length===1)act({type:'back',person:paused[0]});});
$('reset').addEventListener('click',()=>{if(confirm('¿Reiniciar equipos, pausas y registro de hoy para todos los dispositivos?'))act({type:'reset'});});
$('syncRetry')?.addEventListener('click',()=>{kick();void flush(dayKey()).then(()=>updateCurrent()).catch(()=>{});});
$('syncUseServer').addEventListener('click',()=>{if(confirm('¿Usar la versión del servidor? Tus cambios pendientes quedarán en una copia local de respaldo.'))resolveConflict(false);});
$('syncReapply').addEventListener('click',()=>{if(confirm('¿Reaplicar los cambios pendientes sobre la organización del servidor? Verificá que no se hayan registrado ya desde otro dispositivo.'))resolveConflict(true);});
window.addEventListener('storage',e=>{if(e.key?.startsWith(PREFIX)){updateCurrent();kick();}});
window.addEventListener('online',()=>{retryDelay=1000;kick();void flush(dayKey()).then(()=>updateCurrent()).catch(()=>{});});
window.addEventListener('offline',()=>{network='offline';renderSync();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden){updateCurrent();kick();}});
setInterval(()=>{if(dayKey()!==lastDay){updateCurrent(true);kick();}},15000);
$('statsDay')?.addEventListener('click',()=>{statsMode='day';renderStats();});
$('statsPhase')?.addEventListener('click',()=>{statsMode='phase';renderStats();});

const screens={charlas:'Rotación de charlas',equipo:'Equipo presente',reparto:'Reparto',historial:'Historial'};
let visibleScreen=null;
function showScreen(){
 const key=location.hash.slice(1),screen=Object.hasOwn(screens,key)?key:'charlas';
 if(visibleScreen===screen)return;
 visibleScreen=screen;
 for(const name of Object.keys(screens)){
  const panel=$('screen-'+name),link=document.querySelector('[data-screen="'+name+'"]');
  if(panel)panel.hidden=name!==screen;
  if(link){if(name===screen)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}
 }
 const title=$('screenTitle');if(title)title.textContent=screens[screen];
 const main=document.querySelector('main');if(main)main.scrollTop=0;
}
window.addEventListener('hashchange',showScreen);
showScreen();

render();void loop();
