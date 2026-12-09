import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,job} from './fixture.mjs';
import {sourceByKey,parseManifest,normalizeWebJob,webId,safeJobURL} from './web-sources.mjs';
import {smartJobURL,validateSmartPage} from './web-smart.mjs';
import {acceptManifest,storeWebJob,runWebImport} from './web-import.mjs';
import {extractContacts} from './contacts.mjs';
const source=sourceByKey('accorhotel'),time=Date.now();
const row=(id='744000159083734',extra={})=>({id,name:'Commis Chef',company:{identifier:'AccorHotel'},location:{country:'ae',city:'Dubai',fullLocation:'Dubai, United Arab Emirates'},releasedDate:new Date(time-86400000).toISOString(),visibility:'PUBLIC',active:true,postingUrl:'https://jobs.smartrecruiters.com/AccorHotel/'+id+'-commis-chef',jobAd:{sections:{jobDescription:{text:'<p>Prepare food in our Dubai hotel kitchen.</p>'},qualifications:{text:'<p>Food safety and kitchen experience.</p>'}}},...extra});
const manifest=content=>({totalFound:content.length,content});

test('SmartRecruiters country, identity, URL and public description are validated',()=>{
 const value=row(),listing=parseManifest(manifest([value]),source,time)[0],result=normalizeWebJob(value,source,time);
 assert.equal(listing.id,value.id);assert.equal(result.web.provider,'smartrecruiters');assert.equal(result.publishedAt,value.releasedDate);assert.equal(result.salaryMin,null);assert.ok(result.description.includes('Food safety'));assert.ok(!result.description.includes('<p>'));
 assert.equal(extractContacts(result)[0].evidenceType,'employer_url');
 assert.deepEqual(parseManifest(manifest([row(undefined,{location:{country:'gb',city:'Dubai'}})]),source,time),[]);
 assert.throws(()=>normalizeWebJob(row(undefined,{company:{identifier:'Other'}}),source,time));
 for(const url of ['https://evil.test/AccorHotel/'+value.id,'https://jobs.smartrecruiters.com/Other/'+value.id,'https://jobs.smartrecruiters.com/AccorHotel/'+value.id+'/evil','http://jobs.smartrecruiters.com/AccorHotel/'+value.id])assert.equal(smartJobURL(url,source,value.id),null);
 assert.notEqual(webId(source,value.id),webId(source,'744000159083735'));assert.ok(webId(source,value.id)>1e12);
 assert.equal(safeJobURL('https://job-boards.eu.greenhouse.io/tamara/jobs/123',sourceByKey('tamara'),123),'https://job-boards.eu.greenhouse.io/tamara/jobs/123');
});

test('large manifests use a bounded statement batch and preserve Telegram imports',async()=>{
 const f=fixture();await f.upload([job()]);const rows=Array.from({length:418},(_,i)=>row(String(744000159000000+i)));
 const batches=[],db={...f.env.JOBS,batch:async statements=>{batches.push(statements.length);return f.env.JOBS.batch(statements);}};
 await acceptManifest(db,source.key,manifest(rows),time);assert.ok(Math.max(...batches)<=10);
 const listing=parseManifest(manifest([rows[0]]),source,time)[0];await storeWebJob(db,source,listing,rows[0],time);
 assert.equal((await(await f.api('jobs?source=web&scope=all')).json()).total,1);assert.equal((await(await f.api('jobs?source=telegram&scope=all')).json()).total,1);
 const id=webId(source,rows[0].id);await f.upload([job(2)]);assert.equal((await f.api('job/'+id)).status,200);assert.equal(extractContacts((await(await f.api('job/'+id)).json()))[0].kind,'link');
 await acceptManifest(db,source.key,manifest(rows),time+1000);assert.equal(f.db.prepare('SELECT first_seen FROM job_web_items WHERE id=?').get(id).first_seen,time);
});

