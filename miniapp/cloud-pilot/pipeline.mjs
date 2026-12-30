import {MODEL,VERSION,hash,payload,parseResponse,validate,usageCost,SCHEMA,SYSTEM} from '../ai-extraction.mjs';
import {safeSourcePhoto} from '../source-photo.mjs';
import {contentIdentity,isPromotion,QUALITY_VERSION} from '../quality-core.mjs';
import {digest} from '../match-core.mjs';
import {QUALITY_JOIN,DUPLICATE_EXISTS} from '../quality-sql.mjs';
export const DAILY_CAP=50,DAILY_NEURON_BUDGET=4000,PIPELINE_VERSION=VERSION+'-cloud-album-v2';
export const PUBLIC_SOURCES=['jobs_in_dubai','mnogovacansii','dubaiprofi','job_in_dubai','dubai_job_uae','jobking_org','dubai_jobs_uae','dubaiworkfood_beverage'];
export function safePhoto(value){return !!safeSourcePhoto(value);}
export function extractionRequest(text,image){const p=payload(text,image),schema=structuredClone(SCHEMA);schema.properties.documentType={type:'string',enum:['vacancy','advertisement','other','uncertain']};schema.required.push('documentType');p.response_format.json_schema.schema=schema;p.messages[0].content=SYSTEM+' Also classify documentType. A channel directory, course advert, job seeker CV or promotional message is not a vacancy. If hiring intent is unclear choose uncertain.';return p;}
export function checkExtraction(parsed,text,image){if(!parsed||!['vacancy','advertisement','other','uncertain'].includes(parsed.documentType))return{ok:false,issues:['document_type_invalid'],requiresVisualReview:!!image};const{documentType,...facts}=parsed,check=validate(facts,text,!!image);if(documentType!=='vacancy')check.issues.push('not_a_confirmed_vacancy');if(!facts.positions?.length)check.issues.push('no_positions');if(facts.warnings?.length)check.issues.push('model_warning');check.ok=check.issues.length===0;return check;}
export function resultKey(text,imageHash){return hash(JSON.stringify({model:MODEL,version:PIPELINE_VERSION,text,imageHash}));}
export async function storePosts(db,posts,time=Date.now()){
 const rows=posts.map(p=>({...p,fingerprint:hash(JSON.stringify({version:1,text:p.text,publishedAt:p.publishedAt,images:p.images})),images:JSON.stringify(p.images)}));
 const r=await db.prepare(`INSERT INTO job_cloud_pilot_posts(source,message_id,fingerprint,published_at,caption,images,collected_at)
 SELECT json_extract(value,'$.source'),json_extract(value,'$.id'),json_extract(value,'$.fingerprint'),json_extract(value,'$.publishedAt'),json_extract(value,'$.text'),json_extract(value,'$.images'),? FROM json_each(?) WHERE 1=1
 ON CONFLICT(source,message_id) DO UPDATE SET fingerprint=excluded.fingerprint,published_at=excluded.published_at,caption=excluded.caption,images=excluded.images,collected_at=excluded.collected_at,state='pending',result_key=NULL WHERE job_cloud_pilot_posts.fingerprint!=excluded.fingerprint`).bind(time,JSON.stringify(rows)).run();
 const metadata=await Promise.all(rows.map(async p=>{const identity=contentIdentity({...p,images:JSON.parse(p.images)});return{source:p.source,id:p.id,fingerprint:p.fingerprint,contentKey:identity?await digest(identity):'',promotion:Number(isPromotion({...p,images:JSON.parse(p.images)})),version:QUALITY_VERSION};}));
 await db.prepare(`INSERT INTO job_cloud_pilot_quality SELECT json_extract(value,'$.source'),json_extract(value,'$.id'),json_extract(value,'$.fingerprint'),json_extract(value,'$.contentKey'),json_extract(value,'$.promotion'),json_extract(value,'$.version') FROM json_each(?) WHERE EXISTS(SELECT 1 FROM job_cloud_pilot_posts p WHERE p.source=json_extract(value,'$.source') AND p.message_id=json_extract(value,'$.id') AND p.fingerprint=json_extract(value,'$.fingerprint')) ON CONFLICT(source,message_id) DO UPDATE SET fingerprint=excluded.fingerprint,content_key=excluded.content_key,promotion=excluded.promotion,version=excluded.version WHERE job_cloud_pilot_quality.fingerprint!=excluded.fingerprint OR job_cloud_pilot_quality.version!=excluded.version OR job_cloud_pilot_quality.content_key!=excluded.content_key OR job_cloud_pilot_quality.promotion!=excluded.promotion`).bind(JSON.stringify(metadata)).run();
 return{received:rows.length,changed:r.meta?.changes??null};
}
async function boundedImage(url,fetcher=fetch){if(!safePhoto(url))throw Error('image_url');const r=await fetcher(url,{redirect:'manual',signal:AbortSignal.timeout(12000)});if(!r.ok||!/^image\/(jpeg|png)(?:;|$)/i.test(r.headers.get('content-type')||'')||Number(r.headers.get('content-length')||0)>900000)throw Error('image_unavailable');const reader=r.body.getReader(),parts=[];let size=0;try{for(;;){const v=await reader.read();if(v.done)break;size+=v.value.length;if(size>900000)throw Error('image_size');parts.push(v.value);}}finally{await reader.cancel().catch(()=>{});}const data=new Uint8Array(size);let at=0;for(const p of parts){data.set(p,at);at+=p.length;}return data;}
export async function triagePending(db,time=Date.now()){
 const cutoff=new Date(time-30*86400000).toISOString();
 const stale=await db.prepare("UPDATE job_cloud_pilot_posts SET state='stale_review' WHERE state='pending' AND julianday(published_at)<julianday(?)").bind(cutoff).run();
 const promotion=await db.prepare("UPDATE job_cloud_pilot_posts SET state='promotion_review' WHERE state='pending' AND EXISTS(SELECT 1 FROM job_cloud_pilot_quality q WHERE q.source=job_cloud_pilot_posts.source AND q.message_id=job_cloud_pilot_posts.message_id AND q.fingerprint=job_cloud_pilot_posts.fingerprint AND q.version=1 AND q.promotion=1)").run();
 const duplicates=await db.prepare("UPDATE job_cloud_pilot_posts SET state='duplicate_review' WHERE state='pending' AND (source,message_id) IN(SELECT p.source,p.message_id FROM job_cloud_pilot_posts p"+QUALITY_JOIN+" WHERE p.state='pending' AND "+DUPLICATE_EXISTS+")").run();
 return{stale:stale.meta?.changes??null,promotions:promotion.meta?.changes??null,duplicates:duplicates.meta?.changes??null};
}
export async function processOne(env,{fetcher=fetch,time=Date.now(),source=null,id=null}={}){
 const db=env.JOBS,day=new Date(time).toISOString().slice(0,10);
 if(source!==null&&(!PUBLIC_SOURCES.includes(source)||!Number.isSafeInteger(id)||id<1))throw Error('input');
 const selected=await db.prepare("UPDATE job_cloud_pilot_posts SET state='processing' WHERE (source,message_id)=(SELECT source,message_id FROM job_cloud_pilot_posts WHERE state='pending'"+(source?' AND source=? AND message_id=?':'')+" ORDER BY published_at DESC,source,message_id LIMIT 1) AND state='pending' RETURNING *").bind(...(source?[source,id]:[])).first();
 if(!selected)return{state:'idle'};
 const set=async(state,key=null)=>db.prepare('UPDATE job_cloud_pilot_posts SET state=?,result_key=? WHERE source=? AND message_id=?').bind(state,key,selected.source,selected.message_id).run();
 if(Date.parse(selected.published_at)<time-30*86400000){await set('stale_review');return{state:'stale_review',modelCalled:false};}
 if(isPromotion({caption:selected.caption,images:JSON.parse(selected.images)})){await set('promotion_review');return{state:'promotion_review',modelCalled:false};}
 const duplicate=await db.prepare('SELECT 1 present FROM job_cloud_pilot_posts p'+QUALITY_JOIN+' WHERE p.source=? AND p.message_id=? AND '+DUPLICATE_EXISTS).bind(selected.source,selected.message_id).first();if(duplicate){await set('duplicate_review');return{state:'duplicate_review',modelCalled:false};}
 const images=JSON.parse(selected.images),text=selected.caption.slice(0,8000);
 if(images.length>10){await set('multi_image_review');return{state:'multi_image_review',modelCalled:false};}
 if(!images.length&&text.trim().length<60){await set('insufficient_content');return{state:'insufficient_content'};}
 let image=null,key=null;
 try{
  if(images.length){image=[];for(const url of images)image.push(await boundedImage(url,(url,options)=>url.startsWith('https://dubai-job-cloud-pilot.adel4ik1926.workers.dev/media/')&&env.SELF?env.SELF.fetch(url,options):fetcher(url,options)));}
  const imageHash=image?hash(JSON.stringify(image.map(photo=>hash(photo)))):'';key=resultKey(text,imageHash);
  const cached=await db.prepare('SELECT state,checks FROM job_cloud_pilot_ai WHERE cache_key=?').bind(key).first();
  if(cached){await set(cached.state==='complete'?'review':cached.state==='running'?'deferred_existing':'error',key);return{state:'cache_hit',modelCalled:false,source:selected.source,id:selected.message_id};}
  // Reserve an estimated upper allowance before a model call, atomically across requests.
  // This budget is application-local; the account's dashboard remains authoritative.
  const reservation=400+images.length*200;
  const reserved=await db.prepare(`INSERT INTO job_cloud_pilot_ai(cache_key,day,state,started_at,image_hash,usage) SELECT ?,?,'running',?,?,? WHERE (SELECT COUNT(*) FROM job_cloud_pilot_ai WHERE day=?)<? AND COALESCE((SELECT SUM(CASE WHEN json_valid(usage) THEN MAX(COALESCE(json_extract(usage,'$.estimatedNeurons'),0),COALESCE(json_extract(usage,'$.reservedNeurons'),0)) ELSE 4000 END) FROM job_cloud_pilot_ai WHERE day=?),0)+?<=? AND (SELECT COUNT(*) FROM job_cloud_pilot_ai WHERE day=? AND state='error')<2
  AND NOT EXISTS(SELECT 1 FROM job_cloud_pilot_ai WHERE day=? AND (state IN ('running','error') AND CASE WHEN json_valid(usage) THEN COALESCE(json_extract(usage,'$.reservedNeurons'),0)<=0 ELSE 1 END OR state='complete' AND usage IS NULL)) ON CONFLICT DO NOTHING RETURNING cache_key`).bind(key,day,time,imageHash,JSON.stringify({reservedNeurons:reservation}),day,DAILY_CAP,day,reservation,DAILY_NEURON_BUDGET,day,day).first();
  if(!reserved){await set('pending');return{state:'daily_limit',modelCalled:false};}
  let result;
  let timer;
  try{result=await Promise.race([env.AI.run(MODEL,extractionRequest(text,image)),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('model_timeout')),60000);})]);}catch{await db.prepare("UPDATE job_cloud_pilot_ai SET state='error',error='model_request_failed_or_timeout',finished_at=? WHERE cache_key=?").bind(Date.now(),key).run();await set('error',key);return{state:'model_error',modelCalled:true};}finally{clearTimeout(timer);}
  const usage=usageCost(result?.usage);let parsed=null,checks={ok:false,issues:['invalid_model_json'],requiresVisualReview:!!image};
  try{parsed=parseResponse(result);checks=checkExtraction(parsed,text,image);}catch{}
  await db.prepare("UPDATE job_cloud_pilot_ai SET state='complete',finished_at=?,result=?,checks=?,usage=? WHERE cache_key=?").bind(Date.now(),parsed?JSON.stringify(parsed):null,JSON.stringify(checks),usage?JSON.stringify(usage):null,key).run();
  await set('review',key);
  return{state:'review',source:selected.source,id:selected.message_id,modelCalled:true,passedChecks:checks.ok,requiresVisualReview:checks.requiresVisualReview,positions:parsed?.positions?.length||0,usage};
 }catch{await set('source_error',key);return{state:'source_error',source:selected.source,id:selected.message_id,modelCalled:false};}
}

