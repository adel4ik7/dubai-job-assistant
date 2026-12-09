import test from 'node:test';
import assert from 'node:assert/strict';
import {extractContacts} from './contacts.mjs';
import {fixture,job,origin} from './fixture.mjs';
const description='Chef de Partie\nSend your CV to careers@example.test\nWhatsApp: +971 50 123 45 67\nContact HR: @hiring_person\nApply online: https://careers.example.test/apply/chef';
test('contacts are literal, deduplicated across caption/OCR, with evidence and no guessed company email',()=>{
  const contacts=extractContacts(job(1,{description,originalText:description}));assert.equal(contacts.length,4);assert.deepEqual(contacts.map(c=>c.kind).sort(),['email','link','telegram','whatsapp']);
  assert.equal(contacts.find(c=>c.kind==='whatsapp').url,'https://wa.me/971501234567');
  for(const c of contacts)assert.ok(description.includes(c.quote));
  assert.deepEqual(extractContacts(job(1,{company:'Big Example Group',description:'Chef required. Apply through the original poster.'})),[]);
});
test('channel/source promos, employer-name guesses, credential URLs and URL-only email parameters are excluded',()=>{
  const contacts=extractContacts(job(1,{description:'Send CV to chef@example.test\nTelegram channel:\nhttps://t.me/jobs_channel\nContact https://login:password@jobs.example.test\nApply https://example.test/?return=email@not-a-contact.test\nFor advertising: ads@example.test\nSalary +5000 AED',applyUrl:'https://guessed.example.test/careers'}));
  assert.equal(contacts.filter(c=>c.kind==='email').length,1);assert.equal(contacts.some(c=>c.kind==='telegram'),false);assert.equal(contacts.some(c=>c.value.includes('password')),false);assert.equal(contacts.some(c=>c.value.includes('guessed')),false);assert.equal(contacts.some(c=>c.kind==='phone'||c.kind==='whatsapp'),false);
});
test('phone extraction needs explicit international number and contact context; invalid Telegram paths stay out',()=>{
  assert.equal(extractContacts(job(1,{description:'Experience 2020-2026\nSalary 40000-50000\n+971 50 123 45 67'})).length,0);
  const contacts=extractContacts(job(1,{description:'Contact: +971 50 123 45 67\nApply: https://t.me/example_jobs/123\nApply: https://t.me/+invite\nApply: https://wa.me/971501234567'}));
  assert.equal(contacts.filter(c=>c.kind==='telegram').length,0);assert.equal(contacts.filter(c=>c.kind==='phone').length,1);assert.equal(contacts.filter(c=>c.kind==='whatsapp').length,1);
});
test('contacts list is bounded and old profile/CV contacts never participate',()=>{const contacts=extractContacts({company:'Example',description:Array.from({length:20},(_,i)=>'Send CV: hr'+i+'@example.test').join('\n'),email:'private@example.test'});assert.equal(contacts.length,8);assert.equal(contacts.some(c=>c.value==='private@example.test'),false);});
async function setup(){const f=fixture();await f.upload([job(1,{description})]);const response=await f.api('applications',{id:crypto.randomUUID(),jobId:1,role:'Chef de partie'});assert.equal(response.status,200);return{...f,application:(await response.json()).application};}
test('owner-only contacts API needs Telegram and never calls AI or Telegram',async()=>{const f=await setup(),path='applications/'+f.application.id+'/contacts';const r=await f.api(path);assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);const value=await r.json();assert.equal(value.contacts.length,4);assert.equal(value.fromSnapshot,false);assert.equal((await f.api(path,undefined,10002)).status,404);assert.equal((await f.worker.fetch(new Request(origin+'/api/'+path),f.env)).status,401);assert.equal((await f.api(path,{})).status,404);assert.equal(f.calls.length,0);});
test('new snapshots retain literal contacts after vacancy removal; current source always wins',async()=>{const f=await setup(),path='applications/'+f.application.id+'/contacts';await f.upload([job(1,{description:'Chef de partie\nSend CV: updated@example.test'})]);const current=await(await f.api(path)).json();assert.equal(current.contacts[0].value,'updated@example.test');assert.equal(current.fromSnapshot,false);await f.upload([]);const stored=await(await f.api(path)).json();assert.equal(stored.fromSnapshot,true);assert.equal(stored.sourceAvailable,false);assert.equal(stored.contacts[0].value,'careers@example.test');assert.equal((await(await f.api('applications/'+f.application.id)).json()).application.revision,1);});
test('legacy snapshot without contacts remains readable after source removal',async()=>{const f=await setup();f.db.prepare('UPDATE job_applications SET snapshot=?').run(JSON.stringify({id:1,title:'Chef',company:'Example',sourceUrl:'https://t.me/example/1'}));await f.upload([]);const value=await(await f.api('applications/'+f.application.id+'/contacts')).json();assert.deepEqual(value.contacts,[]);assert.equal(value.fromSnapshot,true);});
