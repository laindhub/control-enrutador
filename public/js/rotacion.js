'use strict';
const PEOPLE=['Renzo','Thomas','Nahuel','Keren','Nicolás'];
const ZONE='America/Argentina/Buenos_Aires';
function dayKey(now=new Date()){return new Intl.DateTimeFormat('en-CA',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(now);}
function fresh(day=dayKey()){return {version:1,day,rooms:[{pair:[0,1],n:0},{pair:[2,3],n:0}],meal:null,counts:PEOPLE.map(()=>[0,0]),last:PEOPLE.map(()=>[0,0]),seq:0,history:[]};}
function floating(s){return PEOPLE.map((_,i)=>i).find(i=>i!==s.meal&&!s.rooms.some(r=>r.pair.includes(i)))??null;}
function assertState(s){const ids=s.rooms.flatMap(r=>r.pair);if(ids.length!==4||new Set(ids).size!==4||ids.some(i=>!Number.isInteger(i)||i<0||i>=PEOPLE.length||i===s.meal))throw Error('Asignación inválida.');if(s.meal!==null&&(!Number.isInteger(s.meal)||s.meal<0||s.meal>=PEOPLE.length))throw Error('Pausa inválida.');}
function note(s,msg){s.history.unshift({at:new Date().toISOString(),msg});}
function credit(s,i,role){s.counts[i][role]++;s.last[i][role]=++s.seq;}
function nextRoom(s,room){
 const r=s.rooms[room],old=r.pair.slice(),other=s.rooms[1-room].pair,free=PEOPLE.map((_,i)=>i).filter(i=>i!==s.meal&&!other.includes(i)),floater=floating(s),candidates=[];
 if(r.n>0||s.history.length>0){
 for(const p of free)for(const e of free){
 if(p===e||(floater!==null&&p!==floater&&e!==floater))continue;
 const total=i=>s.counts[i][0]+s.counts[i][1];
 const score=[s.counts[p][0]+s.counts[e][1],total(p)+total(e),Number(p===old[0])+Number(e===old[1]),s.last[p][0]+s.last[e][1],p,e];
 candidates.push({pair:[p,e],score});}
 candidates.sort((a,b)=>{for(let i=0;i<a.score.length;i++){const d=a.score[i]-b.score[i];if(d)return d;}return 0;});
 if(!candidates.length)throw Error('No hay equipo disponible.');
 r.pair=candidates[0].pair;
 }
 r.n++;r.pair.forEach((i,role)=>credit(s,i,role));
 note(s,'Charla '+(room+1)+' · #'+r.n+': '+PEOPLE[r.pair[0]]+' presenta · '+PEOPLE[r.pair[1]]+' enruta');
 assertState(s);
}
function startMeal(s,i){
 if(s.meal!==null)throw Error('Ya hay una persona comiendo.');
 if(!Number.isInteger(i)||i<0||i>=PEOPLE.length)throw Error('Seleccioná una persona.');
 const cover=floating(s);if(cover===null)throw Error('No hay rotativo disponible.');
 let msg=PEOPLE[i]+' salió a comer.';
 if(i!==cover){const room=s.rooms.findIndex(r=>r.pair.includes(i)),r=s.rooms[room],role=r.pair.indexOf(i);r.pair[role]=cover;msg+=' '+PEOPLE[cover]+' cubre '+(role===0?'presentación':'enrutamiento')+' de Charla '+(room+1)+'.';}
 s.meal=i;note(s,msg);assertState(s);return msg;
}
function endMeal(s){if(s.meal===null)throw Error('No hay pausa activa.');const name=PEOPLE[s.meal];s.meal=null;const msg=name+' volvió al salón y queda como rotativo.';note(s,msg);assertState(s);return msg;}
const KEY='masduenos.rotation.v1';
if(typeof document!=='undefined'){
 const $=id=>document.getElementById(id);
 let storageOK=true;
 function load(){try{const raw=localStorage.getItem(KEY);if(raw){const v=JSON.parse(raw);if(v.version===1&&v.day===dayKey()&&Array.isArray(v.counts)&&v.counts.length===5&&Array.isArray(v.last)&&v.last.length===5&&Array.isArray(v.history)&&v.rooms.length===2){assertState(v);return v;}}}catch(e){storageOK=false;}return fresh();}
 let state=load();
 function save(){try{localStorage.setItem(KEY,JSON.stringify(state));storageOK=true;}catch(e){storageOK=false;}}
 function el(tag,txt){const n=document.createElement(tag);n.textContent=txt;return n;}
 function status(msg,error=false){$('status').textContent=msg;$('status').classList.toggle('error',error);}
 function render(){
 $('date').textContent=new Intl.DateTimeFormat('es-AR',{timeZone:ZONE,weekday:'long',day:'numeric',month:'long'}).format(new Date());
 state.rooms.forEach((r,room)=>{ $('round'+room).textContent=r.n?'Charla #'+r.n:'Equipo preparado';r.pair.forEach((i,role)=>{$('p'+room+role).textContent=PEOPLE[i];$('av'+room+role).textContent=PEOPLE[i][0];});});
 const f=floating(state),paused=state.meal!==null;
 $('floater').textContent=f===null?'Sin rotativo':PEOPLE[f];
 $('floatNote').textContent=paused?'Cuatro personas activas · cobertura completa.':'Disponible para alternar entre ambos equipos.';
 $('mealNote').textContent=paused?PEOPLE[state.meal]+' está comiendo.':'Seleccioná quién se retira temporalmente.';
 $('mealPerson').hidden=paused;$('meal').hidden=paused;$('back').hidden=!paused;
 const previous=$('mealPerson').value;$('mealPerson').replaceChildren(...PEOPLE.map((name,i)=>{const o=el('option',name);o.value=String(i);return o;}));if(previous!=='')$('mealPerson').value=previous;
 $('stats').replaceChildren(...PEOPLE.map((name,i)=>{const tr=el('tr','');const c=state.counts[i];[name,c[0],c[1],c[0]+c[1]].forEach(v=>tr.append(el('td',String(v))));return tr;}));
 $('history').replaceChildren(...(state.history.length?state.history.map(ev=>{const row=el('div','');row.className='event';row.append(el('span',ev.msg),el('time',new Date(ev.at).toLocaleTimeString('es-AR',{timeZone:ZONE,hour:'2-digit',minute:'2-digit'})));return row;}):[el('p','Todavía no se registraron charlas.')]));
 $('storage').textContent=storageOK?'Guardado en este navegador':'No se pudo guardar: los datos son temporales.';
 }
 function act(fn){try{if(state.day!==dayKey())state=fresh();else if(storageOK)state=load();const draft=JSON.parse(JSON.stringify(state)),msg=fn(draft);assertState(draft);state=draft;save();render();status(msg||'Equipos actualizados.');}catch(e){status(e.message,true);}}
 $('new0').addEventListener('click',()=>act(s=>{nextRoom(s,0);return 'Charla 1 preparada.';}));
 $('new1').addEventListener('click',()=>act(s=>{nextRoom(s,1);return 'Charla 2 preparada.';}));
 $('both').addEventListener('click',()=>act(s=>{nextRoom(s,0);nextRoom(s,1);return 'Ambas charlas preparadas.';}));
 $('meal').addEventListener('click',()=>act(s=>startMeal(s,Number($('mealPerson').value))));
 $('back').addEventListener('click',()=>act(endMeal));
 $('reset').addEventListener('click',()=>{if(confirm('¿Reiniciar equipos, pausas y registro de hoy?')){state=fresh();save();render();status('Día reiniciado.');}});
 window.addEventListener('storage',e=>{if(e.key===KEY){state=load();render();status('Actualizado desde otra pestaña.');}});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden){if(state.day!==dayKey()){state=fresh();save();}else if(storageOK)state=load();render();}});
 save();render();
}