// Reuse the runs table: result holds a versioned, bounded checkpoint. No D1
// schema migration is needed. The checkpoint CAS fences stale orchestrators.
export const RUN_LEASE_MS=15*60_000, RUN_MAX_ATTEMPTS=4, RUN_CALL_LIMIT=24;
const RUN_TIME_MS=8*60_000, RUN_VERSION=1;
const stepStates=new Set(['collected','page_limit','empty','source_error','source_unavailable','idle','daily_limit','model_error','review','cache_hit','stale_review','promotion_review','duplicate_review','multi_image_review','insufficient_content','deferred_existing','error','triaged_review_only','time_budget','call_budget','transport_error']);
const safeCount=v=>Number.isSafeInteger(v)&&v>=0?v:null;
function safeStep(value,source){
 const state=stepStates.has(value?.state)?value.state:'invalid_response';
 const result={state};
 if(source)result.source=source;
 for(const k of ['received','changed','mediaUnavailable','stale','promotions','duplicates','positions','http']){const v=safeCount(value?.[k]);if(v!==null)result[k]=v;}
 for(const k of ['modelCalled','passedChecks','requiresVisualReview','checkpointPreserved'])if(typeof value?.[k]==='boolean')result[k]=value[k];
 if(value?.usage){const usage={};for(const k of ['inputTokens','outputTokens','listPriceUSD','estimatedNeurons'])if(typeof value.usage[k]==='number'&&Number.isFinite(value.usage[k])&&value.usage[k]>=0)usage[k]=value.usage[k];if(Object.keys(usage).length)result.usage=usage;}
 if(typeof value?.continuationSaved==='boolean')result.continuationSaved=value.continuationSaved;
 return result;
}
function readCheckpoint(row){
 try{const v=JSON.parse(row?.result||'null');if(v?.version===RUN_VERSION)return v;}catch{}
 return {version:RUN_VERSION,attempt:0,leaseUntil:0,completedSources:[],steps:[],preflightDone:false,publicationStarted:false,publication:null,aiSteps:0};
}
export async function dailyRun(env,time=Date.now(),{clock=Date.now}={}){
 const day=new Date(time).toISOString().slice(0,10),db=env.JOBS;
 const old=await db.prepare('SELECT * FROM job_cloud_pilot_runs WHERE day=?').bind(day).first(),started=clock();
 const progress=readCheckpoint(old);
 if(old&&!['running','error'].includes(old.state))return{state:'already_started',day};
 if(old?.state==='running'&&(progress.leaseUntil||old.started_at+RUN_LEASE_MS)>started)return{state:'already_started',day};
 // Publication is a separate side effect. If its acknowledgment was lost,
 // do not invoke the publisher again for this day, even after a stale lease.
 if(progress.publicationStarted){
  const result={...progress,state:'publication_uncertain',leaseUntil:0,error:{stage:'publish',code:'acknowledgment_missing'}};
  const done=await db.prepare("UPDATE job_cloud_pilot_runs SET state='needs_review',finished_at=?,result=? WHERE day=? AND state=? AND started_at=? AND result IS ? RETURNING day").bind(started,JSON.stringify(result),day,old.state,old.started_at,old.result).first();
  return{state:done?'publication_uncertain':'already_started',day};
 }
 if(progress.attempt>=RUN_MAX_ATTEMPTS){
  if(old.state==='running'){
   const result={...progress,state:'run_error',leaseUntil:0,error:{stage:'recovery',code:'attempt_limit'}};
   const done=await db.prepare("UPDATE job_cloud_pilot_runs SET state='error',finished_at=?,result=? WHERE day=? AND state='running' AND started_at=? AND result IS ? RETURNING day").bind(started,JSON.stringify(result),day,old.started_at,old.result).first();
   return{state:done?'run_error':'already_started',day};
  }
  return{state:'already_started',day};
 }
 progress.attempt++;progress.leaseUntil=started+RUN_LEASE_MS;progress.state='running';delete progress.error;
 let saved=JSON.stringify(progress);
 const claim=old
  ?await db.prepare("UPDATE job_cloud_pilot_runs SET state='running',finished_at=NULL,result=? WHERE day=? AND state=? AND started_at=? AND result IS ? RETURNING day").bind(saved,day,old.state,old.started_at,old.result).first()
  :await db.prepare("INSERT INTO job_cloud_pilot_runs(day,started_at,state,result) VALUES (?,?,'running',?) ON CONFLICT DO NOTHING RETURNING day").bind(day,started,saved).first();
 if(!claim)return{state:'already_started',day};
 let stage='preflight',source=null,calls=0;
 const save=async(state='running')=>{
  progress.leaseUntil=state==='running'?clock()+RUN_LEASE_MS:0;
  const next=JSON.stringify(progress);
  const row=await db.prepare("UPDATE job_cloud_pilot_runs SET state=?,finished_at=?,result=? WHERE day=? AND state='running' AND result=? RETURNING day").bind(state,state==='running'?null:clock(),next,day,saved).first();
  if(!row)throw Error('lease_lost');
  saved=next;
 };
 const record=v=>{progress.steps.push(v);if(progress.steps.length>200)progress.steps.shift();};
 const exhausted=()=>calls>=RUN_CALL_LIMIT||clock()-started>=RUN_TIME_MS;
 const call=async(path,value)=>{
  await save();calls++;
  const r=await env.SELF.fetch('https://pilot.internal'+path,{method:'POST',headers:{Authorization:'Bearer '+env.PILOT_KEY,'Content-Type':'application/json'},body:JSON.stringify(value)});
  if(!r.ok)throw Error('step_http_'+r.status);
  const result=await r.json();
  if(!result||!stepStates.has(result.state))throw Error('invalid_response');
  return result;
 };
 const fail=async(code)=>{
  progress.state='run_error';progress.error={stage,code,...(source?{source}:{})};
  await save('error');
  return{state:'run_error',day,attempt:progress.attempt,steps:progress.steps,error:progress.error};
 };
 try{
  if(!progress.preflightDone){
   await db.prepare("UPDATE job_cloud_pilot_posts SET state='pending' WHERE state IN ('processing','source_error') AND collected_at<?").bind(Date.parse(day+'T00:00:00Z')).run();
   await db.prepare("UPDATE job_cloud_pilot_posts SET state='pending' WHERE state='multi_image_review' AND result_key IS NULL AND json_array_length(images) BETWEEN 2 AND 10").run();
   progress.preflightDone=true;await save();
  }
  stage='collect';
  for(const item of PUBLIC_SOURCES){
   if(progress.completedSources.includes(item))continue;
   source=item;
   for(let page=0;page<10&&!exhausted();page++){
    let result;
    try{result=await call('/collect',{source});}
    catch(e){if(e.message==='lease_lost')throw e;record({source,state:'transport_error',code:/^step_http_[1-5][0-9]{2}$/.test(e.message)?e.message:'request_failed'});await save();break;}
    record(safeStep(result,source));
    if(result.state==='collected'&&!result.continuationSaved)progress.completedSources.push(source);
    await save();
    if(!result.continuationSaved)break;
   }
   if(exhausted())break;
  }
  source=null;stage='triage';
  if(exhausted()&&progress.attempt<RUN_MAX_ATTEMPTS)return await fail('work_budget');
  record(safeStep({state:'triaged_review_only',...await triagePending(db,time)}));await save();
  stage='process';
  let processingDone=false;
  while(progress.aiSteps<150&&!exhausted()){
   // Reserve the orchestration step before the call; AI reservation and
   // deduplication remain enforced separately inside processOne.
   progress.aiSteps++;
   const r=await call('/step',{});record(safeStep(r));await save();
   if(['idle','daily_limit','model_error'].includes(r.state)||r.modelCalled&&!r.usage){processingDone=true;break;}
  }
  if(progress.attempt<RUN_MAX_ATTEMPTS&&(progress.completedSources.length<PUBLIC_SOURCES.length||!processingDone&&progress.aiSteps<150)){
   return await fail(progress.completedSources.length<PUBLIC_SOURCES.length?'sources_incomplete':'work_budget');
  }
  stage='publish';
  // Persist intent before the call. A lost response is ambiguous; never
  // replay the publisher automatically in that case (including on crash).
  progress.publicationStarted=true;await save();
  const publication=env.PUBLISHER?await env.PUBLISHER.run():{state:'disabled',published:0};
  if(!['completed','disabled'].includes(publication?.state)||safeCount(publication.published)===null)throw Error('invalid_publication_result');
  progress.publication={state:publication.state,published:publication.published};
  const partial=progress.completedSources.length<PUBLIC_SOURCES.length||!processingDone&&progress.aiSteps<150;
  progress.state=partial?'completed_partial':'completed';progress.publishedToBot=publication.published;
  await save('complete');return{state:progress.state,day,steps:progress.steps,publication:progress.publication,publishedToBot:publication.published,attempt:progress.attempt,missingSources:PUBLIC_SOURCES.filter(s=>!progress.completedSources.includes(s))};
 }catch(e){
  if(e.message==='lease_lost')return{state:'lease_lost',day};
  if(progress.publicationStarted){
   progress.state='publication_uncertain';progress.error={stage:'publish',code:'acknowledgment_missing'};
   try{await save('needs_review');}catch{} // persisted intent remains a recovery fence
   return{state:'publication_uncertain',day};
  }
  try{return await fail(/^step_http_[1-5][0-9]{2}$/.test(e.message)?e.message:'stage_failed');}
  catch{return{state:'run_error',day,error:{stage,code:'checkpoint_write_failed'}};}
 }
}
