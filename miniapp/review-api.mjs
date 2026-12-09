import{normalizeContent}from'./quality-core.mjs';
import{qualityHints}from'./quality-core.mjs';
import{QUALITY_JOIN,DUPLICATE_MATCH,DUPLICATE_EXISTS}from'./quality-sql.mjs';
import{isJobAdmin}from'./job-usage.mjs';
import{parseJSON,reviewChecks,safeReviewPhoto,fieldDefaults,validateFields,buildReviewedJob,stableReviewId,reviewProjectionStatements}from'./review-core.mjs';
import{digest}from'./match-core.mjs';
const sourceName=s=>/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(s),uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(s);
const currentDecision="d.fingerprint=p.fingerprint",undecided="(d.source IS NULL OR d.fingerprint!=p.fingerprint)",available="p.state IN ('review','multi_image_review','error','source_error','deferred_existing','media_unavailable','stale_review','promotion_review','duplicate_review')";
const modelReady="(CASE WHEN json_valid(a.checks) THEN COALESCE(json_extract(a.checks,'$.ok'),0)=1 AND COALESCE(json_extract(a.checks,'$.requiresVisualReview'),0)=0 ELSE 0 END)",confirmed="(CASE WHEN json_valid(a.result) THEN COALESCE(json_extract(a.result,'$.documentType')='vacancy',0) ELSE 0 END)";
const outside="(CASE WHEN json_valid(a.result) THEN lower(trim(COALESCE(json_extract(a.result,'$.location.name'),''))) IN ('bahrain','bahrein','qatar','saudi arabia','ksa','kuwait','oman','бахрейн','катар','саудовская аравия','кувейт','оман') AND length(COALESCE(json_extract(a.result,'$.location.evidence'),''))>0 AND instr(p.caption,json_extract(a.result,'$.location.evidence'))>0 ELSE 0 END)";
const ready='('+modelReady+' AND '+confirmed+' AND NOT '+outside+" AND COALESCE(sc.status,'')!='unavailable')",promotion="(COALESCE(q.promotion,0)=1 OR CASE WHEN json_valid(a.result) THEN COALESCE(json_extract(a.result,'$.documentType') IN ('advertisement','other'),0) ELSE 0 END)";
const autoColumn=",EXISTS(SELECT 1 FROM job_auto_publications ap WHERE ap.source=p.source AND ap.message_id=p.message_id AND ap.request_id=d.request_id) automatic";
const from=' FROM job_cloud_pilot_posts p LEFT JOIN job_cloud_pilot_ai a ON a.cache_key=p.result_key LEFT JOIN job_review_decisions d ON d.source=p.source AND d.message_id=p.message_id '+QUALITY_JOIN+" LEFT JOIN job_source_checks sc ON sc.source_url='https://t.me/'||p.source||'/'||p.message_id ";
const duplicateColumns=',('+DUPLICATE_MATCH.replace('qp.source,qp.message_id','qp.source')+') duplicate_source,('+DUPLICATE_MATCH.replace('qp.source,qp.message_id','qp.message_id')+') duplicate_message_id';
function quality(row,time){return qualityHints({...row,images:parseJSON(row.images,[])},parseJSON(row.ai_result),time);}
function sourceCheck(row){return row.original_status?{status:row.original_status,checkedAt:row.original_checked_at}:null;}
function duplicate(row){return sourceName(row.duplicate_source||'')&&Number.isSafeInteger(row.duplicate_message_id)?{source:row.duplicate_source,id:row.duplicate_message_id,url:'https://t.me/'+row.duplicate_source+'/'+row.duplicate_message_id}:null;}
function summary(r,time){const value=parseJSON(r.ai_result),positions=Array.isArray(value?.positions)?value.positions.map(p=>p?.title).filter(p=>typeof p==='string').slice(0,20):[],checks=reviewChecks(r.checks),hints=quality(r,time);return{source:r.source,id:r.message_id,publishedAt:r.published_at,company:value?.company?.name||'',title:positions.length?positions.slice(0,2).join(' / ')+(positions.length>2?' +'+(positions.length-2):''):(r.caption||'').slice(0,110)||'Объявление на картинке',state:r.state,passedChecks:!!checks.ok&&!hints.flags.some(f=>['outside_uae','not_a_vacancy','source_unavailable'].includes(f)),requiresVisualReview:!!checks.requiresVisualReview,issues:checks.issues||[],quality:{ageDays:hints.ageDays,flags:hints.flags,documentType:hints.documentType},duplicate:duplicate(r),sourceCheck:sourceCheck(r),decision:r.decision_fingerprint===r.fingerprint?r.action:null,automatic:!!r.automatic,jobId:r.job_id||null};}
export async function reviewApi(request,env,url,{signed,json,now,limit,body,loadOriginal}){
 const identity=await signed(request,env);if(!isJobAdmin(env,identity.user))return json({error:'forbidden'},403);await limit('admin-review:'+identity.owner,60);
 const db=env.JOBS,time=now(),route=url.pathname.slice('/api/admin/review'.length);
 if(route===''&&request.method==='GET'){
  const filter=url.searchParams.get('filter')||'pending',order=url.searchParams.get('order')||'newest',page=Number(url.searchParams.get('page')||0);
  if(!['pending','attention','ready','waiting','approved','skipped','all','stale','duplicates','other'].includes(filter)||!['newest','ready'].includes(order)||!Number.isInteger(page)||page<0||page>500)throw Error('input');
  const cutoff=new Date(time-30*86400000).toISOString(),stale='COALESCE(julianday(p.published_at)<julianday('+JSON.stringify(cutoff).replaceAll('"',"'")+'),0)';
  const actionable=undecided+' AND NOT ('+stale+') AND NOT '+promotion+' AND NOT '+DUPLICATE_EXISTS;
  const clauses={pending:actionable+' AND '+available,attention:actionable+' AND '+available+' AND NOT '+ready,ready:actionable+' AND '+available+' AND '+ready,waiting:actionable+" AND p.state IN ('pending','processing','insufficient_content')",approved:currentDecision+" AND d.action='approve'",skipped:currentDecision+" AND d.action='skip'",all:undecided,stale:undecided+' AND '+stale,other:undecided+' AND NOT ('+stale+') AND '+promotion,duplicates:undecided+' AND NOT ('+stale+') AND NOT '+promotion+' AND '+DUPLICATE_EXISTS};
  const counts={};for(const[k,c]of Object.entries(clauses))counts[k]=(await db.prepare('SELECT COUNT(*) n'+from+' WHERE '+c).first()).n;
  const rows=(await db.prepare('SELECT p.*,a.result ai_result,a.checks,sc.status original_status,sc.checked_at original_checked_at,d.fingerprint decision_fingerprint,d.action,d.job_id'+duplicateColumns+autoColumn+from+' WHERE '+clauses[filter]+' ORDER BY '+(order==='ready'?ready+' DESC,':'')+'p.published_at DESC,p.source,p.message_id DESC LIMIT 10 OFFSET ?').bind(page*10).all()).results;
  const run=await db.prepare('SELECT day,state,finished_at FROM job_cloud_pilot_runs ORDER BY day DESC LIMIT 1').first();
  return json({filter,order,page,counts,total:counts[filter],hasMore:(page+1)*10<counts[filter],items:rows.map(r=>summary(r,time)),lastRun:run});
 }
 const match=route.match(/^\/([A-Za-z][A-Za-z0-9_]{3,31})\/([1-9][0-9]{0,12})(?:\/(check))?$/);if(!match)return json({error:'route'},404);
 const source=match[1],id=Number(match[2]);if(!sourceName(source)||!Number.isSafeInteger(id))throw Error('input');
 const row=await db.prepare('SELECT p.*,a.result ai_result,a.checks,a.error ai_error,sc.status original_status,sc.checked_at original_checked_at,d.fingerprint decision_fingerprint,d.action,d.job_id,d.revision,d.request_id,d.decided_at,d.fields decision_fields'+duplicateColumns+autoColumn+from+' WHERE p.source=? AND p.message_id=?').bind(source,id).first();if(!row)return json({error:'missing'},404);
 const sourceUrl='https://t.me/'+source+'/'+id;
 if(match[3]==='check'){
  if(request.method!=='POST')return json({error:'route'},404);
  const value=JSON.parse(await body(request,2000));if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length)throw Error('input');
  let status;
  try{if(['job_in_dubai','jobking_org'].includes(source)){
   const checked=await env.TELEGRAM_READER?.check({source,id});if(checked?.state!=='checked')return json({error:'source_check_unavailable'},503);status=checked.available?'available':'unavailable';
  }else{const checked=await loadOriginal(sourceUrl);if(checked?.reason==='source_error'||!['text','photos','unavailable'].includes(checked?.status))return json({error:'source_check_unavailable'},503);status=checked.status==='unavailable'?'unavailable':'available';}
  }catch{return json({error:'source_check_unavailable'},503);}
  await db.prepare('INSERT INTO job_source_checks VALUES(?,?,?) ON CONFLICT(source_url) DO UPDATE SET status=excluded.status,checked_at=excluded.checked_at').bind(sourceUrl,status,time).run();
  return json({sourceCheck:{status,checkedAt:time}});
 }

 if(request.method==='GET'){
  const existing=await db.prepare("SELECT payload FROM jobs WHERE generation=(SELECT value FROM job_meta WHERE key='active') AND json_extract(payload,'$.sourceUrl')=? LIMIT 1").bind(sourceUrl).first(),extracted=parseJSON(row.ai_result),decision=row.decision_fingerprint===row.fingerprint?row.action:null;
  return json({...summary(row,time),quality:quality(row,time),fingerprint:row.fingerprint,resultKey:row.result_key||'',revision:row.revision||0,collectedAt:row.collected_at,originalText:row.caption||'',images:parseJSON(row.images,[]).filter(v=>typeof v==='string').map(safeReviewPhoto).filter(Boolean).slice(0,10),sourceUrl,extracted,checks:reviewChecks(row.checks),aiError:row.ai_error||null,fields:decision==='approve'?parseJSON(row.decision_fields):fieldDefaults(row,extracted,parseJSON(existing?.payload)),decision,decidedAt:decision?row.decided_at:null,alreadyInFeed:!!existing});
 }
 if(request.method!=='POST')return json({error:'route'},404);
 const value=JSON.parse(await body(request,200000));
 if(!value||Object.keys(value).sort().join()!=='action,fields,fingerprint,requestId,resultKey,revision'||!['approve','skip'].includes(value.action)||!uuid(value.requestId)||typeof value.fingerprint!=='string'||!/^([a-f0-9]{64})$/.test(value.fingerprint)||typeof value.resultKey!=='string'||value.resultKey!==''&&!/^[a-f0-9]{64}$/.test(value.resultKey)||!Number.isInteger(value.revision)||value.revision<0||value.action==='skip'&&value.fields!==null)throw Error('input');
 return commitReviewDecision(env,row,source,id,value,{json,time,loadOriginal});
}
export async function commitReviewDecision(env,row,source,id,value,{json,time,loadOriginal,automatic=false}){
 const db=env.JOBS,sourceUrl='https://t.me/'+source+'/'+id;
 const fields=value.action==='approve'?validateFields(value.fields):null,payloadHash=await digest(JSON.stringify({action:value.action,fields,fingerprint:value.fingerprint,resultKey:value.resultKey}));
 const old=await db.prepare('SELECT * FROM job_review_decisions WHERE request_id=?').bind(value.requestId).first();
 if(old){if(old.source!==source||old.message_id!==id||old.payload_hash!==payloadHash)return json({error:'review_conflict'},409);return json({action:old.action,jobId:old.job_id,revision:old.revision,idempotent:true});}
 if(row.fingerprint!==value.fingerprint||(row.result_key||'')!==value.resultKey||(row.revision||0)!==value.revision)return json({error:'review_conflict'},409);
 let generation=(await db.prepare("SELECT value FROM job_meta WHERE key='active'").first())?.value;if(fields&&!generation)return json({error:'catalog_unavailable'},409);
 let published=null,jobId=null;
 if(fields){
  if(['job_in_dubai','jobking_org'].includes(source)){
   if(!env.TELEGRAM_READER)return json({error:'source_unavailable'},409);
   const check=await env.TELEGRAM_READER.check({source,id});if(check?.state!=='checked'||!check.available)return json({error:'source_unavailable'},409);
  }else{const original=await loadOriginal(sourceUrl);if(!['text','photos'].includes(original?.status))return json({error:'source_unavailable'},409);if(automatic&&(original.status!=='text'||!Array.isArray(original.images)||original.images.length||typeof original.text!=='string'||normalizeContent(original.text)!==normalizeContent(row.caption)))return json({error:'source_changed'},409);}
  generation=(await db.prepare("SELECT value FROM job_meta WHERE key='active'").first())?.value;if(!generation)return json({error:'catalog_unavailable'},409);
  const saved=await db.prepare('SELECT job_id FROM job_review_publications WHERE source_url=?').bind(sourceUrl).first(),existing=await db.prepare("SELECT id FROM jobs WHERE generation=? AND json_extract(payload,'$.sourceUrl')=? ORDER BY id LIMIT 1").bind(generation,sourceUrl).first();
  jobId=saved?.job_id||existing?.id||await stableReviewId(sourceUrl);
  const collision=await db.prepare("SELECT id FROM jobs WHERE generation=? AND id=? AND json_extract(payload,'$.sourceUrl')!=?").bind(generation,jobId,sourceUrl).first();if(collision)return json({error:'review_conflict'},409);
  published=await buildReviewedJob(row,fields,jobId,time);
 }
 const fence='EXISTS(SELECT 1 FROM job_review_decisions WHERE source=? AND message_id=? AND request_id=? AND payload_hash=? AND action=?)',fenceArgs=[source,id,value.requestId,payloadHash,value.action];
 const automaticFence=automatic?" AND NOT EXISTS(SELECT 1 FROM job_review_decisions WHERE source=job_cloud_pilot_posts.source AND message_id=job_cloud_pilot_posts.message_id) AND (source,message_id) NOT IN(SELECT p.source,p.message_id FROM job_cloud_pilot_posts p"+QUALITY_JOIN+" WHERE "+DUPLICATE_EXISTS+")":'';
 const statements=[db.prepare(`INSERT INTO job_review_decisions(source,message_id,fingerprint,action,revision,request_id,payload_hash,fields,job_id,decided_at)
 SELECT ?,?,?,?,1,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM job_cloud_pilot_posts WHERE source=? AND message_id=? AND fingerprint=? AND COALESCE(result_key,'')=? ${automaticFence}) AND (?=0 OR (SELECT value FROM job_meta WHERE key='active')=?) AND COALESCE((SELECT revision FROM job_review_decisions WHERE source=? AND message_id=?),0)=?
 ON CONFLICT(source,message_id) DO UPDATE SET fingerprint=excluded.fingerprint,action=excluded.action,revision=job_review_decisions.revision+1,request_id=excluded.request_id,payload_hash=excluded.payload_hash,fields=excluded.fields,job_id=excluded.job_id,decided_at=excluded.decided_at WHERE job_review_decisions.revision=?`).bind(source,id,value.fingerprint,value.action,value.requestId,payloadHash,fields?JSON.stringify(fields):null,jobId,time,source,id,value.fingerprint,value.resultKey,fields?1:0,generation||'',source,id,value.revision,value.revision)];
 if(published){
  statements.push(db.prepare(`INSERT INTO job_review_publications SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE ${fence} ON CONFLICT(source_url) DO UPDATE SET job_id=excluded.job_id,fingerprint=excluded.fingerprint,result_key=excluded.result_key,payload=excluded.payload,group_key=excluded.group_key,search_title=excluded.search_title,search_company=excluded.search_company,search_body=excluded.search_body,approved_at=excluded.approved_at`).bind(sourceUrl,jobId,source,id,row.fingerprint,row.result_key,JSON.stringify(published.job),published.groupKey,published.searchTitle,published.searchCompany,published.searchBody,time,...fenceArgs));
  statements.push(...reviewProjectionStatements(db,{sourceUrl,requestId:value.requestId,payloadHash,time}));
  statements.push(db.prepare(`INSERT INTO job_source_checks SELECT ?,'available',? WHERE ${fence} ON CONFLICT(source_url) DO UPDATE SET status=excluded.status,checked_at=excluded.checked_at`).bind(sourceUrl,time,...fenceArgs));
 }
 if(automatic)statements.push(db.prepare(`INSERT INTO job_auto_publications SELECT ?,?,?,?,?,? WHERE ${fence} ON CONFLICT(source,message_id) DO NOTHING`).bind(source,id,value.requestId,value.fingerprint,time,'caption-evidence-v1',...fenceArgs));
 await db.batch(statements);
 const result=await db.prepare('SELECT action,job_id,revision FROM job_review_decisions WHERE source=? AND message_id=? AND request_id=? AND payload_hash=? AND action=?').bind(...fenceArgs).first();
 return result?json({action:result.action,jobId:result.job_id,revision:result.revision}):json({error:'review_conflict'},409);
}
