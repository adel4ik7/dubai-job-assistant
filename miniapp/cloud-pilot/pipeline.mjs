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
export async function dailyRun(env,time=Date.now()){
 const day=new Date(time).toISOString().slice(0,10),claim=await env.JOBS.prepare("INSERT INTO job_cloud_pilot_runs(day,started_at,state) VALUES (?,?,'running') ON CONFLICT DO NOTHING RETURNING day").bind(day,time).first();
 if(!claim)return{state:'already_started',day};
 await env.JOBS.prepare("UPDATE job_cloud_pilot_posts SET state='pending' WHERE state IN ('processing','source_error') AND collected_at<?").bind(Date.parse(day+'T00:00:00Z')).run();
 await env.JOBS.prepare("UPDATE job_cloud_pilot_posts SET state='pending' WHERE state='multi_image_review' AND result_key IS NULL AND json_array_length(images) BETWEEN 2 AND 10").run();
 const steps=[];const call=async(path,value)=>{const r=await env.SELF.fetch('https://pilot.internal'+path,{method:'POST',headers:{Authorization:'Bearer '+env.PILOT_KEY,'Content-Type':'application/json'},body:JSON.stringify(value)});if(!r.ok)throw Error('step_failed');return r.json();};
 try{
  for(const source of PUBLIC_SOURCES){for(let page=0;page<10;page++){const result=await call('/collect',{source});steps.push(result);if(!result.continuationSaved)break;}}
  steps.push({state:'triaged_review_only',...await triagePending(env.JOBS,time)});
  for(let n=0,started=Date.now();n<150;n++){if(Date.now()-started>8*60000){steps.push({state:'time_budget',modelCalled:false});break;}const r=await call('/step',{});steps.push(r);if(['idle','daily_limit','model_error'].includes(r.state)||r.modelCalled&&!r.usage)break;}
  const publication=env.PUBLISHER?await env.PUBLISHER.run():{state:'disabled',published:0};
  const result={state:'completed',day,steps,publication,publishedToBot:publication.published||0};
  await env.JOBS.prepare("UPDATE job_cloud_pilot_runs SET state='complete',finished_at=?,result=? WHERE day=?").bind(Date.now(),JSON.stringify(result),day).run();return result;
 }catch{await env.JOBS.prepare("UPDATE job_cloud_pilot_runs SET state='error',finished_at=? WHERE day=?").bind(Date.now(),day).run();return{state:'run_error',day};}
}