test('paged lists never close jobs until a complete validated scan; changing totals preserve data',async()=>{
 const f=fixture();await f.upload([job()]);f.db.exec("UPDATE job_web_sources SET enabled=CASE WHEN key='accorhotel' THEN 1 ELSE 0 END");
 const old=row(),listing=parseManifest(manifest([old]),source,time)[0];await acceptManifest(f.env.JOBS,source.key,manifest([old]),time);await storeWebJob(f.env.JOBS,source,listing,old,time);
 f.db.exec("UPDATE job_web_sources SET next_check=0 WHERE key='accorhotel'");
 const page=Array.from({length:100},(_,i)=>row(String(744000158000000+i)));
 let calls=0;let result=await runWebImport(f.env,{now:()=>time+1000,fetcher:async url=>{calls++;assert.ok(url.endsWith('offset=0'));return Response.json({offset:0,limit:100,totalFound:101,content:page});}});
 assert.equal(result.state,'board_page');assert.equal(calls,1);assert.equal(f.db.prepare('SELECT missing_scans FROM job_web_items WHERE id=?').get(webId(source,old.id)).missing_scans,0);
 result=await runWebImport(f.env,{now:()=>time+2000,fetcher:async url=>{assert.ok(url.endsWith('offset=100'));return Response.json({offset:100,limit:100,totalFound:101,content:[row('744000158000100')]});}});
 assert.equal(result.state,'board_ok');assert.equal(f.db.prepare('SELECT missing_scans FROM job_web_items WHERE id=?').get(webId(source,old.id)).missing_scans,1);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM job_web_scans').get().n,0);
 assert.throws(()=>validateSmartPage({offset:0,limit:100,totalFound:101,content:[]},source,0));
 f.db.exec("UPDATE job_web_sources SET next_check=0 WHERE key='accorhotel'");
 await runWebImport(f.env,{now:()=>time+3000,fetcher:async()=>Response.json({offset:0,limit:100,totalFound:101,content:page})});
 result=await runWebImport(f.env,{now:()=>time+4000,fetcher:async()=>Response.json({offset:100,limit:100,totalFound:102,content:[row('744000158000100'),row('744000158000101')]})});
 assert.equal(result.state,'board_error');assert.equal((await f.api('job/'+webId(source,old.id))).status,200);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM job_web_scans').get().n,0);
});

test('explicit employer closure archives a saved job without deleting its snapshot',async()=>{
 const f=fixture();await f.upload([job()]);const value=row(),listing=parseManifest(manifest([value]),source,time)[0];
 await acceptManifest(f.env.JOBS,source.key,manifest([value]),time);await storeWebJob(f.env.JOBS,source,listing,value,time);
 const id=webId(source,value.id);await f.api('saved',{id,saved:true});
 const result=await storeWebJob(f.env.JOBS,source,listing,{...value,active:false},time+1000);
 assert.equal(result.closed,true);const detail=await(await f.api('job/'+id)).json();assert.equal(detail.web.closed,true);assert.equal(detail.catalog.archived,true);assert.ok(detail.description.includes('hotel kitchen'));
 assert.equal((await(await f.api('jobs?source=web')).json()).total,0);
 assert.ok(f.db.prepare('SELECT COUNT(*) n FROM job_saved WHERE job_id=?').get(id).n>0);
});

test('a reserved ID collision fails rather than replacing a different external job',async()=>{
 const f=fixture();await f.upload([job()]);const value=row(),id=webId(source,value.id);
 f.db.prepare("INSERT INTO job_web_items(id,source_key,remote_id,listing,listing_version,first_seen) VALUES(?,?,?,?,?,?)").run(id,source.key,'different-remote-id','{}','original',time);
 await assert.rejects(acceptManifest(f.env.JOBS,source.key,manifest([value]),time));
 assert.equal(f.db.prepare('SELECT remote_id FROM job_web_items WHERE id=?').get(id).remote_id,'different-remote-id');
});
