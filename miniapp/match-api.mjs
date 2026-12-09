import {letterPayload,validateLetter,LETTER_VERSION,LETTER_CONSENT} from './letter-core.mjs';
import {cvInput,redact,digest,matchPayload,parseMatch,validateMatch,reserveMicros,MATCH_MODEL,MATCH_VERSION,CONSENT_VERSION} from './match-core.mjs';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join()===keys.sort().join();
export async function matchApi(request,env,url,{signed,limit,body,json,now,timeoutMs=45000,kind='match'}){
 const language=request.headers.get('X-Job-Language')==='en'?'en':'ru';
 const isLetter=kind==='letter',version=isLetter?LETTER_VERSION:MATCH_VERSION,consentVersion=isLetter?LETTER_CONSENT:CONSENT_VERSION,payloadFor=isLetter?letterPayload:matchPayload,validate=isLetter?validateLetter:validateMatch,path='/api/'+kind;
 const {owner,user}=await signed(request,env);await limit('match:'+owner,30);const db=env.JOBS,time=now();
 async function inputFor(jobId,requestedRole){
  const active=await db.prepare("SELECT c.* FROM job_cvs c JOIN job_cv_active a ON a.owner=c.owner AND a.cv_id=c.id WHERE c.owner=? AND c.state='ready'").bind(owner).first();if(!active)throw Error('no_cv');
  const generation=(await db.prepare("SELECT value FROM job_meta WHERE key='active'").first())?.value||'',record=await db.prepare('SELECT payload FROM jobs WHERE generation=? AND id=?').bind(generation,jobId).first();if(!record)throw Error('job_missing');const job=JSON.parse(record.payload),profile=await db.prepare('SELECT payload FROM job_profiles WHERE owner=?').bind(owner).first(),cv=cvInput(active,profile?JSON.parse(profile.payload):null,user,language);
  if(cv.text.length<40)throw Error('cv_text_missing');const roles=job.positions?.length?job.positions:[job.title];let role=requestedRole||roles[0];if(typeof role!=='string'||role.length>160||(!roles.includes(role)&&(job.positions?.length||!(job.description+' '+(job.originalText||'')).toLowerCase().includes(role.toLowerCase()))))throw Error('input');if(!roles.includes(role))roles.unshift(role);
  const rawJob=redact((job.positions?.length?'Advertised positions:\n'+job.positions.join('\n')+'\n\n':'')+(job.description||job.originalText||''),[],language),jobText=rawJob.slice(0,8000),input={cvText:cv.text,jobText,role,...(!isLetter?{language}:{})},fingerprint=await digest(JSON.stringify({version,model:MATCH_MODEL,cvId:active.id,...input}));return{...input,cvId:active.id,cvName:active.name,jobId,roles,fingerprint,truncated:cv.truncated||rawJob.length>8000};
 }
 try{
 if(request.method!=='POST')return json({error:'route'},404);const value=JSON.parse(await body(request,4000));
 if(url.pathname===path+'/prepare'){
  if(!exact(value,['jobId','role'])||!Number.isSafeInteger(value.jobId)||value.jobId<1||typeof value.role!=='string')throw Error('input');await db.prepare('DELETE FROM job_match_results WHERE owner=? AND created_at<?').bind(owner,time-30*86400000).run();const input=await inputFor(value.jobId,value.role),old=await db.prepare('SELECT state,result,error,updated_at FROM job_match_results WHERE owner=? AND cache_key=?').bind(owner,input.fingerprint).first();
  await db.prepare('DELETE FROM job_match_preparations WHERE owner=? AND expires_at<?').bind(owner,time).run();
  const base={cvName:input.cvName,role:input.role,roles:input.roles,cvText:input.cvText,jobText:input.jobText,truncated:input.truncated,consentVersion};
  if(old?.state==='ready')return json({...base,cached:true,result:JSON.parse(old.result)});
  if(old?.state==='pending'&&time-old.updated_at<60000)return json({error:'in_progress'},409);
  if(old&&time-old.updated_at<60000)return json({error:'retry_later'},429);
  const token=crypto.randomUUID();await db.prepare('INSERT INTO job_match_preparations VALUES (?,?,?,?,?,?,?)').bind(owner,token,input.cvId,input.jobId,input.role,input.fingerprint,time+600000).run();return json({...base,cached:false,token});
 }
 if(url.pathname===path+'/run'){
  if(!exact(value,['token','consent','consentVersion'])||typeof value.token!=='string'||value.token.length!==36||value.consent!==true||value.consentVersion!==consentVersion)return json({error:'consent_required'},400);
  const preparation=await db.prepare('SELECT * FROM job_match_preparations WHERE owner=? AND token=?').bind(owner,value.token).first();if(!preparation||preparation.expires_at<time)return json({error:'stale'},409);const input=await inputFor(preparation.job_id,preparation.role);if(input.cvId!==preparation.cv_id||input.fingerprint!==preparation.fingerprint)return json({error:'stale'},409);
  if(!env.AI?.run)return json({error:'ai_unavailable'},503);
  const old=await db.prepare('SELECT state,result,updated_at FROM job_match_results WHERE owner=? AND cache_key=?').bind(owner,input.fingerprint).first();if(old?.state==='ready')return json({cached:true,result:JSON.parse(old.result)});if(old&&time-old.updated_at<60000)return json({error:'in_progress'},409);
  // Conditional single-row claim makes repeated clicks and devices idempotent.
  const claimed=await db.prepare("INSERT INTO job_match_results VALUES (?,?,?,'pending',NULL,NULL,?,?) ON CONFLICT(owner,cache_key) DO UPDATE SET state='pending',result=NULL,error=NULL,updated_at=excluded.updated_at WHERE job_match_results.updated_at<? RETURNING cache_key").bind(owner,input.fingerprint,input.cvId,time,time,time-60000).first();if(!claimed)return json({error:'in_progress'},409);
  const payload=payloadFor(input),reserved=reserveMicros(payload),day=new Date(time).toISOString().slice(0,10),attemptId=crypto.randomUUID();const attempt=await db.prepare("INSERT INTO job_match_attempts SELECT ?,?,?,?,'reserved',?,? WHERE (SELECT COUNT(*) FROM job_match_attempts WHERE owner=? AND day=?)<10 AND (SELECT COUNT(*) FROM job_match_attempts WHERE day=?)<100 AND (SELECT COALESCE(SUM(reserved_micros),0) FROM job_match_attempts WHERE day=?)+?<=50000 RETURNING id").bind(attemptId,owner,day,reserved,time,consentVersion,owner,day,day,day,reserved).first();
  if(!attempt){await db.prepare("UPDATE job_match_results SET state='failed',error='budget',updated_at=? WHERE owner=? AND cache_key=?").bind(time,owner,input.fingerprint).run();return json({error:'match_limit'},429);}
  let timer,charged=reserved;const controller=new AbortController();try{
   const response=await Promise.race([env.AI.run(MATCH_MODEL,payload,{signal:controller.signal,rejectIfBusy:true}),new Promise((resolve,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('ai_timeout'));},timeoutMs);})]);
   const usage=response?.usage,inputTokens=Number(usage?.prompt_tokens??usage?.input_tokens),outputTokens=Number(usage?.completion_tokens??usage?.output_tokens);if(Number.isFinite(inputTokens)&&Number.isFinite(outputTokens)&&inputTokens>=0&&outputTokens>=0){const actual=Math.ceil(inputTokens*0.1+outputTokens*0.3);if(actual>0&&actual<=reserved)charged=actual;}const result=validate(parseMatch(response),input);const stillExists=await db.prepare("SELECT state FROM job_cvs WHERE owner=? AND id=?").bind(owner,input.cvId).first();if(!stillExists)throw Error('cv_deleted');if(stillExists.state!=='ready')throw Error('stale');
   const current=await inputFor(preparation.job_id,preparation.role);if(current.fingerprint!==input.fingerprint)throw Error('stale');
   await db.prepare("UPDATE job_match_results SET state='ready',result=?,error=NULL,updated_at=? WHERE owner=? AND cache_key=?").bind(JSON.stringify(result),now(),owner,input.fingerprint).run();await db.prepare("UPDATE job_match_attempts SET state='complete',reserved_micros=? WHERE id=?").bind(charged,attemptId).run();
   return json({cached:false,result});
  }catch(error){const code=['ai_timeout','ai_format','ai_evidence','cv_deleted','stale'].includes(error.message)?error.message:'ai_unavailable';await db.prepare("UPDATE job_match_results SET state='failed',result=NULL,error=?,updated_at=? WHERE owner=? AND cache_key=?").bind(code,now(),owner,input.fingerprint).run();await db.prepare("UPDATE job_match_attempts SET state='failed',reserved_micros=? WHERE id=?").bind(charged,attemptId).run();return json({error:code},code==='stale'?409:503);}
  finally{clearTimeout(timer);}
 }
 return json({error:'route'},404);
 }catch(error){if(['no_cv','cv_text_missing','job_missing'].includes(error.message))return json({error:error.message},error.message==='job_missing'?404:409);throw error;}
}
