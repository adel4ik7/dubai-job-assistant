// Isolated UI verification. No live Telegram, Cloudflare or AI calls.
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {fixture,initData,origin as workerOrigin,job} from './fixture.mjs';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.JOB_PLAYWRIGHT_PATH||'C:/Users/Адель/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const browser=await chromium.launch({headless:true,channel:'chrome'}),reports=[];
await mkdir('language-test-results',{recursive:true});
try{for(const width of [320,390,900]){
 const f=fixture();await f.upload([job(1,{title:'Повар',description:'Зарплата не указана',company:'Профиль',salaryMin:null,salaryMax:null})]);
 const origin=workerOrigin;
 const contexts=[];
 async function open(user=10001){const context=await browser.newContext({viewport:{width,height:900}});contexts.push(context);
  await context.route(origin+'/**',async route=>{
   const r=route.request(),headers=new Headers(r.headers());if(r.method()==='POST')headers.set('origin',origin);
   const response=await f.worker.fetch(new Request(r.url(),{method:r.method(),headers,...(r.method()==='POST'?{body:r.postDataBuffer()}:{})}),f.env);
   await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
  });
  await context.route('https://telegram.org/**',route=>route.fulfill({contentType:'application/javascript',body:'window.Telegram={WebApp:{initData:'+JSON.stringify(initData(user))+',initDataUnsafe:{user:{first_name:"Synthetic"}},ready(){},expand(){},setHeaderColor(){},setBackgroundColor(){},setBottomBarColor(){},BackButton:{show(){},hide(){},onClick(){}}}};'}));
  const page=await context.newPage();return page;
 }
 try{
  const page=await open(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/app');await page.locator('#languageDialog[open]').waitFor();
  await page.locator('[data-language="en"]').click();await page.locator('.job-open').waitFor();
  assert.equal(await page.locator('html').getAttribute('lang'),'en');
  assert.equal(await page.locator('.brand-actions #changeLanguage').count(),1);
  assert.equal(await page.locator('#languageCode').innerText(),'EN');
  assert.equal(await page.locator('[data-view="jobs"] span').innerText(),'Jobs');
  assert.equal(await page.locator('.job-open h3').innerText(),'Повар');
  assert.equal(await page.locator('.salary-line').first().innerText(),'Salary not specified');
  assert.equal(await page.locator('.company-text strong').innerText(),'Профиль');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:`language-test-results/en-jobs-${width}.png`});
  await page.locator('.job-open').click();await page.locator('#detailContent .detail-description').waitFor({state:'attached'});
  assert.equal(await page.locator('#detailContent .detail-description').first().textContent(),'Зарплата не указана');
  await page.locator('[data-close="detailDialog"]').click();
  await page.locator('[data-view="profile"]').click();await page.waitForFunction(()=>!document.getElementById('saveProfile').disabled);
  await page.locator('#profileForm [name="fullName"]').fill('Профиль');
  await page.locator('#profileForm [name="desiredRole"]').fill('Chef');
  await page.locator('#saveProfile').click();await page.getByText('Profile saved. It is available on your devices.',{exact:true}).waitFor();
  await page.screenshot({path:`language-test-results/en-profile-${width}.png`});
  if(width===390){
   // A failed save must leave both the current UI and server preference intact.
   await page.context().route(origin+'/api/language',async route=>{
    if(route.request().method()==='POST')return route.fulfill({status:503,contentType:'application/json',body:'{"error":"unavailable"}'});
    return route.fallback();
   });
   page.once('dialog',d=>d.accept());await page.locator('#changeLanguage').click();await page.locator('[data-language="ru"]').click();
   await page.getByText('Could not load or save your language.',{exact:false}).waitFor();
   assert.equal(await page.locator('html').getAttribute('lang'),'en');
   assert.equal((await (await f.api('language')).json()).language,'en');
   await page.context().unroute(origin+'/api/language');await page.locator('#languageCancel').click();
   await page.locator('#profileForm [name="fullName"]').fill('Unsaved name');
   page.once('dialog',d=>d.dismiss());await page.locator('#changeLanguage').click();await page.locator('[data-language="ru"]').click();
   assert.equal(await page.locator('#profileForm [name="fullName"]').inputValue(),'Unsaved name');
   assert.equal((await (await f.api('language')).json()).language,'en');await page.locator('#languageCancel').click();
  }
  const second=await open();await second.goto(origin+'/app');await second.locator('.job-open').waitFor();
  assert.equal(await second.locator('html').getAttribute('lang'),'en');assert.equal(await second.locator('#languageDialog').isVisible(),false);
  await second.locator('#changeLanguage').click();await second.locator('[data-language="ru"]').click();
  await second.waitForFunction(()=>document.documentElement.lang==='ru'&&document.querySelector('.job-open'));
  await second.screenshot({path:`language-test-results/ru-jobs-${width}.png`});
  await second.locator('[data-view="profile"]').click();await second.waitForFunction(()=>document.querySelector('#profileForm [name="fullName"]').value==='Профиль');
  const other=await open(20002);await other.goto(origin+'/app');await other.locator('#languageDialog[open]').waitFor();
  await other.locator('[data-language="en"]').click();await other.locator('.job-open').waitFor();
  await other.locator('[data-view="cv"]').click();await other.locator('#newCV').click();await other.locator('#cvEditor[open]').waitFor();
  assert.equal(await other.locator('#cvForm [name="name"]').inputValue(),'Synthetic');
  assert.equal(await other.locator('#cvLanguage').inputValue(),'en');
  await other.screenshot({path:`language-test-results/en-cv-${width}.png`});
  await other.locator('#closeCVEditor').click();
  await other.locator('[data-view="applications"]').click();await other.getByText('Your search starts here',{exact:true}).waitFor();
  assert.equal(await other.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);assert.equal(f.calls.length,0);
  reports.push({width,passed:true,checks:['first launch','English UI','unchanged source text','profile save','second device','Russian switch','account isolation','CV editor','applications','no horizontal overflow','no external messages']});
 }finally{for(const context of contexts)await context.close();f.db.close();}
}}finally{await browser.close();await writeFile('language-test-results/report.json',JSON.stringify(reports,null,2));}
console.log(JSON.stringify(reports));
