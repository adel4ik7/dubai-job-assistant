import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import{DatabaseSync}from'node:sqlite';
import {storePosts,processOne,dailyRun,DAILY_CAP,DAILY_NEURON_BUDGET,safePhoto,checkExtraction,PUBLIC_SOURCES,RUN_LEASE_MS,RUN_MAX_ATTEMPTS,RUN_CALL_LIMIT} from './pipeline.mjs';
function fixture(){const sqlite=new DatabaseSync(':memory:');sqlite.exec(fs.readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));const prepare=(sql,params=[])=>({bind(...values){return prepare(sql,values)},async first(){return sqlite.prepare(sql).get(...params)??null},async all(){return{results:sqlite.prepare(sql).all(...params)}},async run(){const r=sqlite.prepare(sql).run(...params);return{meta:{changes:Number(r.changes)}}}});return{sqlite,db:{prepare}};}
const postDate=new Date(Date.now()-86400000).toISOString();
const post=(id,text='Hiring Chef at Example Hotel in Dubai. Apply to jobs@example.com. Full time kitchen role, immediate joining.',images=[])=>({source:'dubaiprofi',id,text,images,publishedAt:postDate});
const output={documentType:'vacancy',company:{name:'Example Hotel',evidence:'Example Hotel'},location:{name:'Dubai',evidence:'Dubai'},positions:[{title:'Chef',evidence:'Chef',salaryText:null,requirements:[]}],emails:['jobs@example.com'],phones:[],warnings:[]};
const model=(calls,fail=false)=>({async run(){calls.push(1);if(fail)throw Error('synthetic');return{response:output,usage:{prompt_tokens:50,completion_tokens:50}}}});
test('unchanged public posts preserve review state and result',async()=>{const{db,sqlite}=fixture();await storePosts(db,[post(1)]);sqlite.exec("UPDATE job_cloud_pilot_posts SET state='review',result_key='old'");await storePosts(db,[post(1)]);assert.equal(sqlite.prepare('SELECT state FROM job_cloud_pilot_posts').get().state,'review');await storePosts(db,[post(1,post(1).text+' Changed')]);assert.equal(sqlite.prepare('SELECT state FROM job_cloud_pilot_posts').get().state,'pending');sqlite.close();});
test('same text at another source post goes to duplicate review without another model call',async()=>{const{db,sqlite}=fixture(),calls=[];await storePosts(db,[post(1),post(2)]);const env={JOBS:db,AI:model(calls)};assert.equal((await processOne(env)).state,'review');assert.equal((await processOne(env)).state,'duplicate_review');assert.equal(calls.length,1);sqlite.close();});
test('parallel requests cannot exceed the persisted daily call cap',async()=>{const{db,sqlite}=fixture(),calls=[];await storePosts(db,Array.from({length:60},(_,n)=>post(n+1,post(1).text+' Reference '+n)));const result=await Promise.all(Array.from({length:60},()=>processOne({JOBS:db,AI:model(calls)})));assert(calls.length<=DAILY_CAP);assert(calls.length<=DAILY_NEURON_BUDGET/400);assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM job_cloud_pilot_ai').get().n,calls.length);assert(result.some(r=>r.state==='daily_limit'));sqlite.close();});
test('one failed model call retains its reservation and allows other posts until a second failure',async()=>{
 const{db,sqlite}=fixture(),calls=[];
 await storePosts(db,[post(1),post(2,post(1).text+' Other'),post(3,post(1).text+' Third')]);
 const env={JOBS:db,AI:model(calls,true)};
 assert.equal((await processOne(env)).state,'model_error');
 assert.equal((await processOne(env)).state,'model_error');
 assert.equal((await processOne(env)).state,'daily_limit');
 assert.equal(calls.length,2);
 assert.deepEqual(sqlite.prepare('SELECT usage FROM job_cloud_pilot_ai').all().map(row=>JSON.parse(row.usage).reservedNeurons),[400,400]);
 sqlite.close();
});
test('all album photos are passed together and later repeats reuse cached extraction',async()=>{const{db,sqlite}=fixture(),calls=[];await storePosts(db,[post(1,'',['https://cdn1.telesco.pe/file/one','https://cdn1.telesco.pe/file/two'])]);const env={JOBS:db,AI:{async run(model,payload){calls.push(payload);return{response:output,usage:{prompt_tokens:200,completion_tokens:50}};}}},fetcher=async()=>new Response(new Uint8Array([255,216,255,1]),{headers:{'Content-Type':'image/jpeg'}});const first=await processOne(env,{fetcher});assert.equal(first.state,'review');assert(first.requiresVisualReview);assert.equal(calls[0].messages[1].content.filter(v=>v.type==='image_url').length,2);sqlite.exec("UPDATE job_cloud_pilot_posts SET state='pending'");assert.equal((await processOne(env,{fetcher})).state,'cache_hit');assert.equal(calls.length,1);sqlite.close();});
test('one missing album image prevents partial extraction and spends no model call',async()=>{const{db,sqlite}=fixture(),calls=[];await storePosts(db,[post(1,'',['https://cdn1.telesco.pe/file/one','https://cdn1.telesco.pe/file/two'])]);let n=0;const r=await processOne({JOBS:db,AI:model(calls)},{fetcher:async()=>++n===1?new Response(new Uint8Array([255,216]),{headers:{'Content-Type':'image/jpeg'}}):new Response('',{status:404})});assert.equal(r.state,'source_error');assert.equal(calls.length,0);sqlite.close();});
test('persisted fifty-attempt cap is enforced independently of estimated neuron usage',async()=>{const{db,sqlite}=fixture(),calls=[];for(let i=0;i<DAILY_CAP-1;i++)sqlite.prepare("INSERT INTO job_cloud_pilot_ai(cache_key,day,state,started_at,image_hash,usage) VALUES(?,?,'complete',0,'',?)").run('previous'+i,new Date().toISOString().slice(0,10),JSON.stringify({estimatedNeurons:1}));await storePosts(db,[post(1),post(2,post(1).text+' second')]);const env={JOBS:db,AI:model(calls)};assert.equal((await processOne(env)).state,'review');assert.equal((await processOne(env)).state,'daily_limit');assert.equal(calls.length,1);sqlite.close();});
test('measured daily usage stops further calls before count cap',async()=>{const{db,sqlite}=fixture(),calls=[];sqlite.prepare("INSERT INTO job_cloud_pilot_ai(cache_key,day,state,started_at,image_hash,usage) VALUES('previous',?,'complete',0,'',?)").run(new Date().toISOString().slice(0,10),JSON.stringify({estimatedNeurons:DAILY_NEURON_BUDGET-100}));await storePosts(db,[post(1)]);assert.equal((await processOne({JOBS:db,AI:model(calls)})).state,'daily_limit');assert.equal(calls.length,0);sqlite.close();});

test('photo requests cannot reach arbitrary hosts or embedded credentials',()=>{assert(safePhoto('https://cdn4.telesco.pe/file/test'));for(const u of ['http://cdn4.telesco.pe/file/test','https://evil.example/file/test','https://user:pw@cdn4.telesco.pe/file/test','https://cdn4.telesco.pe:4430/file/test'])assert.equal(safePhoto(u),false);});
test('invented text evidence and non-vacancy documents fail checks',()=>{assert.equal(checkExtraction(output,post(1).text,false).ok,true);assert.equal(checkExtraction({...output,documentType:'advertisement'},post(1).text,false).ok,false);assert.equal(checkExtraction({...output,company:{name:'Invented',evidence:'Invented'}},post(1).text,false).ok,false);assert.equal(checkExtraction(output,post(1).text,true).requiresVisualReview,true);});
test('daily invocation is idempotent and never writes to live jobs',async()=>{const{db,sqlite}=fixture();sqlite.exec('CREATE TABLE jobs(id INTEGER);INSERT INTO jobs VALUES(99)');const calls=[];const env={JOBS:db,PILOT_KEY:'synthetic-test',SELF:{async fetch(url){calls.push(url);return Response.json(url.endsWith('/step')?{state:'idle'}:{state:'collected'});}}};assert.equal((await dailyRun(env)).state,'completed');assert.equal((await dailyRun(env)).state,'already_started');assert.equal(sqlite.prepare('SELECT id FROM jobs').get().id,99);assert.equal(calls.length,9);sqlite.close();});
test('a failed source result cannot stop the other sources or AI queue',async()=>{const{db,sqlite}=fixture();let calls=0;const env={JOBS:db,PILOT_KEY:'synthetic-test',SELF:{async fetch(url){calls++;return Response.json(calls===1?{state:'source_error'}:url.endsWith('/step')?{state:'idle'}:{state:'collected'});}}};const r=await dailyRun(env);assert.equal(r.state,'run_error');assert.equal(r.steps[0].state,'source_error');assert.equal(calls,9);sqlite.close();});

const RUN_DAY=Date.parse('2026-12-31T05:00:00Z');
const makeRun=(db,handler,publisher)=>({JOBS:db,PILOT_KEY:'synthetic-test',SELF:{fetch:async(url,options)=>handler(new URL(url).pathname,JSON.parse(options.body))},...(publisher?{PUBLISHER:{run:publisher}}:{})});
const okStep=path=>Response.json({state:path==='/step'?'idle':'collected'});
test('503 on a single source preserves other sources and retries only incomplete work',async()=>{
 const{db,sqlite}=fixture(),calls=[];let fails=true,published=0;
 const env=makeRun(db,async(path,body)=>{calls.push([path,body.source]);if(fails&&body.source===PUBLIC_SOURCES[1])return new Response('synthetic secret not persisted',{status:503});return okStep(path);},async()=>{published++;return{state:'completed',published:1};});
 const first=await dailyRun(env,RUN_DAY);assert.equal(first.state,'run_error');assert.equal(first.error.code,'sources_incomplete');assert.equal(published,0);
 assert.equal(first.steps.find(v=>v.source===PUBLIC_SOURCES[1]).code,'step_http_503');
 assert.equal(calls.length,9);assert(!sqlite.prepare('SELECT result FROM job_cloud_pilot_runs').get().result.includes('synthetic secret'));
 fails=false;calls.length=0;
 const resumed=await dailyRun(env,RUN_DAY+20*60_000);assert.equal(resumed.state,'completed');assert.deepEqual(calls,[['/collect',PUBLIC_SOURCES[1]],['/step',undefined]]);assert.equal(published,1);
 assert.equal((await dailyRun(env,RUN_DAY+40*60_000)).state,'already_started');assert.equal(published,1);sqlite.close();
});
test('preflight failure releases the run and same-day retry completes',async()=>{
 const{db,sqlite}=fixture();let fail=true;
 const broken={prepare(sql){if(fail&&sql.startsWith('UPDATE job_cloud_pilot_posts')){fail=false;throw Error('private storage error');}return db.prepare(sql);}};
 const env=makeRun(broken,async path=>okStep(path));const first=await dailyRun(env,RUN_DAY);
 assert.equal(first.state,'run_error');assert.equal(first.error.stage,'preflight');assert.equal(sqlite.prepare('SELECT state FROM job_cloud_pilot_runs').get().state,'error');
 assert(!sqlite.prepare('SELECT result FROM job_cloud_pilot_runs').get().result.includes('private storage error'));
 assert.equal((await dailyRun(env,RUN_DAY+60_000)).state,'completed');sqlite.close();
});
test('active lease blocks concurrency; expired lease cannot renew after takeover',async()=>{
 const{db,sqlite}=fixture();let wall=RUN_DAY,release,entered;const gate=new Promise(r=>release=r),ready=new Promise(r=>entered=r);
 let oldCalls=0,published=0;
 const old=makeRun(db,async path=>{oldCalls++;entered();await gate;return okStep(path);},async()=>{published++;return{state:'completed',published:1};});
 const running=dailyRun(old,RUN_DAY,{clock:()=>wall});await ready;
 const fresh=makeRun(db,async path=>okStep(path),async()=>{published++;return{state:'completed',published:1};});
 assert.equal((await dailyRun(fresh,RUN_DAY,{clock:()=>wall})).state,'already_started');
 wall+=RUN_LEASE_MS+1;
 assert.equal((await dailyRun(fresh,RUN_DAY,{clock:()=>wall})).state,'completed');
 release();assert.equal((await running).state,'lease_lost');assert.equal(oldCalls,1);assert.equal(published,1);
 assert.equal(sqlite.prepare('SELECT state FROM job_cloud_pilot_runs').get().state,'complete');sqlite.close();
});
test('lost publisher acknowledgment is not replayed',async()=>{
 const{db,sqlite}=fixture();let published=0;
 const env=makeRun(db,async path=>okStep(path),async()=>{published++;throw Error('uncertain after write');});
 assert.equal((await dailyRun(env,RUN_DAY)).state,'publication_uncertain');
 assert.equal(sqlite.prepare('SELECT state FROM job_cloud_pilot_runs').get().state,'needs_review');
 assert.equal((await dailyRun(env,RUN_DAY+20*60_000)).state,'already_started');assert.equal(published,1);sqlite.close();
});
test('crash during publisher leaves persisted intent and expired lease cannot replay it',async()=>{
 const{db,sqlite}=fixture(),wall=RUN_DAY;let release,entered,published=0;
 const gate=new Promise(r=>release=r),ready=new Promise(r=>entered=r);
 const env=makeRun(db,async path=>okStep(path),async()=>{published++;entered();await gate;return{state:'completed',published:1};});
 const pending=dailyRun(env,RUN_DAY,{clock:()=>wall});await ready;
 assert.equal((await dailyRun(env,RUN_DAY,{clock:()=>wall+RUN_LEASE_MS+1})).state,'publication_uncertain');
 release();assert.equal((await pending).state,'lease_lost');assert.equal(published,1);assert.equal(sqlite.prepare('SELECT state FROM job_cloud_pilot_runs').get().state,'needs_review');sqlite.close();
});
test('persistent source errors stop after bounded attempts and publish available results once',async()=>{
 const{db,sqlite}=fixture();let published=0,collected=0;
 const env=makeRun(db,async(path,body)=>{if(path==='/collect')collected++;return body.source===PUBLIC_SOURCES[0]?Response.json({state:'source_error'}):okStep(path);},async()=>{published++;return{state:'completed',published:0};});
 for(let i=0;i<RUN_MAX_ATTEMPTS-1;i++)assert.equal((await dailyRun(env,RUN_DAY+i*20*60_000)).state,'run_error');
 const last=await dailyRun(env,RUN_DAY+60*60_000);assert.equal(last.state,'completed_partial');assert.deepEqual(last.missingSources,[PUBLIC_SOURCES[0]]);assert.equal(collected,PUBLIC_SOURCES.length+RUN_MAX_ATTEMPTS-1);
 assert.equal((await dailyRun(env,RUN_DAY+80*60_000)).state,'already_started');assert.equal(published,1);sqlite.close();
});
test('continuation backlog obeys per-invocation call budget without marking source complete',async()=>{
 const{db,sqlite}=fixture();let calls=0;
 const env=makeRun(db,async(path)=>{calls++;return path==='/collect'?Response.json({state:'page_limit',continuationSaved:true}):okStep(path);});
 const r=await dailyRun(env,RUN_DAY);assert.equal(r.state,'run_error');assert.equal(r.error.code,'work_budget');assert.equal(calls,RUN_CALL_LIMIT);
 assert.deepEqual(JSON.parse(sqlite.prepare('SELECT result FROM job_cloud_pilot_runs').get().result).completedSources,[]);sqlite.close();
});
test('legacy running row is reclaimable after lease age and completed row is never replayed',async()=>{
 const{db,sqlite}=fixture();sqlite.prepare("INSERT INTO job_cloud_pilot_runs(day,started_at,state) VALUES(?,?,'running')").run('2026-12-31',RUN_DAY);
 const env=makeRun(db,async path=>okStep(path));
 assert.equal((await dailyRun(env,RUN_DAY,{clock:()=>RUN_DAY+1})).state,'already_started');
 assert.equal((await dailyRun(env,RUN_DAY,{clock:()=>RUN_DAY+RUN_LEASE_MS+1})).state,'completed');
 assert.equal((await dailyRun(env,RUN_DAY,{clock:()=>RUN_DAY+2*RUN_LEASE_MS})).state,'already_started');sqlite.close();
});
test('AI transport failure preserves reserved step and resumes without repeating collected sources',async()=>{
 const{db,sqlite}=fixture();let fail=true,published=0,calls=[];
 const env=makeRun(db,async(path,body)=>{calls.push(path);if(path==='/step'&&fail){fail=false;return new Response('',{status:503});}return okStep(path);},async()=>{published++;return{state:'completed',published:0};});
 const first=await dailyRun(env,RUN_DAY);assert.equal(first.state,'run_error');assert.equal(first.error.stage,'process');assert.equal(first.error.code,'step_http_503');
 assert.equal(JSON.parse(sqlite.prepare('SELECT result FROM job_cloud_pilot_runs').get().result).aiSteps,1);
 calls=[];assert.equal((await dailyRun(env,RUN_DAY+20*60_000)).state,'completed');assert.deepEqual(calls,['/step']);assert.equal(published,1);sqlite.close();
});

test('expired final-attempt claim is closed without replay, including uncertain publication',async()=>{
 for(const publishing of [false,true]){
  const{db,sqlite}=fixture();
  const stored={version:1,attempt:RUN_MAX_ATTEMPTS,leaseUntil:RUN_DAY,completedSources:[],steps:[],publicationStarted:publishing};
  sqlite.prepare("INSERT INTO job_cloud_pilot_runs(day,started_at,state,result) VALUES(?,?,'running',?)").run('2026-12-31',RUN_DAY,JSON.stringify(stored));
  const env=makeRun(db,async()=>{assert.fail('unexpected call');},async()=>{assert.fail('unexpected publication');});
  const r=await dailyRun(env,RUN_DAY,{clock:()=>RUN_DAY+1});
  assert.equal(r.state,publishing?'publication_uncertain':'run_error');
  assert.equal(sqlite.prepare('SELECT state FROM job_cloud_pilot_runs').get().state,publishing?'needs_review':'error');sqlite.close();
 }
});
