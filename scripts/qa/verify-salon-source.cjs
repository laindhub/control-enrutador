const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
(async()=>{
 const script=fs.readFileSync(path.join(__dirname,'../../android-tablet/app/src/main/assets/salon-navigation.js'),'utf8');
 const salon='https://liniers.xn--somosmasdueos-skb.com';
 const browser=await chromium.launch({headless:true,executablePath:process.env.QA_CHROMIUM,args:['--no-sandbox']});
 try{
  const page=await browser.newPage({viewport:{width:393,height:852}});
  await page.route('**/*',route=>{
   if(new URL(route.request().url()).origin===salon)return route.fulfill({contentType:'text/html; charset=utf-8',body:'<header><span>NL Nahuel · Liniers · Local 1</span></header><main><h1>Mi actividad</h1><section><h2>Mi mes · noviembre de 2026</h2><p id="count">Derivación 524</p></section><section>de lo que hice, cuánto siguió<p>Derivación 82% convertidas · 430 de 524</p></section></main>'});
   return route.fulfill({contentType:'text/html; charset=utf-8',body:`<script>window.readings=[];window.addEventListener('message',event=>{if(event.origin===${JSON.stringify(salon)}&&event.data?.type==='md-lead-source')window.readings.push(event.data);});window.parent.postMessage({type:'md-leads-ready'},${JSON.stringify(salon)});window.parent.postMessage({type:'md-sales-height',height:600},${JSON.stringify(salon)});</script>`});
  });
  await page.goto(salon+'/floor/activity');await page.evaluate(script);
  const frame=await (await page.waitForSelector('#md-sales-frame')).contentFrame();
  for(const [text,quantity]of [['Derivación 524',524],['Derivaciones 530',530],['Derivación 1.234',1234],['Derivación 1\u202f235',1235]]){
   await page.locator('#count').evaluate((node,text)=>node.textContent=text,text);
   await frame.waitForFunction(quantity=>window.readings.at(-1)?.quantity===quantity,quantity);
   const reading=await frame.evaluate(()=>window.readings.at(-1));
   assert.equal(reading.month,'2026-11');assert.equal(reading.sourceLabel,'Nahuel');
  }
  const before=await frame.evaluate(()=>window.readings.length);
  await page.locator('#count').evaluate(node=>node.textContent='Derivación 82% convertidas · 430 de 524');
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await frame.evaluate(()=>window.readings.length),before,'the conversion percentage cannot masquerade as total derivations');
  console.log('PASS: singular/plural monthly totals, 524 rather than conversion count, grouped thousands, month and source identity.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
