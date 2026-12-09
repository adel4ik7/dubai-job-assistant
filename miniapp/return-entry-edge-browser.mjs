import{createRequire}from'node:module';import{createServer}from'node:http';import fs from'node:fs';import assert from'node:assert/strict';import{fixture,job,initData,origin as workerOrigin}from'./fixture.mjs';
const require=createRequire(import.meta.url),{chromium}=require('C:/Users/Адель/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');const browser=await chromium.launch({headless:true,channel:'chrome'}),reports=[];
try{for(const kind of['error','timeout','all_click','quick_query','public_search','public_typing','filter_edit','setup_edit','storage_unavailable']){
 const f=fixture();await f.api('language',{language:'ru'});await f.upload([job(1),job(2,{title:'Waiter',location:'Sharjah',cities:['Sharjah']})]);await f.api('recommendations/setup',{role:'Chef de Partie',city:'Dubai',minimum:5000,includeUnknownSalary:true,profileRevision:0,preferencesRevision:0});
 let origin='';const server=createServer(async(req,res)=>{try{const chunks=[];for await(const p of req)chunks.push(p);const headers=new Headers(req.headers);if(headers.get('origin')===origin)headers.set('origin',workerOrigin);const result=await f.worker.fetch(new Request(workerOrigin+req.url,{method:req.method,headers,...(req.method==='POST'?{body:Buffer.concat(chunks)}:{})}),f.env);res.writeHead(result.status,Object.fromEntries(result.headers));res.end(Buffer.from(await result.arrayBuffer()));}catch{res.writeHead(500);res.end('Fixture failed');}});await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='http://127.0.0.1:'+server.address().port;
 const context=await browser.newContext({viewport:{width:390,height:844}}),page=await context.newPage();let release,setupStarted=0,intercepted=false;
 await context.route('https://telegram.org/**',r=>r.fulfill({contentType:'application/javascript',body:'window.Telegram={WebApp:{initData:'+JSON.stringify(initData())+',ready(){},expand(){},setHeaderColor(){},setBackgroundColor(){},setBottomBarColor(){},BackButton:{show(){},hide(){},onClick(){}}}};'}));
 if(kind==='storage_unavailable')await context.addInitScript(()=>{Storage.prototype.getItem=()=>{throw Error('Storage unavailable')};Storage.prototype.setItem=()=>{throw Error('Storage unavailable')};});
 if(kind!=='storage_unavailable')await context.route('**/api/recommendations/setup',async route=>{
  if(route.request().method()!=='GET'||intercepted){await route.continue();return;}intercepted=true;setupStarted=Date.now();
  if(kind==='error'){await route.fulfill({status:503,contentType:'application/json',body:'{"error":"unavailable"}'});return;}
  if(kind==='timeout'){await page.waitForEvent('requestfailed',{predicate:r=>r.url().endsWith('/api/recommendations/setup')});await route.abort().catch(()=>{});return;}
  const response=await route.fetch();await new Promise(resolve=>{release=async()=>{await route.fulfill({response});resolve();};});
 });
 try{
  await page.goto(origin+'/app');await page.waitForFunction(()=>!!document.getElementById('allJobsMode').onclick);
  if(kind==='error'||kind==='timeout'){await page.locator('#allJobsFeed:not([hidden]) .job-card').first().waitFor();assert.equal(await page.locator('#personalJobsMode').getAttribute('aria-selected'),'false');const elapsed=Date.now()-setupStarted;if(kind==='timeout')assert(elapsed>=2800&&elapsed<6500);reports.push({kind,publicFallback:true,elapsedMs:elapsed});}
  else if(kind==='storage_unavailable'){await page.locator('#recommendationFeed:not([hidden]) .job-card').first().waitFor();reports.push({kind,savedRoleDefaultWithoutStorage:true});}
  else{
   for(let n=0;n<100&&!release;n++)await new Promise(r=>setTimeout(r,10));assert(release);
   if(kind==='all_click')await page.locator('#allJobsMode').click();
   if(kind==='quick_query')await page.locator('#quickQueries button').first().click();
   if(kind==='public_search'){await page.locator('#query').fill('Waiter');await page.locator('#searchForm button').click();}
   if(kind==='public_typing')await page.locator('#query').fill('Waiter');
   if(kind==='filter_edit'){await page.locator('#openFilters').click();await page.locator('#city').selectOption('Sharjah');}
   if(kind==='setup_edit'){await page.locator('#startSearch').click();await page.locator('#searchSetupNext:not([disabled])').waitFor();await page.locator('#setupRole').fill('Waiter');await page.locator('#searchSetupNext').click();await page.locator('#setupCity').selectOption('Sharjah');await page.locator('#searchSetupNext').click();await page.locator('#setupSalary').fill('');await page.locator('#searchSetupNext').click();await page.locator('#recommendationCriteria').filter({hasText:'Waiter'}).waitFor();}
   await release();await page.waitForTimeout(50);
   if(kind==='setup_edit'){assert((await page.locator('#recommendationCriteria').innerText()).includes('Waiter'));assert((await page.locator('#recommendationCriteria').innerText()).includes('Sharjah'));}
   else{assert.equal(await page.locator('#personalJobsMode').getAttribute('aria-selected'),'false');if(kind.startsWith('public_'))assert.equal(await page.locator('#query').inputValue(),'Waiter');if(kind==='public_search'){await page.locator('#jobList .job-card').first().waitFor();assert.equal(await page.locator('#jobList .job-card').count(),1);assert((await page.locator('#jobList').innerText()).includes('Waiter'));}if(kind==='filter_edit'){assert.equal(await page.locator('#filtersDialog').isVisible(),true);assert.equal(await page.locator('#city').inputValue(),'Sharjah');}}
   reports.push({kind,lateRestoreDoesNotOverride:true});
  }
  assert.equal(f.db.prepare('SELECT COUNT(*) n FROM job_notifications').get().n,0);assert.equal(f.calls.length,0);
 }finally{await context.close();await new Promise(r=>server.close(r));}
}
fs.writeFileSync('C:/Users/Адель/Documents/Codex/2026-11-17/referenced-chatgpt-conversation-this-is-an/outputs/return-entry-edge-browser-2026-11-18.json',JSON.stringify({passed:true,syntheticLocalOnly:true,reports},null,2));console.log(JSON.stringify({passed:true,reports}));
}finally{await browser.close();}
