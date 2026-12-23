'use strict';
(() => {
const names=['Nahuel','Nicolas','Thomas','Keren','Renzo','Mathias'];
// Official historical schedule, immutable and independent of localStorage.
const historicalWeek='2026-11-30';
const historicalRows=Object.freeze({
 'Keren Botini':Object.freeze(['10-19','F','F','10-19','11-20','10-19','11-20']),
 'Nahuel Lind':Object.freeze(['F','11-20','11-20','11-20','10-19','10-19','F']),
 'Nicolás Espinosa':Object.freeze(['10-19','10-20','F','11-20','F','10-19','11-20']),
 'Thomas Núñez':Object.freeze(['11-20','10-19','10-19','10-19','F','11-20','F']),
 'Renzo':Object.freeze(['','','','','','',''])
});
const historicalAliases=Object.freeze({Nahuel:'Nahuel Lind',Nicolas:'Nicolás Espinosa',Thomas:'Thomas Núñez',Keren:'Keren Botini',Renzo:'Renzo'});
const isHistorical=w=>w===historicalWeek;
const roster=w=>isHistorical(w)?Object.keys(historicalRows):names;
const days=['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'];
const values=['','10-19','11-20','F'];
const labels={'':'—','10-19':'10–19','10-20':'10–20','11-20':'11–20','F':'Franco'};
const classes={'':'empty','10-19':'early','10-20':'early','11-20':'late','F':'off'};
const storageKey='md-horarios-v1';
const $=id=>document.getElementById(id);
const date=s=>new Date(s+'T12:00:00Z');
const iso=d=>d.toISOString().slice(0,10);
const add=(s,n)=>{const d=date(s);d.setUTCDate(d.getUTCDate()+n);return iso(d)};
const monday=s=>add(s,-((date(s).getUTCDay()+6)%7));
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Argentina/Buenos_Aires',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).filter(p=>['year','month','day'].includes(p.type)).reduce((a,p)=>(a[p.type]=p.value,a),{});
const t=today();const now=t.year+'-'+t.month+'-'+t.day;
const weekDays=w=>Array.from({length:7},(_,i)=>add(w,i));
const monthDays=m=>{let a=[];for(let d=m+'-01';d.slice(0,7)===m;d=add(d,1))a.push(d);return a};
const monthWeeks=m=>[...new Set(monthDays(m).map(monday))];
const fmt=(s,opt)=>new Intl.DateTimeFormat('es-AR',{...opt,timeZone:'UTC'}).format(date(s));
const monthName=m=>fmt(m+'-01',{month:'long',year:'numeric'});
let data={};let week=monday(now);let month=now.slice(0,7);const lockedWeeks=new Set();let requests=[];
try{const raw=JSON.parse(localStorage.getItem(storageKey)||'{}');if(raw&&typeof raw==='object'&&!Array.isArray(raw))for(const n of names){data[n]={};for(const [d,v] of Object.entries(raw[n]||{}))if(/^\d{4}-\d{2}-\d{2}$/.test(d)&&values.includes(v)&&v)data[n][d]=v}}catch{}
for(const n of names)data[n]??={};
try{const raw=JSON.parse(localStorage.getItem(storageKey)||'{}');if(Array.isArray(raw._lockedWeeks))for(const w of raw._lockedWeeks)if(typeof w==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(w)&&Number.isFinite(date(w).getTime())&&iso(date(w))===w&&monday(w)===w)lockedWeeks.add(w)}catch{}
try{const raw=JSON.parse(localStorage.getItem(storageKey)||'{}');if(Array.isArray(raw._requests))requests=raw._requests.filter(r=>r&&names.includes(r.person)&&typeof r.date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(r.date)&&Number.isFinite(date(r.date).getTime())&&iso(date(r.date))===r.date&&['F','10-19','11-20','W'].includes(r.shift)&&!isHistorical(monday(r.date)))}catch{}
// Optional scheduling constraints; stored with existing schedule, without migrating assignments.
const rules={weekly:false,saturday:true,coverage:true,sunday:true};
try{const raw=JSON.parse(localStorage.getItem(storageKey)||'{}');for(const k of Object.keys(rules))if(typeof raw._rules?.[k]==='boolean')rules[k]=raw._rules[k]}catch{}
const isLocked=w=>isHistorical(w)||lockedWeeks.has(w);
const get=(n,d)=>isHistorical(monday(d))?(historicalRows[historicalAliases[n]||n]?.[weekDays(historicalWeek).indexOf(d)]||''):(data[n]?.[d]||'');
const set=(n,d,v)=>{if(isHistorical(monday(d)))return;if(v)data[n][d]=v;else delete data[n][d]};
const isSaturday=d=>date(d).getUTCDay()===6;
const saturdayOff=w=>names.filter(n=>get(n,add(w,5))==='F');
const offCount=(n,w)=>weekDays(w).filter(d=>get(n,d)==='F').length;
const offDay=d=>names.filter(n=>get(n,d)==='F').length;
const sundayCount=(n,m)=>monthDays(m).filter(d=>date(d).getUTCDay()===0&&get(n,d)==='F').length;
function save(){try{localStorage.setItem(storageKey,JSON.stringify({...data,_lockedWeeks:[...lockedWeeks],_requests:requests,_rules:rules}));$('storage').textContent='Guardado en este navegador'}catch{$('storage').textContent='No se pudo guardar en este navegador'}}
function status(s,w=false){$('status').textContent=s;$('status').classList.toggle('warn',w)}
function el(tag,txt,cl){const x=document.createElement(tag);if(txt!==undefined)x.textContent=txt;if(cl)x.className=cl;return x}
const compactLabels={'':'—','10-19':'10–19','10-20':'10–20','11-20':'11–20','F':'F'};
let editorTrigger=null;
function weekWarnings(w){
 if(isHistorical(w))return [];
 const ds=weekDays(w),messages=[],missing=names.filter(n=>offCount(n,w)<2),extra=names.filter(n=>offCount(n,w)>2);
 if(missing.length)messages.push('Francos pendientes: '+missing.map(n=>n+' ('+offCount(n,w)+'/2)').join(', ')+'.');
 if(extra.length)messages.push('Más de 2 francos: '+extra.map(n=>n+' ('+offCount(n,w)+'/2)').join(', ')+'.');
 const sat=saturdayOff(w);if(sat.length)messages.push('Francos el sábado: '+sat.join(', ')+'.');
 const low=ds.filter(d=>offDay(d)>Math.max(0,names.length-3));if(low.length)messages.push('Cobertura inferior a 3 por francos: '+low.map(d=>fmt(d,{weekday:'short',day:'numeric'})).join(', ')+'.');
 const empty=names.reduce((a,n)=>a+ds.filter(d=>!get(n,d)).length,0);if(empty)messages.push('Turnos sin asignar: '+empty+'.');
 return messages;
}
function confirmWeek(action){
 const warnings=weekWarnings(week);if(!warnings.length)return true;
 return confirm('La semana tiene los siguientes avisos:\n\n'+warnings.join('\n')+'\n\n¿'+action+' de todas formas?');
}
function initRules(){
 const panel=el('details',undefined,'panel');panel.style.padding='14px 20px';
 const title=el('summary','Reglas de planificación');title.style.cssText='cursor:pointer;font-weight:750;padding:4px 0';panel.append(title);
 const help=el('p','Activá solo las restricciones que necesites. Las reglas desactivadas no bloquean la planificación. Siempre se muestran los avisos de la semana.','sub');help.style.margin='10px 0';panel.append(help);
 const options=[['weekly','Exigir 2 francos por persona','Si se desactiva, se permiten excepciones; la sugerencia sigue intentando dar 2.'],['saturday','Asistencia obligatoria el sábado','Si se desactiva, se pueden asignar francos los sábados.'],['coverage','Mínimo 3 personas por día','Si se desactiva, la sugerencia puede admitir más de 2 francos diarios si hace falta.'],['sunday','Priorizar 1 domingo libre al mes','Si se desactiva, la sugerencia no prioriza los domingos.']];
 for(const [key,name,description] of options){
  const label=el('label');label.style.cssText='display:flex;align-items:flex-start;gap:12px;padding:12px 0;border-top:1px solid var(--line);cursor:pointer';
  const input=el('input');input.type='checkbox';input.checked=rules[key];input.style.cssText='width:20px;height:20px;flex-shrink:0;accent-color:#df233a;margin:2px 0 0';
  const copy=el('span');copy.append(el('strong',name));const detail=el('small',description);detail.style.cssText='display:block;color:var(--muted);margin-top:4px;line-height:1.4';copy.append(detail);
  input.addEventListener('change',()=>{rules[key]=input.checked;save();render();status('Reglas actualizadas. Se conservaron los horarios existentes.');});label.append(input,copy);panel.append(label);
 }
 document.querySelector('.hero').after(panel);
 const note=document.querySelector('.note');if(note)note.textContent='Las reglas son configurables. Los avisos no impiden exportar o bloquear una semana si confirmás. La sugerencia conserva las semanas bloqueadas y reorganiza las semanas editables completas, incluso si abarcan el mes siguiente.';
 const caption=document.querySelector('.ai-caption');if(caption)caption.textContent='Las solicitudes se mantienen al regenerar el mes. Se respetan los bloqueos y las reglas activas. Quitá una solicitud con × si ya no hace falta.';
}
initRules();
function changeShift(n,d,v){
 if(isLocked(monday(d))){status('Desbloqueá la semana antes de editarla.',true);return false}
 if(rules.saturday&&v==='F'&&isSaturday(d)){status('Los sábados todos deben trabajar. Elegí un turno de 10–19 o 11–20.',true);return false}
 if(rules.weekly&&v==='F'&&get(n,d)!=='F'&&offCount(n,monday(d))>=2){status(n+' ya tiene sus 2 francos semanales.',true);return false}
 if(rules.coverage&&v==='F'&&get(n,d)!=='F'&&offDay(d)>=Math.max(0,names.length-3)){status('Se alcanzó el límite diario para mantener al menos 3 personas trabajando. Desactivá la regla de cobertura para permitir otro franco.',true);return false}
 set(n,d,v);requests=requests.filter(r=>r.person!==n||r.date!==d||r.shift===v||(r.shift==='W'&&['10-19','11-20'].includes(v)));save();render();status(offDay(d)>Math.max(0,names.length-3)?'Atención: cobertura inferior a 3 personas el '+fmt(d,{weekday:'long',day:'numeric'})+'.':'Horario actualizado.',offDay(d)>Math.max(0,names.length-3));return true;
}
function openEditor(n,d,trigger){
 if(isLocked(monday(d)))return;
 const dialog=$('dayEditor');editorTrigger=trigger;
 $('editorTitle').textContent=n;$('editorDate').textContent=fmt(d,{weekday:'long',day:'numeric',month:'long'});
 $('editorOptions').replaceChildren(...values.slice(1).concat('').map(v=>{
 const b=el('button',v?labels[v]:'Sin asignar',classes[v]);b.type='button';b.setAttribute('aria-pressed',String(get(n,d)===v));
 if(rules.saturday&&v==='F'&&isSaturday(d)){b.disabled=true;b.textContent='Franco · no disponible los sábados'}
 else if(rules.weekly&&v==='F'&&get(n,d)!=='F'&&offCount(n,monday(d))>=2){b.disabled=true;b.textContent='Franco · 2 de 2 asignados'}
 else if(rules.coverage&&v==='F'&&get(n,d)!=='F'&&offDay(d)>=Math.max(0,names.length-3)){b.disabled=true;b.textContent='Franco · mínimo 3 trabajando'}
 b.addEventListener('click',()=>{if(changeShift(n,d,v)){dialog.close();const replacement=$('mobileSchedule').querySelector('[data-cell="'+n+'-'+d+'"]');if(replacement)replacement.focus()}});return b
 }));
 dialog.showModal();
}
$('editorClose').addEventListener('click',()=>{$('dayEditor').close();if(editorTrigger?.isConnected)editorTrigger.focus()});
$('dayEditor').addEventListener('click',e=>{if(e.target===$('dayEditor')&&e.clientY<$('dayEditor').getBoundingClientRect().top)$('dayEditor').close()});
function renderMobile(ds){
 const root=$('mobileSchedule');root.replaceChildren();
 for(const n of roster(week)){const card=el('div',undefined,'mobile-person'),head=el('div',undefined,'mobile-person-head'),count=offCount(n,week);
 head.append(el('strong',n),el('span',isHistorical(week)?(n==='Renzo'?'Ingreso 7 dic':count+' francos'):count+(rules.weekly?' / 2':'')+' francos','mobile-count'+(count===2||isHistorical(week)?' done':'')));card.append(head);
 const grid=el('div',undefined,'mobile-days');
 ds.forEach((d,i)=>{const cell=el('div',undefined,'mobile-day'+(i===6?' sunday':'')),day=el('span',days[i],'mobile-day-label');day.append(el('strong',fmt(d,{day:'numeric'})));const v=get(n,d),b=el('button',compactLabels[v],'mobile-shift '+classes[v]);b.type='button';b.disabled=isLocked(week);b.dataset.cell=n+'-'+d;b.setAttribute('aria-label',n+' · '+fmt(d,{weekday:'long',day:'numeric',month:'long'})+' · '+(v?labels[v]:'Sin asignar'));b.addEventListener('click',()=>openEditor(n,d,b));cell.append(day,b);grid.append(cell)});
 card.append(grid);root.append(card)}
 const coverage=el('div',undefined,'mobile-coverage'),grid=el('div',undefined,'mobile-days');coverage.append(el('strong','Cobertura diaria · personas asignadas'));
 ds.forEach((d,i)=>{const assigned=roster(week).filter(n=>get(n,d)&&get(n,d)!=='F').length;const cell=el('div',undefined,'mobile-day'+(roster(week).every(n=>get(n,d))&&assigned<3?' low':''));cell.append(el('div',days[i]),el('div',assigned+'/'+(isHistorical(week)?roster(week).length-1:names.length)));grid.append(cell)});coverage.append(grid);root.append(coverage);
 const warnings=weekWarnings(week),rule=$('ruleStatus');
 rule.className='rule-status '+(warnings.length?'invalid':'valid');
 if(isHistorical(week)){rule.className='rule-status';rule.textContent='Grilla histórica oficial · excepción a las reglas actuales. Renzo ingresa el 7 de diciembre.';return}
 rule.textContent=warnings.length?warnings.join(' '):'Semana completa · 2 francos para cada integrante.';
}
function render(){
 $('month').value=month;
 renderRequestSummary();
 const locked=isLocked(week),totalLocked=monthWeeks(month).filter(isLocked).length;
 const lock=$('lockWeek');if(lock){lock.textContent=isHistorical(week)?'Bloqueo permanente':locked?'Desbloquear semana':'Bloquear semana';lock.disabled=isHistorical(week);lock.setAttribute('aria-pressed',String(locked));lock.classList.toggle('locked',locked)}
 const info=$('lockStatus');if(info){info.textContent=isHistorical(week)?'Grilla histórica oficial · no se puede editar, desbloquear ni borrar.':locked?'Semana bloqueada · protegida de cambios y borrados.':'Semana editable · podés bloquearla para conservarla.';info.classList.toggle('locked',locked)}
 const count=$('lockedCount');if(count)count.textContent=totalLocked+' de '+monthWeeks(month).length+' semanas bloqueadas en el mes';
 const chips=$('lockedWeeks');if(chips){chips.replaceChildren(...monthWeeks(month).map(w=>{const b=el('button',fmt(w,{day:'numeric',month:'short'})+' – '+fmt(add(w,6),{day:'numeric',month:'short'}),'week-chip'+(isLocked(w)?' locked':'')+(w===week?' active':''));b.type='button';b.setAttribute('aria-label',b.textContent+(isLocked(w)?', bloqueada':', editable'));b.setAttribute('aria-current',w===week?'date':'false');b.addEventListener('click',()=>{week=w;render();status('')});return b}))}

 $('weekTitle').textContent='Semana del '+fmt(week,{day:'numeric',month:'short'});
 $('weekRange').textContent=fmt(week,{day:'numeric',month:'long',year:'numeric'})+' – '+fmt(add(week,6),{day:'numeric',month:'long',year:'numeric'});
 $('monthLabel').textContent=monthName(month)+(rules.sunday?' · objetivo: 1 domingo libre por persona':' · registro de domingos libres');
 const table=$('schedule');table.classList.toggle('historical',isHistorical(week));table.replaceChildren();const head=table.createTHead();const h=head.insertRow();h.append(el('th','Equipo'));
 const ds=weekDays(week);
 ds.forEach((d,i)=>{const th=el('th',days[i],i===6?'sunday':'');th.append(el('strong',fmt(d,{day:'numeric'})));th.append(el('span',fmt(d,{month:'short'})));h.append(th)});
 h.append(el('th','Francos'));
 const body=table.createTBody();
 for(const n of roster(week)){const r=body.insertRow();r.append(el('td',n,'name'));
 for(const d of ds){const td=el('td');const sel=el('select',undefined,'shift '+classes[get(n,d)]);sel.setAttribute('aria-label',n+' · '+fmt(d,{weekday:'long',day:'numeric',month:'long'}));
 for(const v of (isHistorical(week)?['','10-19','10-20','11-20','F']:values)){const o=el('option',v?labels[v]:'—');o.value=v;if(!isHistorical(week)&&v==='F'&&get(n,d)!=='F'&&((rules.saturday&&isSaturday(d))||(rules.weekly&&offCount(n,week)>=2)||(rules.coverage&&offDay(d)>=Math.max(0,names.length-3))))o.disabled=true;sel.append(o)}sel.value=get(n,d);sel.disabled=isLocked(week);
 sel.addEventListener('change',()=>{if(!changeShift(n,d,sel.value))sel.value=get(n,d)});
 td.append(sel);r.append(td)}
 r.append(el('td',isHistorical(week)?(n==='Renzo'?'—':String(offCount(n,week))):offCount(n,week)+(rules.weekly?' / 2':''),'count '+(isHistorical(week)||offCount(n,week)===2?'done':'pending')))}
 const r=body.insertRow();r.className='daily';r.append(el('td','Cobertura'));
 for(const d of ds){const assigned=roster(week).filter(n=>get(n,d)&&get(n,d)!=='F').length;const complete=roster(week).every(n=>get(n,d));const td=el('td',assigned+' / '+(isHistorical(week)?roster(week).length-1:names.length),complete&&assigned<3?'low':'');td.title=assigned+' personas con turno asignado';r.append(td)}r.append(el('td',''));
 renderMobile(ds);
 $('summary').replaceChildren(...names.map(n=>{const x=el('div',undefined,'person');x.append(el('b',n));const count=sundayCount(n,month);x.append(el('span',count?count+' domingo'+(count===1?'':'s')+' libre'+(count===1?'':'s'):'Sin domingo libre',count?'yes':'no'));return x}));
}
function navigate(w){week=w;month=add(w,3).slice(0,7);render();status('')}
$('prev').addEventListener('click',()=>navigate(add(week,-7)));$('next').addEventListener('click',()=>navigate(add(week,7)));$('today').addEventListener('click',()=>{week=monday(now);month=now.slice(0,7);render();status('')});
$('month').addEventListener('change',e=>{if(!/^\d{4}-\d{2}$/.test(e.target.value))return;month=e.target.value;week=monday(month+'-01');render();status('')});
$('lockWeek')?.addEventListener('click',()=>{
 if(isHistorical(week)){status('Esta grilla histórica está bloqueada permanentemente.');return}
 if(isLocked(week)){if(!confirm('¿Desbloquear esta semana? Podrá editarse, regenerarse o borrarse.'))return;lockedWeeks.delete(week);save();render();status('Semana desbloqueada.');return}
 if(!confirmWeek('Bloquear la semana'))return;
 lockedWeeks.add(week);save();render();status('Semana bloqueada. Se conservará al sugerir o borrar el mes.');
});
function clearPeriod(scope){
 const isMonth=scope==='month';
 if(!isMonth&&isLocked(week)){$('clearDialog')?.close();status('La semana está bloqueada. Desbloqueala antes de borrarla.',true);return}
 const protectedCount=isMonth?monthWeeks(month).filter(isLocked).length:0;
 const dates=(isMonth?monthDays(month):weekDays(week)).filter(d=>!isLocked(monday(d)));
 const label=isMonth?monthName(month):fmt(week,{day:'numeric',month:'short'})+' al '+fmt(add(week,6),{day:'numeric',month:'short',year:'numeric'});
 const count=names.reduce((total,n)=>total+dates.filter(d=>get(n,d)).length,0);
 if(!count){$('clearDialog')?.close();status('No hay horarios editables para borrar en '+label+'.'+(protectedCount?' Se conservaron las semanas bloqueadas.':''));return}
 if(!confirm('¿Borrar '+count+' asignaciones de '+(isMonth?'las semanas editables de ':'la semana del ')+label+'? '+(protectedCount?'Se conservarán '+protectedCount+' semanas bloqueadas. ':'')+'Esta acción no se puede deshacer.'))return;
 for(const n of names)for(const d of dates)set(n,d,'');
 requests=requests.filter(r=>!dates.includes(r.date));
 $('clearDialog')?.close();save();render();status((isMonth?'Mes actualizado.':'Semana sin horarios.')+' '+(protectedCount?'Semanas bloqueadas conservadas: '+protectedCount+'. ':'')+'Se conservaron las demás fechas.');
}
$('clear').addEventListener('click',()=>{
 const dialog=$('clearDialog');
 if(!dialog){clearPeriod('week');return}
 $('clearWeekLabel').textContent=fmt(week,{day:'numeric',month:'short'})+' – '+fmt(add(week,6),{day:'numeric',month:'short',year:'numeric'});
 $('clearMonthLabel').textContent=monthName(month)+' · se conservan las semanas bloqueadas';
 $('clearWeekLabel').textContent+=(isLocked(week)?' · bloqueada':'');if($('clearWeek'))$('clearWeek').disabled=isLocked(week);
 dialog.showModal();
});
$('clearWeek')?.addEventListener('click',()=>clearPeriod('week'));
$('clearMonth')?.addEventListener('click',()=>clearPeriod('month'));
$('clearClose')?.addEventListener('click',()=>$('clearDialog').close());
$('clearCancel')?.addEventListener('click',()=>$('clearDialog').close());
function suggest(extra=[]){
 const allWeeks=monthWeeks(month),weeks=allWeeks.filter(w=>!isLocked(w)),protectedCount=allWeeks.length-weeks.length,sundays=monthDays(month).filter(d=>date(d).getUTCDay()===0&&!isLocked(monday(d)));
 if(!weeks.length){status('Todas las semanas del mes están bloqueadas. No se modificó nada.');return}
 // Locked weeks are preserved even if they contain accepted exceptions.
 // Weekly constraints span calendar months. Replan complete unlocked weeks,
 // including their spillover dates, never any part of a protected week.
 const editableDates=weeks.flatMap(weekDays);
 const snapshot=JSON.stringify(data),previous=JSON.parse(snapshot);
 const combined=new Map(requests.map(r=>[r.person+'|'+r.date,r]));
 const matches=(r)=>r.shift==='W'?['10-19','11-20','10-20'].includes(get(r.person,r.date)):get(r.person,r.date)===r.shift;
 for(const r of extra){
  if(!names.includes(r.person)||!allWeeks.includes(monday(r.date))||!['F','10-19','11-20','W'].includes(r.shift)){status('Solicitud fuera del período o turno inválido.',true);return false}
  if(isLocked(monday(r.date))){if(!matches(r)){status(r.person+' · '+fmt(r.date,{day:'numeric',month:'short'})+': la semana está bloqueada. No se cambió ningún horario.',true);return false}continue}
  if(rules.saturday&&r.shift==='F'&&isSaturday(r.date)){status(r.person+' no puede tener franco el sábado. No se cambió ningún horario.',true);return false}
  combined.set(r.person+'|'+r.date,r)
 }
 const active=[...combined.values()].filter(r=>editableDates.includes(r.date));
 for(const n of names)for(const d of editableDates)set(n,d,'');
 for(const r of active)set(r.person,r.date,r.shift);
 function abort(message){data=JSON.parse(snapshot);status(message+' No se cambió ningún horario.',true);return false}
 for(const w of weeks){
  if(rules.saturday&&saturdayOff(w).length)return abort('No se permiten francos los sábados.');
  const tooMany=names.find(n=>offCount(n,w)>2);if(rules.weekly&&tooMany)return abort(tooMany+' tendría más de 2 francos en la semana del '+fmt(w,{day:'numeric',month:'short'})+'.');
  const overloaded=weekDays(w).find(d=>offDay(d)>Math.max(0,names.length-3));if(rules.coverage&&overloaded)return abort('Hay más de '+Math.max(0,names.length-3)+' francos solicitados para el '+fmt(overloaded,{weekday:'long',day:'numeric',month:'short'})+'.');
 }

 const missing=rules.sunday?names.filter(n=>!sundayCount(n,month)):[];
 const maxScore=weeks.length*names.length*2*(names.length+1)+(rules.sunday?names.length:0);
 let best=null,bestScore=-1;
 function fillWeek(w){
  const ds=weekDays(w),needs=names.map(n=>Math.max(0,2-offCount(n,w)));
  if(rules.saturday&&saturdayOff(w).length)return false;
  // Bipartite max flow: source -> people -> available dates -> sink.
  const dayStart=names.length,S=dayStart+7,T=S+1,N=T+1,g=Array.from({length:N},()=>[]);
  function edge(u,v,c){const f={to:v,cap:c,rev:g[v].length},r={to:u,cap:0,rev:g[u].length};g[u].push(f);g[v].push(r);return f}
  const refs=[],personEdges=[];
  names.forEach((n,i)=>{personEdges.push(edge(S,i,Math.min(1,needs[i])));const order=ds.map((d,j)=>({d,j})).sort((a,b)=>offDay(a.d)-offDay(b.d)||Number(previous[n]?.[b.d]==='F')-Number(previous[n]?.[a.d]==='F')||((a.j+i)%7)-((b.j+i)%7));
   for(const {d,j} of order)if((!rules.saturday||!isSaturday(d))&&!get(n,d)){refs.push({n,d,e:edge(i,dayStart+j,1)})}
  });
  ds.forEach((d,j)=>edge(dayStart+j,T,rules.saturday&&isSaturday(d)?0:Math.max(0,names.length-3-offDay(d))));
  let flow=0;
  function augment(){while(true){const prev=Array(N).fill(null),q=[S];prev[S]=[-1,-1];for(let i=0;i<q.length&&!prev[T];i++){const u=q[i];g[u].forEach((e,k)=>{if(e.cap>0&&!prev[e.to]){prev[e.to]=[u,k];q.push(e.to)}})}if(!prev[T])break;for(let v=T;v!==S;){const [u,k]=prev[v],e=g[u][k];e.cap--;g[v][e.rev].cap++;v=u}flow++}}
  // First allocate at least one remaining day per person where possible, then fill the target.
  augment();personEdges.forEach((e,i)=>e.cap+=Math.max(0,needs[i]-1));augment();
  if(!rules.coverage&&flow<needs.reduce((a,b)=>a+b,0)){ds.forEach((d,j)=>{if(!rules.saturday||!isSaturday(d))edge(dayStart+j,T,Math.max(0,names.length-Math.max(2,offDay(d))))});augment()}
  if(rules.weekly&&flow!==needs.reduce((a,b)=>a+b,0))return false;
  for(const {n,d,e} of refs)if(e.cap===0)set(n,d,'F');
  return true;
 }
 function evaluate(){
  const before=JSON.stringify(data);
  if(weeks.every(fillWeek)){
   const score=weeks.reduce((sum,w)=>sum+names.reduce((a,n)=>a+Math.min(2,offCount(n,w)),0),0)*(names.length+1)+(rules.sunday?names.filter(n=>sundayCount(n,month)>0).length:0);
   if(score>bestScore){bestScore=score;best=JSON.stringify(data)}
  }
  data=JSON.parse(before);
 }
 function dfs(i){
  if(bestScore===maxScore)return;
  if(i===missing.length){evaluate();return}
  const n=missing[i];
  for(const d of sundays.slice().sort((a,b)=>offDay(a)-offDay(b))){if(!get(n,d)&&(!rules.coverage||offDay(d)<Math.max(0,names.length-3))&&offCount(n,monday(d))<2){set(n,d,'F');dfs(i+1);set(n,d,'');if(bestScore===maxScore)return}}
  dfs(i+1)
 }
 dfs(0);
 if(!best)return abort('Las solicitudes son incompatibles con las reglas activas. Modificá un pedido o desactivá la regla que impide generar.');
 data=JSON.parse(best);
 for(const w of weeks){const ds=weekDays(w);
  for(const d of ds){let early=names.filter(n=>get(n,d)==='10-19').length,late=names.filter(n=>get(n,d)==='11-20').length;
   const order=names.filter(n=>!get(n,d)||get(n,d)==='W').sort((a,b)=>{const balance=n=>monthDays(month).reduce((sum,x)=>sum+(get(n,x)==='10-19'?1:get(n,x)==='11-20'?-1:0),0);return balance(a)-balance(b)});
   for(const n of order){const old=previous[n]?.[d];const v=early===late&&['10-19','11-20'].includes(old)?old:early<=late?'10-19':'11-20';set(n,d,v);if(v==='10-19')early++;else late++}
  }
 }
 requests=[...combined.values()];save();render();const pending=names.filter(n=>!sundayCount(n,month)),prefix=protectedCount?protectedCount+' semanas bloqueadas conservadas. ':'';const exceptions=weeks.filter(w=>weekWarnings(w).length);const messages=[prefix+'Propuesta generada.'];if(exceptions.length)messages.push(exceptions.length+' semanas editables con avisos; revisá sus francos y cobertura.');else messages.push('Sin alertas en las semanas editables.');if(rules.sunday&&pending.length)messages.push('Sin domingo libre para '+pending.join(', ')+'.');status(messages.join(' '),exceptions.length>0||(rules.sunday&&pending.length>0));return true
}
$('suggest').addEventListener('click',()=>suggest());
const requestLabel=r=>r.person+' · '+fmt(r.date,{weekday:'short',day:'numeric',month:'short'})+' · '+(r.shift==='W'?'Trabaja':labels[r.shift]);
function renderRequestSummary(){
 const root=$('requestList');if(!root)return;
 const dates=monthWeeks(month).flatMap(weekDays),active=requests.filter(r=>dates.includes(r.date)&&!isLocked(monday(r.date)));
 root.replaceChildren(...active.map(r=>{
  const row=el('div',undefined,'request-chip');row.append(el('span',requestLabel(r)));const b=el('button','×','request-remove');b.type='button';b.setAttribute('aria-label','Quitar solicitud '+requestLabel(r));b.addEventListener('click',()=>{requests=requests.filter(x=>x.person!==r.person||x.date!==r.date);save();renderRequestSummary();chatMessage('Solicitud quitada. El horario actual se conserva; podés volver a sugerir el mes.','bot')});row.append(b);return row
 }));
 const title=$('requestCount');if(title)title.textContent=active.length?'Solicitudes activas · '+active.length:'Sin solicitudes activas para semanas editables';
 const context=$('chatContext');if(context)context.textContent='Semana '+fmt(week,{day:'numeric',month:'short'})+' – '+fmt(add(week,6),{day:'numeric',month:'short'})+' · '+monthName(month);
}
function chatMessage(message,who){
 const log=$('chatLog');if(!log)return;
 const bubble=el('div',message,'chat-message '+who);log.append(bubble);while(log.children.length>24)log.firstElementChild.remove();log.scrollTop=log.scrollHeight;return bubble
}
let chatBusy=false;
$('chatForm')?.addEventListener('submit',async e=>{
 e.preventDefault();if(chatBusy)return;
 const input=$('chatInput'),button=$('chatSend'),message=input.value.trim();if(!message)return;
 const selectedWeek=week,selectedMonth=month;chatBusy=true;button.disabled=true;input.disabled=true;chatMessage(message,'user');input.value='';const pending=chatMessage('Interpretando solicitud…','bot');
 try{
  const response=await fetch('/horarios/solicitudes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message,week:selectedWeek,month:selectedMonth}),signal:AbortSignal.timeout(35000)});
  const result=await response.json();if(!response.ok)throw Error(result.error||'No se pudo procesar el pedido.');
  if(result.question){pending.textContent=result.question;return}
  if(week!==selectedWeek||month!==selectedMonth){pending.textContent='Cambiaste de semana o mes durante el pedido. Volvé a enviarlo en el período correcto.';input.value=message;return}
  if(!Array.isArray(result.requests)||!result.requests.length)throw Error('No se encontraron solicitudes válidas.');
  const applied=suggest(result.requests);
  pending.textContent=applied?'Aplicado: '+result.requests.map(requestLabel).join('; ')+'. '+$('status').textContent:$('status').textContent;
 }catch(error){pending.textContent=error.message||'No se pudo conectar con el asistente.';input.value=message}
 finally{chatBusy=false;button.disabled=false;input.disabled=false}
});
function exportPng(){
 if(!confirmWeek('Exportar la semana'))return;
 const historical=isHistorical(week),people=roster(week),extra=(people.length-5)*78;const c=document.createElement('canvas');c.width=1600;c.height=820+extra;const ctx=c.getContext('2d');
 ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
 const text=(s,x,y,size=22,color='#24242a',weight=500,align='left')=>{ctx.font=weight+' '+size+'px system-ui, sans-serif';ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillText(s,x,y)};
 const logo=$('logo');if(logo.complete&&logo.naturalWidth){const h=55,w=Math.min(210,h*logo.naturalWidth/logo.naturalHeight);ctx.drawImage(logo,55,38,w,w*logo.naturalHeight/logo.naturalWidth)}else text('Más Dueños',55,65,30,'#df233a',800);
 text('SUCURSAL LINIERS · USO INTERNO',1545,65,18,'#df233a',750,'right');text('Cronograma de horarios',55,135,46,'#24242a',800);text($('weekRange').textContent,55,185,24,'#686a75');
 const ds=weekDays(week),x0=historical?325:235,cw=historical?150:165,y0=274,rh=78;ctx.fillStyle='#df233a';ctx.fillRect(55,213,1490,4);
 text('Equipo',55,249,21,'#686a75',700);ds.forEach((d,i)=>text(days[i]+' '+d.slice(8)+'/'+d.slice(5,7),x0+i*cw+cw/2,249,23,i===6?'#df233a':'#24242a',700,'center'));text('Francos',1470,249,20,'#686a75',700,'center');
 people.forEach((n,j)=>{const y=y0+j*rh;text(n,55,y+33,historical?21:25,'#24242a',750);ds.forEach((d,i)=>{const v=get(n,d);ctx.fillStyle=({'':'#f5f5f6','F':'#fce8eb','10-19':'#f0f3f8','10-20':'#f0f3f8','11-20':'#e8f3ef'})[v];ctx.fillRect(x0+i*cw+5,y,cw-10,65);text(labels[v],x0+i*cw+cw/2,y+33,25,({'':'#777982','F':'#b81c31','10-19':'#344761','10-20':'#344761','11-20':'#245b46'})[v],750,'center')});text(historical?(n==='Renzo'?'—':String(offCount(n,week))):offCount(n,week)+' / 2',1470,y+33,22,'#686a75',700,'center')});
 text('Cobertura',55,685+extra,21,'#686a75',650);ds.forEach((d,i)=>text(people.filter(n=>get(n,d)&&get(n,d)!=='F').length+' / '+(historical?people.length-1:people.length),x0+i*cw+cw/2,685+extra,20,'#686a75',650,'center'));
 ctx.fillStyle='#e8e8ec';ctx.fillRect(55,724+extra,1490,2);text(historical?'Grilla histórica oficial · Renzo ingresa el 7 dic':'Más Dueños · Planificación interna',55,766+extra,20,'#686a75');text('Semana '+week,1545,766+extra,20,'#686a75',500,'right');
 const a=document.createElement('a');a.download='Mas-Duenos-horarios-'+week+'.png';a.href=c.toDataURL('image/png');document.body.append(a);a.click();a.remove();status('PNG de la semana generado.')
}
$('export').addEventListener('click',exportPng);render();
})();