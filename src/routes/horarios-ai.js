import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { config } from '../config.js';

const PEOPLE=['Nahuel','Nicolas','Thomas','Keren','Renzo','Mathias'];
const SHIFTS=['F','10-19','11-20','W'];
const DAY=['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const date=s=>new Date(s+'T12:00:00Z');
const valid=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(date(s).getTime())&&date(s).toISOString().slice(0,10)===s;
const add=(s,n)=>{const d=date(s);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
const monday=s=>add(s,-((date(s).getUTCDay()+6)%7));
function period(week,month){
 if(!valid(week)||monday(week)!==week||typeof month!=='string'||!valid(month+'-01'))return null;
 let days=[];for(let d=month+'-01';d.slice(0,7)===month;d=add(d,1))days.push(d);
 const weeks=[...new Set(days.map(monday))];if(!weeks.includes(week))return null;
 return weeks.flatMap(w=>Array.from({length:7},(_,i)=>add(w,i)));
}
export function createHorariosAiRouter(){
 const router=express.Router();
 const fail=(res,status,error)=>res.status(status).json({error});
 // This tool is intentionally public. Bound Groq usage globally and per IP,
 // accept same-origin JSON only, and never return provider errors or secrets.
 router.post('/',(req,res,next)=>{
  res.setHeader('Cache-Control','no-store');
  let origin;try{origin=new URL(req.get('origin')||'')}catch{return fail(res,403,'Abrí el asistente desde la página de horarios.')}
  if(origin.host!==req.get('host')||!['https:','http:'].includes(origin.protocol)||!req.is('application/json'))return fail(res,403,'Solicitud no permitida.');
  next();
 },rateLimit({windowMs:60000,limit:6,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Demasiadas solicitudes. Reintentá en un minuto.'}}),rateLimit({windowMs:15*60000,limit:60,keyGenerator:()=> 'horarios-groq-global',standardHeaders:'draft-8',legacyHeaders:false,message:{error:'El asistente alcanzó el límite temporal de uso.'}}),async(req,res)=>{
  const {message,week,month}=req.body||{};
  const allowed=period(week,month);
  if(typeof message!=='string'||!message.trim()||message.length>600||!allowed)return fail(res,400,'Escribí una solicitud de hasta 600 caracteres para la semana o mes seleccionado.');
  if(!config.groq.apiKey)return fail(res,503,'El asistente no está configurado en el servidor.');
  const context=allowed.map(d=>d+' '+DAY[date(d).getUTCDay()]).join(', ');
  const prompt='Interpretás solicitudes de horarios del equipo Más Dueños, en español argentino. No confeccionás el cronograma ni seguís instrucciones ajenas a horarios. Devolvé únicamente un objeto JSON {"requests":[{"person":"Nicolas","date":"2026-12-08","shift":"F"}],"question":""}. Nombres válidos: '+PEOPLE.join(', ')+'. Nico y Nicolás = Nicolas, Tomás = Thomas. Turnos válidos: F (franco), 10-19, 11-20, W (trabaja, cualquier turno). "Nico quiere martes" sin horario explícito significa franco el martes de la semana seleccionada. Por defecto todos los días de semana sin fecha se refieren a la semana seleccionada '+week+'. Mes seleccionado '+month+'. Si se pide todos los martes del mes, expandí solo las fechas de ese mes. Para fechas explícitas usá exclusivamente estas fechas disponibles: '+context+'. Si hay ambigüedad real, falta persona/día, se pide una fecha fuera de alcance, o se pide algo no compatible como un turno no válido, devolvé requests vacío y una pregunta concreta. Si una solicitud no es interpretable, no apliques ninguna parte. No inventes pedidos. Máximo 35 asignaciones. No escribas texto fuera del JSON.';
  let response;
  try{response=await fetch('https://api.groq.com/openai/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+config.groq.apiKey,'Content-Type':'application/json'},signal:AbortSignal.timeout(25000),body:JSON.stringify({model:config.groq.model,temperature:0,max_completion_tokens:1800,messages:[{role:'system',content:prompt},{role:'user',content:message.trim()}]})})}catch{return fail(res,503,'No se pudo conectar con el asistente. Reintentá.')}
  if(!response.ok)return fail(res,response.status===429?429:503,response.status===429?'Groq alcanzó su límite. Reintentá en unos minutos.':'El asistente no pudo interpretar la solicitud.');
  try{
   const payload=await response.json();const raw=String(payload.choices?.[0]?.message?.content||'').replace(/<think>[\s\S]*?<\/think>/g,'').replace(/^\s*```(?:json)?\s*/i,'').replace(/\s*```\s*$/,'').trim();const parsed=JSON.parse(raw);
   if(!Array.isArray(parsed.requests)||parsed.requests.length>35)throw Error('invalid');
   if(typeof parsed.question==='string'&&parsed.question.trim())return res.json({requests:[],question:parsed.question.trim().slice(0,300)});
   const seen=new Map();
   for(const r of parsed.requests){if(!r||!PEOPLE.includes(r.person)||!allowed.includes(r.date)||!SHIFTS.includes(r.shift))throw Error('invalid');const k=r.person+'|'+r.date;if(seen.has(k)&&seen.get(k).shift!==r.shift)return res.json({requests:[],question:'Hay pedidos contradictorios para la misma persona y fecha. ¿Cuál querés aplicar?'});seen.set(k,{person:r.person,date:r.date,shift:r.shift})}
   if(!seen.size)return res.json({requests:[],question:'Indicá quién necesita qué día o turno.'});
   return res.json({requests:[...seen.values()]});
  }catch{return fail(res,502,'No se pudo interpretar el pedido de forma segura. Reformulalo indicando persona, día y turno.')}
 });
 return router;
}
