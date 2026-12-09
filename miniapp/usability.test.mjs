import test from 'node:test';
import assert from 'node:assert/strict';
import {reviewFixture,seedReview,decisionBody} from './review-fixture.mjs';
import {job} from './fixture.mjs';

test('feed keeps a negative quote whole and omits role-specific and continued clauses',async()=>{
 const f=reviewFixture();
 await f.upload([
  job(1,{originalText:'Visa not provided.\nNo accommodation provided.'}),
  job(2,{originalText:'Hiring Waiter / Chef\nWaiter: accommodation provided\nChef: own visa required'}),
  job(3,{originalText:'Visa: sponsored\nonly for managers.'})
 ]);
 const {items}=await (await f.api('jobs')).json();
 assert.deepEqual(items.find(item=>item.id===1).conditionPreview.map(row=>row.quote),['Visa not provided.','No accommodation provided.']);
 for(const id of [2,3])assert.deepEqual(items.find(item=>item.id===id).conditionPreview,[]);
 f.db.close();
});

test('approved photo snapshots stay tied to the published card after Telegram changes',async()=>{
 const old='https://cdn1.telesco.pe/file/approved';
 const f=reviewFixture({loadOriginal:async()=>({status:'unavailable',images:[]})});
 f.env.TELEGRAM_READER={check:async()=>({state:'checked',available:true})};
 const p=seedReview(f,{source:'job_in_dubai',images:[old]});
 await f.upload([job()]);
 const request=await decisionBody(f,p);
 request.fields.positions=Array.from({length:20},(_,i)=>'Role '+i);
 request.fields.roleNotes=request.fields.positions.map(title=>({title,text:'Условия '.repeat(70).trim()}));
 request.fields.description='Подробности '.repeat(800).trim();
 assert(Buffer.byteLength(JSON.stringify(request))>32000);
 const approved=await f.api(p.path,request);assert.equal(approved.status,200,await approved.clone().text());
 const {jobId}=await approved.json();
 f.db.prepare('UPDATE job_cloud_pilot_posts SET images=?,fingerprint=? WHERE source=? AND message_id=?').run(JSON.stringify(['https://cdn1.telesco.pe/file/edited']),'c'.repeat(64),p.source,p.id);
 for(const suffix of ['', '?copy=1']){
  const photos=await (await f.api('job/'+jobId+'/original'+suffix)).json();
  assert.equal(photos.savedCopy,true);assert.deepEqual(photos.images,[old]);
 }
 const detail=await (await f.api('job/'+jobId)).json();
 assert.equal(detail.roleNotes.length,20);assert.equal(detail.sourcePhotos,undefined);
 f.db.close();
});
