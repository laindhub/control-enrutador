'use strict';
(() => {
const names=['Nahuel','Nicolas','Thomas','Keren','Renzo'];
const days=['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'];
const values=['','10-19','11-20','F'];
const labels={'':'—','10-19':'10–19','11-20':'11–20','F':'Franco'};
const classes={'':'empty','10-19':'early','11-20':'late','F':'off'};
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
let data={};let week=monday(now);let month=now.slice(0,7);
try{const raw=JSON.parse(localStorage.getItem(storageKey)||'{}');if(raw&&typeof raw==='object'&&!Array.isArray(raw))for(const n of names){data[n]={};for(const [d,v] of Object.entries(raw[n]||{}))if(/^\d{4}-\d{2}-\d{2}$/.test(d)&&values.includes(v)&&v)data[n][d]=v}}catch{}
for(const n of names)data[n]??={};
const get=(n,d)=>data[n][d]||'';
const set=(n,d,v)=>{if(v)data[n][d]=v;else delete data[n][d]};
const offCount=(n,w)=>weekDays(w).filter(d=>get(n,d)==='F').length;
const offDay=d=>names.filter(n=>get(n,d)==='F').length;
const sundayCount=(n,m)=>monthDays(m).filter(d=>date(d).getUTCDay()===0&&get(n,d)==='F').length;
function save(){try{localStorage.setItem(storageKey,JSON.stringify(data));$('storage').textContent='Guardado en este navegador'}catch{$('storage').textContent='No se pudo guardar en este navegador'}}
function status(s,w=false){$('status').textContent=s;$('status').classList.toggle('warn',w)}
function el(tag,txt,cl){const x=document.createElement(tag);if(txt!==undefined)x.textContent=txt;if(cl)x.className=cl;return x}
function render(){
 $('month').value=month;
 $('weekTitle').textContent='Semana del '+fmt(week,{day:'numeric',month:'short'});
 $('weekRange').textContent=fmt(week,{day:'numeric',month:'long',year:'numeric'})+' – '+fmt(add(week,6),{day:'numeric',month:'long',year:'numeric'});
 $('monthLabel').textContent=monthName(month)+' · objetivo: 1 domingo libre por persona';
 const table=$('schedule');table.replaceChildren();const head=table.createTHead();const h=head.insertRow();h.append(el('th','Equipo'));
 const ds=weekDays(week);
 ds.forEach((d,i)=>{const th=el('th',days[i],i===6?'sunday':'');th.append(el('strong',fmt(d,{day:'numeric'})));th.append(el('span',fmt(d,{month:'short'})));h.append(th)});
 h.append(el('th','Francos'));
 const body=table.createTBody();
 for(const n of names){const r=body.insertRow();r.append(el('td',n,'name'));
 for(const d of ds){const td=el('td');const sel=el('select',undefined,'shift '+classes[get(n,d)]);sel.setAttribute('aria-label',n+' · '+fmt(d,{weekday:'long',day:'numeric',month:'long'}));
 for(const v of values){const o=el('option',v?labels[v]:'Sin asignar');o.value=v;sel.append(o)}sel.value=get(n,d);
 sel.addEventListener('change',()=>{const v=sel.value;if(v==='F'&&get(n,d)!=='F'&&offCount(n,week)>=2){sel.value=get(n,d);status(n+' ya tiene 2 francos esta semana.',true);return}set(n,d,v);save();render();status(offDay(d)>2?'Atención: hay más de 2 francos el '+fmt(d,{weekday:'long',day:'numeric'})+'.':'Horario actualizado.',offDay(d)>2)});
 td.append(sel);r.append(td)}
 r.append(el('td',offCount(n,week)+' / 2','count'))}
 const r=body.insertRow();r.className='daily';r.append(el('td','Cobertura'));
 for(const d of ds){const assigned=names.filter(n=>get(n,d)&&get(n,d)!=='F').length;const complete=names.every(n=>get(n,d));const td=el('td',assigned+' / 5',complete&&assigned<3?'low':'');td.title=assigned+' personas con turno asignado';r.append(td)}r.append(el('td',''));
 $('summary').replaceChildren(...names.map(n=>{const x=el('div',undefined,'person');x.append(el('b',n));const count=sundayCount(n,month);x.append(el('span',count?count+' domingo'+(count===1?'':'s')+' libre'+(count===1?'':'s'):'Sin domingo libre',count?'yes':'no'));return x}));
}
function navigate(w){week=w;month=add(w,3).slice(0,7);render();status('')}
$('prev').addEventListener('click',()=>navigate(add(week,-7)));$('next').addEventListener('click',()=>navigate(add(week,7)));$('today').addEventListener('click',()=>{week=monday(now);month=now.slice(0,7);render();status('')});
$('month').addEventListener('change',e=>{if(!/^\d{4}-\d{2}$/.test(e.target.value))return;month=e.target.value;week=monday(month+'-01');render();status('')});
$('clear').addEventListener('click',()=>{if(!confirm('¿Borrar todos los horarios de esta semana?'))return;for(const n of names)for(const d of weekDays(week))set(n,d,'');save();render();status('Semana limpiada.')});
function suggest(){
 const weeks=monthWeeks(month);const sundays=monthDays(month).filter(d=>date(d).getUTCDay()===0);
 // Find a maximum feasible assignment of Sundays to people still missing one.
 const missing=names.filter(n=>!sundayCount(n,month));let best=[];
 function dfs(i,picks){if(i===missing.length){if(picks.length>best.length)best=picks.slice();return}
 const n=missing[i];const ordered=sundays.slice().sort((a,b)=>offDay(a)-offDay(b));
 for(const d of ordered)if(!get(n,d)&&offDay(d)<2&&offCount(n,monday(d))<2){set(n,d,'F');picks.push([n,d]);dfs(i+1,picks);picks.pop();set(n,d,'')}
 dfs(i+1,picks)}
 dfs(0,[]);for(const [n,d] of best)set(n,d,'F');
 // For each full Monday–Sunday week, distribute up to two days off.
 for(const w of weeks){const ds=weekDays(w);let changed=true;
 while(changed){changed=false;const order=names.slice().sort((a,b)=>offCount(a,w)-offCount(b,w));for(const n of order){if(offCount(n,w)>=2)continue;
 const opts=ds.filter(d=>!get(n,d)&&offDay(d)<2).sort((a,b)=>{const score=d=>offDay(d)*10+(date(d).getUTCDay()===0&&sundayCount(n,d.slice(0,7))?4:0)+(get(n,add(d,-1))==='F'?2:0)+(get(n,add(d,1))==='F'?2:0);return score(a)-score(b)});
 if(opts.length){set(n,opts[0],'F');changed=true}}}
 // Balance opening and closing shifts within each day and across the week.
 for(const d of ds){let early=names.filter(n=>get(n,d)==='10-19').length,late=names.filter(n=>get(n,d)==='11-20').length;
 const order=names.filter(n=>!get(n,d)).sort((a,b)=>{const balance=n=>ds.filter(x=>get(n,x)==='10-19').length-ds.filter(x=>get(n,x)==='11-20').length;return balance(a)-balance(b)});
 for(const n of order){const v=early<=late?'10-19':'11-20';set(n,d,v);if(v==='10-19')early++;else late++}}
 }
 save();render();const pending=names.filter(n=>!sundayCount(n,month));status(pending.length?'Propuesta generada. Sin domingo disponible para '+pending.join(', ')+'. Revisá las asignaciones existentes.':'Propuesta mensual generada. Todos tienen al menos un domingo libre.',pending.length>0)
}
$('suggest').addEventListener('click',suggest);
function exportPng(){
 const c=document.createElement('canvas');c.width=1600;c.height=820;const ctx=c.getContext('2d');
 ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);
 const text=(s,x,y,size=22,color='#24242a',weight=500,align='left')=>{ctx.font=weight+' '+size+'px system-ui, sans-serif';ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline='middle';ctx.fillText(s,x,y)};
 const logo=$('logo');if(logo.complete&&logo.naturalWidth){const h=55,w=Math.min(210,h*logo.naturalWidth/logo.naturalHeight);ctx.drawImage(logo,55,38,w,w*logo.naturalHeight/logo.naturalWidth)}else text('Más Dueños',55,65,30,'#df233a',800);
 text('SUCURSAL LINIERS · USO INTERNO',1545,65,18,'#df233a',750,'right');text('Cronograma de horarios',55,135,46,'#24242a',800);text($('weekRange').textContent,55,185,24,'#686a75');
 const ds=weekDays(week),x0=235,cw=165,y0=274,rh=78;ctx.fillStyle='#df233a';ctx.fillRect(55,213,1490,4);
 text('Equipo',55,249,21,'#686a75',700);ds.forEach((d,i)=>text(days[i]+' '+d.slice(8)+'/'+d.slice(5,7),x0+i*cw+cw/2,249,23,i===6?'#df233a':'#24242a',700,'center'));text('Francos',1470,249,20,'#686a75',700,'center');
 names.forEach((n,j)=>{const y=y0+j*rh;text(n,55,y+33,25,'#24242a',750);ds.forEach((d,i)=>{const v=get(n,d);ctx.fillStyle=({'':'#f5f5f6','F':'#fce8eb','10-19':'#f0f3f8','11-20':'#e8f3ef'})[v];ctx.fillRect(x0+i*cw+5,y,cw-10,65);text(labels[v],x0+i*cw+cw/2,y+33,25,({'':'#777982','F':'#b81c31','10-19':'#344761','11-20':'#245b46'})[v],750,'center')});text(offCount(n,week)+' / 2',1470,y+33,22,'#686a75',700,'center')});
 text('Cobertura',55,685,21,'#686a75',650);ds.forEach((d,i)=>text(names.filter(n=>get(n,d)&&get(n,d)!=='F').length+' / 5',x0+i*cw+cw/2,685,20,'#686a75',650,'center'));
 ctx.fillStyle='#e8e8ec';ctx.fillRect(55,724,1490,2);text('Más Dueños · Planificación interna',55,766,20,'#686a75');text('Semana '+week,1545,766,20,'#686a75',500,'right');
 const a=document.createElement('a');a.download='Mas-Duenos-horarios-'+week+'.png';a.href=c.toDataURL('image/png');document.body.append(a);a.click();a.remove();status('PNG generado.')
}
$('export').addEventListener('click',exportPng);render();
})();