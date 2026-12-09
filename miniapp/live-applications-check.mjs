import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {writeFile,mkdir} from 'node:fs/promises';
const origin='https://dubai-job-assistant.adel4ik1926.workers.dev';
const checks=[['applications',undefined],['applications',{id:crypto.randomUUID(),jobId:1,role:'Chef'}],['letter/prepare',{jobId:1,role:'Chef'}],['letter/run',{token:crypto.randomUUID(),consent:true,consentVersion:'cover-letter-consent-v1'}]];
for(const [path,data] of checks){const response=await fetch(origin+'/api/'+path,{method:data?'POST':'GET',headers:{Origin:origin,...(data?{'Content-Type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})});assert.equal(response.status,401);assert.match(response.headers.get('cache-control'),/no-store/);}
const require=createRequire(import.meta.url),{chromium}=require('C:/Users/Адель/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const browser=await chromium.launch({headless:true,channel:'chrome'});
await mkdir('match-test-data',{recursive:true});
try{
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/app');assert.equal(await page.locator('.bottom-nav button').count(),5);
  await page.locator('.job-open').first().click();await page.locator('#prepareApplication').waitFor();await page.screenshot({path:'match-test-data/live-application-button-390.png'});
  await page.locator('#prepareApplication').click();await page.locator('#applicationStatus').getByText('Открой приложение заново через Telegram.',{exact:true}).waitFor();assert.equal(await page.locator('#applicationForm').isVisible(),false);assert.equal(await page.locator('#applicationAI').isVisible(),false);
  await page.locator('#closeApplication').click();await page.locator('[data-close="detailDialog"]').click();await page.locator('[data-view="applications"]').click();await page.locator('#applicationsStatus').getByText('Открой приложение заново через Telegram.',{exact:true}).waitFor();assert.equal(await page.locator('.application-card').count(),0);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual(errors,[]);
  const report={passed:true,applicationButtonVisible:true,fiveNavigationTabs:true,privateRoutesRequireTelegram:true,noRealCVOrApplicationCreated:true,noInferenceOrEmployerMessages:true,noPageErrors:true};
  await writeFile('applications-live-verification.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{await browser.close();}
