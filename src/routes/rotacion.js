import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { EventEmitter } from 'node:events';
import { pool, withTransaction } from '../db.js';
import { dayKey, fresh, migrate, validate, apply } from '../../public/js/rotacion-core.js';

const events=new EventEmitter();events.setMaxListeners(0);
let schema;
async function ensureSchema(){
 if(!schema)schema=(async()=>{
  await pool.query("CREATE TABLE IF NOT EXISTS rotation_days (day_key DATE PRIMARY KEY, revision INT UNSIGNED NOT NULL, payload LONGTEXT NOT NULL, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
  await pool.query("CREATE TABLE IF NOT EXISTS rotation_actions (day_key DATE NOT NULL, operation_id VARCHAR(80) NOT NULL, revision INT UNSIGNED NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(day_key,operation_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
 })().catch(e=>{schema=null;throw e;});
 return schema;
}
function validDay(day){return typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day+'T12:00:00Z'))&&new Date(day+'T12:00:00Z').toISOString().slice(0,10)===day&&day<=dayKey();}
function decode(row){return {revision:Number(row.revision),state:migrate(typeof row.payload==='string'?JSON.parse(row.payload):row.payload)};}
async function read(day){const [rows]=await pool.execute('SELECT revision,payload FROM rotation_days WHERE day_key=?',[day]);return rows.length?decode(rows[0]):{revision:0,state:null};}
function waitFor(day,req,res){return new Promise(resolve=>{const done=()=>{clearTimeout(timer);events.off(day,done);res.off('close',done);resolve();};const timer=setTimeout(done,10000);events.once(day,done);res.once('close',done);});}
export function createRotationRouter(){
 const router=express.Router();
 router.use((req,res,next)=>{res.setHeader('Cache-Control','no-store');const site=req.get('sec-fetch-site');if(site==='cross-site'||site==='same-site')return res.status(403).json({error:'Abrí Rotación desde su propia página.'});next();});
 router.get('/',async(req,res)=>{
  const day=req.query.day||dayKey();if(!validDay(day))return res.status(400).json({error:'Fecha inválida.'});
  try{await ensureSchema();let snapshot=await read(day);if(req.query.wait==='1'&&String(snapshot.revision)===req.query.since){await waitFor(day,req,res);if(res.destroyed)return;snapshot=await read(day);}res.json(snapshot);}catch(e){console.error('Rotation read:',e.code||e.message);if(!res.headersSent&&!res.destroyed)res.status(503).json({error:'Base de datos no disponible. Reintentá.'});}
 });
 router.post('/',rateLimit({windowMs:60000,limit:180,standardHeaders:'draft-8',legacyHeaders:false,message:{error:'Demasiados cambios. Se reintentará automáticamente.'}}),async(req,res)=>{
  let origin;try{origin=new URL(req.get('origin')||'');}catch{return res.status(403).json({error:'Origen inválido.'});}
  if(origin.host!==req.get('host')||!['https:','http:'].includes(origin.protocol)||!req.is('application/json'))return res.status(403).json({error:'Solicitud de sincronización no válida.'});
  const {day,id,expected,action,seed}=req.body||{};
  if(!validDay(day)||typeof id!=='string'||!/^[a-zA-Z0-9_-]{12,80}$/.test(id)||!Number.isSafeInteger(expected)||expected<0||!action)return res.status(400).json({error:'Cambio inválido.'});
  try{
   await ensureSchema();
   const result=await withTransaction(async conn=>{
    // Insert a canonical empty row first; row locking serializes all subsequent writes.
    await conn.execute('INSERT IGNORE INTO rotation_days(day_key,revision,payload) VALUES(?,0,?)',[day,JSON.stringify(fresh(day))]);
    const [rows]=await conn.execute('SELECT revision,payload FROM rotation_days WHERE day_key=? FOR UPDATE',[day]);
    const current=decode(rows[0]);
    const [ops]=await conn.execute('SELECT revision FROM rotation_actions WHERE day_key=? AND operation_id=?',[day,id]);
    if(ops.length)return {...current,duplicate:true};
    if(current.revision!==expected)return {...current,conflict:true};
    let state=current.state;
    try{
     if(action.type==='seed'){
      if(current.revision!==0||!seed||seed.day!==day)throw Error('La importación inicial ya no está disponible.');
      state=migrate(seed);
     }else{
      if(seed&&current.revision===0){if(seed.day!==day)throw Error('Fecha de respaldo inválida.');state=migrate(seed);}
      apply(state,action);
     }
     validate(state);
    }catch(e){return {invalid:true,error:e.message};}
    const revision=current.revision+1;
    await conn.execute('UPDATE rotation_days SET revision=?,payload=? WHERE day_key=?',[revision,JSON.stringify(state),day]);
    await conn.execute('INSERT INTO rotation_actions(day_key,operation_id,revision) VALUES(?,?,?)',[day,id,revision]);
    return {revision,state};
   },{retries:2});
   if(result.invalid)return res.status(422).json({error:result.error});
   if(result.conflict)return res.status(409).json(result);
   events.emit(day);return res.json(result);
  }catch(e){console.error('Rotation write:',e.code||e.message);return res.status(503).json({error:'No se pudo guardar en la base de datos. Reintentá.'});}
 });
 return router;
}
