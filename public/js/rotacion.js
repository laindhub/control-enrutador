'use strict';
const PEOPLE=['Renzo','Thomas','Nahuel','Keren','Nicolás'];
const ZONE='America/Argentina/Buenos_Aires';
const START_DAY='2026-12-12';
const CYCLE=[[1,0],[2,1],[0,2]];
function dayKey(now=new Date()){const p=new Intl.DateTimeFormat('en-CA',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);return ['year','month','day'].map(k=>p.find(x=>x.type===k).value).join('-');}
function fresh(day=dayKey()){const today=day===START_DAY;return {version:2,day,present:today?[0,1,2]:[0,1,2,3,4],manual:today,opening:today,step:0,rooms:[{pair:today?[]:[0,1],n:0},{pair:today?[]:[2,3],n:0}],meal:null,counts:PEOPLE.map(()=>[0,0]),last:PEOPLE.map(()=>[0,0]),seq:0,history:[]};}
function active(s){return s.present.filter(i=>i!==s.meal);}
function reduced(s){return active(s).length<4;}
function freeFor(s,room){return reduced(s)?active(s):active(s).filter(i=>!s.rooms[1-room].pair.includes(i));}
function floaters(s){return active(s).filter(i=>!s.rooms.some(r=>r.pair.includes(i)));}
function assertState(s){const ids=s.rooms.flatMap(r=>r.pair);if(s.rooms.some(r=>r.pair.length!==0&&r.pair.length!==2)||new Set(ids).size!==ids.length||ids.some(i=>!active(s).includes(i)))throw Error('Asignación inválida.');if(s.meal!==null&&!s.present.includes(s.meal))throw Error('Pausa inválida.');}
function note(s,msg){s.history.unshift({at:new Date().toISOString(),msg});}
function credit(s,i,role){s.counts[i][role]++;s.last[i][role]=++s.seq;}
function suggestion(s,room){
 const r=s.rooms[room],free=freeFor(s,room),available=floaters(s),candidates=[];
 if(s.opening&&active(s).length===3&&[0,1,2].every(i=>active(s).includes(i))){const preferred=CYCLE[s.step%3];if(preferred.every(i=>free.includes(i)))return preferred.slice();}
 if(!s.manual&&r.n===0&&s.history.length===0&&r.pair.length===2)return r.pair.slice();
 for(const p of free)for(const e of free){if(p===e)continue;if(r.pair.length===2&&available.length&&!available.includes(p)&&!available.includes(e))continue;
 const total=i=>s.counts[i][0]+s.counts[i][1];
 candidates.push({pair:[p,e],score:[s.counts[p][0]+s.counts[e][1],total(p)+total(e),Number(p===r.pair[0])+Number(e===r.pair[1]),s.last[p][0]+s.last[e][1],p,e]});}
 candidates.sort((a,b)=>{for(let i=0;i<a.score.length;i++){const d=a.score[i]-b.score[i];if(d)return d;}return 0;});
 return candidates[0]?.pair||[];
}
function nextRoom(s,room,pair=suggestion(s,room)){const free=freeFor(s,room);if(pair.length!==2||pair[0]===pair[1]||!pair.every(i=>free.includes(i)))throw Error('Elegí dos personas disponibles y distintas.');if(reduced(s)&&s.rooms[1-room].pair.length){s.rooms[1-room].pair=[];note(s,'Charla '+(2-room)+' liberada automáticamente al preparar Charla '+(room+1)+'.');}const r=s.rooms[room];r.pair=pair.slice();r.n++;pair.forEach((i,role)=>credit(s,i,role));if(s.opening)s.step++;note(s,'Charla '+(room+1)+' · #'+r.n+': '+PEOPLE[pair[0]]+' presenta · '+PEOPLE[pair[1]]+' enruta');assertState(s);}
function release(s,room){s.rooms[room].pair=[];note(s,'Charla '+(room+1)+' liberada.');}
function coverOrRelease(s,i){const room=s.rooms.findIndex(r=>r.pair.includes(i));if(room<0)return '';const r=s.rooms[room],role=r.pair.indexOf(i),cover=floaters(s)[0];if(cover===undefined){r.pair=[];return ' Charla '+(room+1)+' liberada por falta de cobertura.';}r.pair[role]=cover;return ' '+PEOPLE[cover]+' cubre '+(role===0?'presentación':'enrutamiento')+' de Charla '+(room+1)+'.';}
function presence(s,i,on){if(on){if(!s.present.includes(i))s.present.push(i);s.present.sort((a,b)=>a-b);if(s.present.length>3)s.opening=false;note(s,PEOPLE[i]+' llegó al salón.');}else{ s.present=s.present.filter(x=>x!==i);if(s.meal===i)s.meal=null;note(s,PEOPLE[i]+' salió del salón.'+coverOrRelease(s,i));}assertState(s);}
function startMeal(s,i){if(s.meal!==null)throw Error('Ya hay una persona comiendo.');if(!active(s).includes(i))throw Error('Seleccioná una persona presente.');s.meal=i;const msg=PEOPLE[i]+' salió a comer.'+coverOrRelease(s,i);note(s,msg);assertState(s);return msg;}
function endMeal(s){if(s.meal===null)throw Error('No hay pausa activa.');const name=PEOPLE[s.meal];s.meal=null;const msg=name+' volvió al salón y queda disponible.';note(s,msg);assertState(s);return msg;}
function preset(s){s.present=[0,1,2];s.meal=null;s.rooms.forEach(r=>r.pair=[]);s.manual=true;s.opening=true;s.step=0;note(s,'Inicio manual: Thomas, Renzo y Nahuel presentes.');assertState(s);}
const KEY='masduenos.rotation.v1';
if(typeof document!=='undefined'){
 const $=id=>document.getElementById(id);let storageOK=true;
 function load(){try{const raw=localStorage.getItem(KEY);if(raw){const v=JSON.parse(raw);if(v.day===dayKey()&&Array.isArray(v.counts)&&v.counts.length===5&&Array.isArray(v.last)&&v.last.length===5&&Array.isArray(v.history)&&v.rooms.length===2){if(v.version===1){if(v.day===START_DAY&&v.rooms.every(r=>r.n===0)&&!v.history.length)return fresh();Object.assign(v,{version:2,present:[0,1,2,3,4],manual:false,opening:false,step:0});}if(v.version===2){assertState(v);return v;}}}}catch(e){storageOK=false;}return fresh();}
 let state=load();
 function save(){try{localStorage.setItem(KEY,JSON.stringify(state));storageOK=true;}catch(e){storageOK=false;}}
 function el(tag,txt){const n=document.createElement(tag);n.textContent=txt;return n;}
 function status(msg,error=false){$('status').textContent=msg;$('status').classList.toggle('error',error);}
 function fillSelect(id,ids,value){const field=$(id);field.replaceChildren(...ids.map(i=>{const o=el('option',PEOPLE[i]);o.value=String(i);return o;}));if(ids.includes(value))field.value=String(value);field.disabled=ids.length===0;}
 function render(){
 $('date').textContent=new Intl.DateTimeFormat('es-AR',{timeZone:ZONE,weekday:'long',day:'numeric',month:'long'}).format(new Date());
 $('attendanceNote').textContent=state.present.length+' de 5 presentes · '+active(state).length+' disponibles para trabajar';
 $('manual').checked=state.manual;
 $('attendance').replaceChildren(...PEOPLE.map((name,i)=>{const label=el('label','');const present=state.present.includes(i);label.className='person-toggle'+(present?' active':'');const input=el('input','');input.type='checkbox';input.checked=present;input.addEventListener('change',()=>act(s=>presence(s,i,input.checked)));label.append(input,el('span',name));return label;}));
 state.rooms.forEach((r,room)=>{const free=freeFor(state,room),next=suggestion(state,room);$('round'+room).textContent=r.pair.length?(r.n?'Charla #'+r.n:'Equipo preparado'):(reduced(state)&&state.rooms[1-room].pair.length?'Disponible para la próxima charla':'Sin equipo activo');
 for(let role=0;role<2;role++){const i=r.pair[role];$('p'+room+role).textContent=i===undefined?'—':PEOPLE[i];$('av'+room+role).textContent=i===undefined?'–':PEOPLE[i][0];}
 $('manual'+room).hidden=!state.manual;fillSelect('mp'+room,free,next[0]);fillSelect('me'+room,free.filter(i=>i!==Number($('mp'+room).value)),next[1]);$('new'+room).disabled=free.length<2;$('release'+room).disabled=!r.pair.length;});
 $('both').disabled=state.manual||active(state).length<4;$('both').hidden=state.manual;
 const f=floaters(state),paused=state.meal!==null;
 $('floater').textContent=f.length?f.map(i=>PEOPLE[i]).join(' · '):'Sin rotativo';
 $('floatNote').textContent=active(state).length<4?'Equipo reducido · al preparar una charla se libera automáticamente la otra.':paused?'Pausa activa · verificá la cobertura.':'Disponible para alternar entre ambos equipos.';
 $('mealNote').textContent=paused?PEOPLE[state.meal]+' está comiendo.':'Seleccioná quién se retira temporalmente.';
 $('mealPerson').hidden=paused;$('meal').hidden=paused;$('back').hidden=!paused;
 const prev=Number($('mealPerson').value);fillSelect('mealPerson',active(state),prev);$('meal').disabled=!active(state).length;
 $('stats').replaceChildren(...PEOPLE.map((name,i)=>{const tr=el('tr','');const c=state.counts[i];[name,c[0],c[1],c[0]+c[1]].forEach(v=>tr.append(el('td',String(v))));return tr;}));
 $('history').replaceChildren(...(state.history.length?state.history.map(ev=>{const row=el('div','');row.className='event';row.append(el('span',ev.msg),el('time',new Date(ev.at).toLocaleTimeString('es-AR',{timeZone:ZONE,hour:'2-digit',minute:'2-digit'})));return row;}):[el('p','Todavía no se registraron charlas.')]));
 $('storage').textContent=storageOK?'Guardado en este navegador':'No se pudo guardar: los datos son temporales.';
 }
 function act(fn){try{if(state.day!==dayKey())state=fresh();else if(storageOK)state=load();const draft=JSON.parse(JSON.stringify(state)),msg=fn(draft);assertState(draft);state=draft;save();render();status(msg||'Equipos actualizados.');}catch(e){render();status(e.message,true);}}
 for(let room=0;room<2;room++){
 $('mp'+room).addEventListener('change',()=>{const p=Number($('mp'+room).value),e=Number($('me'+room).value);fillSelect('me'+room,freeFor(state,room).filter(i=>i!==p),e);});
 $('new'+room).addEventListener('click',()=>{const selected=[Number($('mp'+room).value),Number($('me'+room).value)];act(s=>{nextRoom(s,room,s.manual?selected:undefined);return 'Charla '+(room+1)+' preparada.'+(reduced(s)?' La otra charla queda libre.':'');});});
 $('release'+room).addEventListener('click',()=>act(s=>release(s,room)));
 }
 $('manual').addEventListener('change',()=>act(s=>{s.manual=$('manual').checked;}));
 $('preset').addEventListener('click',()=>{if(confirm('¿Preparar el inicio con Thomas, Renzo y Nahuel? Se liberan las charlas actuales, pero se conserva el historial.'))act(preset);});
 $('both').addEventListener('click',()=>act(s=>{nextRoom(s,0);nextRoom(s,1);return 'Ambas charlas preparadas.';}));
 $('meal').addEventListener('click',()=>act(s=>startMeal(s,Number($('mealPerson').value))));
 $('back').addEventListener('click',()=>act(endMeal));
 $('reset').addEventListener('click',()=>{if(confirm('¿Reiniciar equipos, pausas y registro de hoy?')){state=fresh();save();render();status('Día reiniciado.');}});
 window.addEventListener('storage',e=>{if(e.key===KEY){state=load();render();status('Actualizado desde otra pestaña.');}});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(state.day!==dayKey()){state=fresh();save();}else if(storageOK)state=load();render();}});
 save();render();
}
