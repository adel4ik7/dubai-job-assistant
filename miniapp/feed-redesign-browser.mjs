import{createRequire}from'node:module';import{createServer}from'node:http';import fs from'node:fs';import path from'node:path';import assert from'node:assert/strict';
import{fixture,job,initData,origin as workerOrigin}from'./fixture.mjs';
import{WEB_SOURCES,parseManifest,webId}from'./web-sources.mjs';import{acceptManifest,storeWebJob}from'./web-import.mjs';
const require=createRequire(import.meta.url),{chromium}=require('C:/Users/Адель/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const out='C:/Users/Адель/Documents/Codex/2026-11-17/referenced-chatgpt-conversation-this-is-an/outputs';
const dark=process.argv.includes('--dark');
const browser=await chromium.launch({headless:true,channel:'chrome'}),reports=[];
const poster='https://dubai-job-cloud-pilot.adel4ik1926.workers.dev/media/'+'a'.repeat(64);
try{for(const language of(dark?['ru']:['ru','en']))for(const width of(dark?[390]:[320,390,900])){
 const f=fixture({loadOriginal:async()=>({status:'photos',images:[poster]})});
 const batch=f.env.JOBS.batch.bind(f.env.JOBS);let chain=Promise.resolve();f.env.JOBS.batch=statements=>{const next=chain.then(()=>batch(statements));chain=next.catch(()=>{});return next;};
 await f.upload([
  job(1,{title:'Kitchen team',positions:['Chef de Partie','Commis Chef'],description:'Synthetic Hotel is hiring Chef de Partie and Commis Chef in Dubai.\nTo apply send your CV to hiring@example.test.\nContact HR on WhatsApp +971 50 123 4567.\nApply via https://t.me/synthetic_recruiter'}),
  job(2,{company:'Synthetic Second Hotel',title:'Chef de Partie',salaryMin:null,salaryMax:null,description:'Chef de Partie required in Dubai. See the original poster for application contacts.'}),
  job(3,{title:'Waiter',description:'Hiring Waiter. Contact the employer in the original public listing.'})
 ]);
 const source=WEB_SOURCES[0],time=Date.now(),remote={id:424242,title:'Sales Executive',company_name:'Careem',location:{name:'Dubai, United Arab Emirates'},internal_job_id:42,first_published:new Date(time-86400000).toISOString(),updated_at:new Date(time-86400000).toISOString(),absolute_url:'https://boards.greenhouse.io/careem/jobs/424242',content:'<p>Synthetic fixture: Sales Executive required in Dubai. Customer service and English.</p>'},manifest={jobs:[remote],meta:{total:1}};
 await acceptManifest(f.env.JOBS,source.key,manifest,time);await storeWebJob(f.env.JOBS,source,parseManifest(manifest,source,time)[0],remote,time);const employerId=webId(source,remote.id);
 f.db.prepare('INSERT INTO job_source_checks VALUES(?,?,?)').run('https://t.me/example_jobs/1','available',Date.now());
 f.db.prepare('INSERT INTO job_source_checks VALUES(?,?,?)').run('https://t.me/example_jobs/3','changed',Date.now());
 await f.api('language',{language});
 let localOrigin='';const server=createServer(async(req,res)=>{try{const chunks=[];for await(const c of req)chunks.push(c);const headers=new Headers(req.headers);if(headers.get('origin')===localOrigin)headers.set('origin',workerOrigin);const r=await f.worker.fetch(new Request(workerOrigin+req.url,{method:req.method,headers,...(req.method==='POST'?{body:Buffer.concat(chunks)}:{})}),f.env);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch(e){res.writeHead(500);res.end('Fixture failed');}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));localOrigin='http://127.0.0.1:'+server.address().port;
 const context=await browser.newContext({viewport:{width,height:900}}),errors=[];
 await context.route('https://telegram.org/**',r=>r.fulfill({contentType:'application/javascript',body:'window.__opened=[];window.Telegram={WebApp:{initData:'+JSON.stringify(initData())+',ready(){},expand(){},setHeaderColor(){},setBackgroundColor(){},setBottomBarColor(){},openLink(url){window.__opened.push(url)},openTelegramLink(url){window.__opened.push(url)},BackButton:{show(){},hide(){},onClick(fn){window.__telegramBack=fn}}}};'}));
 await context.route(poster,r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#183832"/><text x="30" y="100" fill="white" font-size="30">SYNTHETIC JOB POSTER</text></svg>'}));
 if(dark)await context.addInitScript(()=>localStorage.setItem('job-assistant-theme','dark'));
 const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.goto(localOrigin+'/app');await page.locator('.job-card').first().waitFor();
  const t=s=>language==='en'?(JSON.parse(fs.readFileSync('public/i18n-en.json','utf8'))[s]||s):s;
  assert.equal(await page.locator('html').getAttribute('lang'),language);
  assert.equal(await page.locator('.job-freshness').count(),4);
  assert((await page.locator('#allJobsFeed').innerText()).includes(t('Оригинал доступен')));
  assert((await page.locator('#allJobsFeed').innerText()).includes(t('Актуальность не подтверждена')));
  assert((await page.locator('#allJobsFeed').innerText()).includes(t('Объявление изменилось')));
  await page.screenshot({path:path.join(out,'redesign-home-'+width+'-'+language+(dark?'-dark':'')+'.png')});
  await page.locator('#startSearch').click();await page.locator('#searchSetupNext:not([disabled])').waitFor();await page.locator('#searchSetupSkip').click();assert.equal((await(await f.api('profile')).json()).profile,null);
  await page.locator('#startSearch').click();await page.locator('#searchSetupNext:not([disabled])').waitFor();
  await page.locator('#setupRole').fill('Chef de Partie');await page.locator('#searchSetupNext').click();await page.locator('#setupCity').selectOption('Dubai');
  await page.locator('#searchSetupBack').click();assert.equal(await page.locator('#setupRole').inputValue(),'Chef de Partie');await page.locator('#searchSetupNext').click();assert.equal(await page.locator('#setupCity').inputValue(),'Dubai');await page.locator('#searchSetupNext').click();
  await page.locator('#setupSalary').fill('-5');await page.locator('#searchSetupNext').click();assert.equal((await(await f.api('profile')).json()).profile,null);
  await page.locator('#setupSalary').fill('5000');await page.screenshot({path:path.join(out,'redesign-setup-'+width+'-'+language+(dark?'-dark':'')+'.png')});await page.locator('#searchSetupNext').click();
  await page.locator('#searchSetupDialog').waitFor({state:'hidden'});await page.locator('#recommendationFeed:not([hidden]) .job-card').first().waitFor();
  assert.equal(await page.locator('#recommendationList .job-card').count(),2);assert.equal(f.db.prepare('SELECT COUNT(*) n FROM job_cvs').get().n,0);
  await page.locator('#recommendationList .match-explanation').first().waitFor();await page.locator('#recommendationList .vacancy-card-facts').first().waitFor();await page.locator('#toast').waitFor({state:'hidden'});await page.screenshot({path:path.join(out,'redesign-feed-'+width+'-'+language+(dark?'-dark':'')+'.png')}); const saved=(await(await f.api('profile')).json()).profile;assert.equal(saved.desiredRole,'Chef de Partie');assert.equal(saved.fullName,'');assert.equal(saved.city,'');
  await page.reload();await page.locator('#recommendationFeed:not([hidden]) .job-card').first().waitFor();
  await page.locator('#recommendationList .job-card').filter({hasText:'Example restaurant'}).locator('.job-open').click();await page.locator('#detailContent h2').waitFor();
  assert.equal(await page.locator('#detailApplyFooter .primary-button').count(),1);
  assert((await page.locator('#detailContent .freshness-detail').innerText()).includes(t('Оригинал доступен')));
  assert(await page.locator('#detailContent .freshness-detail').evaluate(e=>e.querySelector('p').getBoundingClientRect().top>=e.querySelector('span').getBoundingClientRect().bottom));
  await page.locator('#viewOriginal').click();await page.locator('#detailContent .original-photo').waitFor();
  await page.locator('#detailContent .original-photo').evaluate(img=>img.complete&&img.naturalWidth?true:new Promise((resolve,reject)=>{img.onload=()=>resolve(true);img.onerror=()=>reject(Error('Owned poster not rendered'));}));
  const apply=page.locator('#detailApplyFooter #prepareApplication');await apply.waitFor();
  const initial=await apply.boundingBox(),dialog=await page.locator('#detailDialog').boundingBox();
  assert(initial.y+initial.height<=dialog.y+dialog.height);
  const scroll=await page.locator('#detailContent').evaluate(e=>{e.scrollTop=e.scrollHeight;return e.scrollTop;});
  if(width<500)assert(scroll>0);
  assert.equal((await apply.boundingBox()).y,initial.y);
  await page.screenshot({path:path.join(out,'redesign-detail-'+width+'-'+language+(dark?'-dark':'')+'.png')});
  await page.locator('#detailContent').evaluate(e=>e.scrollTop=0);
  await apply.click();await page.locator('#replyContacts .reply-contact').first().waitFor();assert.equal(f.db.prepare('SELECT COUNT(*) n FROM job_applications').get().n,0);
  await page.locator('#replyRole').selectOption('Commis Chef');const email=page.locator('#replyContacts a[href^="mailto:"]'),emailURL=new URL(await email.getAttribute('href'));
  assert.equal(emailURL.searchParams.get('subject'),'Application for Commis Chef');
  const whatsapp=page.locator('#replyContacts a[href^="https://wa.me/"]');assert(new URL(await whatsapp.getAttribute('href')).searchParams.get('text').includes('Commis Chef'));
  await whatsapp.click();const opened=await page.evaluate(()=>window.__opened);assert.equal(opened.length,1);assert(opened[0].includes('Commis%20Chef'));assert.equal(f.db.prepare('SELECT COUNT(*) n FROM job_applications').get().n,0);
  await page.screenshot({path:path.join(out,'redesign-reply-'+width+'-'+language+(dark?'-dark':'')+'.png')});
  assert.equal(await page.locator('#replyDialog').evaluate(e=>e.scrollWidth>e.clientWidth+1),false);
  await page.evaluate(()=>window.__telegramBack());assert.equal(await page.locator('#replyDialog').isVisible(),false);assert.equal(await page.locator('#detailDialog').isVisible(),true);
  await page.locator('#prepareApplication').click();await page.locator('#replyContacts .reply-contact').first().waitFor();await page.locator('#replyRole').selectOption('Commis Chef');await page.locator('#replyPrepare').click();await page.locator('#applicationStart:not([hidden])').waitFor();assert.equal(await page.locator('#applicationRole').inputValue(),'Commis Chef');
  await page.locator('#addApplication').click();await page.locator('#applicationForm:not([hidden])').waitFor();assert.equal(f.db.prepare('SELECT status FROM job_applications').get().status,'planned');await page.locator('#closeApplication').click();await page.locator('[data-close="detailDialog"]').click();
  await page.locator('#recommendationList .job-card').filter({hasText:'Synthetic Second Hotel'}).locator('.job-open').click();await page.locator('#detailContent h2').waitFor();await page.locator('#prepareApplication').click();await page.locator('#replyStatus').filter({hasText:t('Контакты не найдены в тексте. Они могут быть на картинке — открой оригинал.')}).waitFor();assert.equal(await page.locator('#replyOriginal').isVisible(),true);assert.equal(await page.locator('#replyContacts a').count(),0);await page.locator('#closeReply').click();await page.locator('[data-close="detailDialog"]').click();
  await page.locator('#allJobsMode').click();await page.locator('#allJobsFeed .job-card').filter({hasText:'Careem'}).locator('.job-open').click();await page.locator('#detailContent h2').waitFor();assert((await page.locator('#detailContent .freshness-detail').innerText()).includes(t('Есть на сайте работодателя')));await page.locator('#prepareApplication').click();await page.locator('#replyContacts a').first().waitFor();const employer=page.locator('#replyContacts a').first();assert.equal(await employer.getAttribute('href'),remote.absolute_url);await employer.click();assert((await page.evaluate(()=>window.__opened)).includes(remote.absolute_url));await page.locator('#closeReply').click();await page.locator('[data-close="detailDialog"]').click();
  await page.locator('#startSearch').click();await page.locator('#searchSetupNext:not([disabled])').waitFor();await page.locator('#setupRole').fill('Data Astronaut');await page.locator('#searchSetupNext').click();await page.locator('#searchSetupNext').click();await page.locator('#searchSetupNext').click();await page.locator('#recommendationList').getByRole('button',{name:t('Изменить условия поиска'),exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual(errors,[]);assert.equal(f.calls.length,0);
  reports.push({language,width,dark,officialEmployerLink:true,freshnessTextDoesNotOverlap:true,skipWithoutProfile:true,threeStepSetup:true,personalisedWithoutCV:true,restoresAccountFeed:true,sourceStatusVisible:true,onePrimaryApply:true,multiRoleEmailAndWhatsApp:true,contactWithoutTracking:true,optionalTrackerPreserved:true,contactlessFallback:true,emptySearchRecovery:true,ownedPosterRendered:true,telegramBackReturnsToDetail:true,noExternalMessages:true,pageErrors:errors});
 }finally{await context.close();await new Promise(r=>server.close(r));}
}
 fs.writeFileSync(path.join(out,'feed-redesign-browser-2026-11-19'+(dark?'-dark':'')+'.json'),JSON.stringify({passed:true,syntheticLocalFixturesOnly:true,productionWrites:0,reports},null,2));console.log(JSON.stringify({passed:true,reports}));
}finally{await browser.close();}
