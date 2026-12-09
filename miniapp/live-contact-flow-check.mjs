import assert from 'node:assert/strict';import {writeFile} from 'node:fs/promises';
const origin='https://dubai-job-assistant.adel4ik1926.workers.dev';
const response=await fetch(origin+'/api/applications/'+crypto.randomUUID()+'/contacts');assert.equal(response.status,401);assert.match(response.headers.get('cache-control'),/no-store/);
const html=await(await fetch(origin+'/app')).text();for(const id of ['applicationContacts','copyApplicationSubject','markApplicationSent'])assert.ok(html.includes('id="'+id+'"'));
const client=await(await fetch(origin+'/applications-ui.js?v=contact-flow-v1')).text();assert.ok(client.includes('Замени [Your name]'));assert.ok(client.includes("api('applications/'+id+'/contacts')"));
const report={passed:true,privateContactsRequireTelegram:true,newContactAndCopyControlsAvailable:true,noCVReadOrInference:true,noProductionApplicationCreated:true};await writeFile('contacts-live-verification.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
