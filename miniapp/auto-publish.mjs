import{validate}from'./extraction-validation.mjs';
import{parseJSON,fieldDefaults,REVIEW_CITIES}from'./review-core.mjs';
import{normalizeContent,isPromotion}from'./quality-core.mjs';
import{QUALITY_JOIN,DUPLICATE_EXISTS}from'./quality-sql.mjs';
import{commitReviewDecision}from'./review-api.mjs';
export const AUTO_SOURCES=['jobs_in_dubai','mnogovacansii','dubaiprofi','dubai_job_uae','dubai_jobs_uae','dubaiworkfood_beverage'];
export function automaticEligibility(row,time=Date.now()){
 const images=parseJSON(row.images,[]),value=parseJSON(row.ai_result),checks=parseJSON(row.checks),date=Date.parse(row.published_at),reasons=[];
 if(row.state!=='review'||row.ai_state!=='complete'||!row.result_key)reasons.push('not_processed');
 if(row.decision_source||row.revision)reasons.push('owner_decision');
 if(!AUTO_SOURCES.includes(row.source))reasons.push('source_requires_manual_check');
 if(!Number.isFinite(date)||date>time||time-date>7*86400000)reasons.push('not_recent');
 if(!Array.isArray(images)||images.length)reasons.push('visual_review');
 if(row.already_in_feed)reasons.push('already_in_feed');
 if(row.duplicate_content)reasons.push('duplicate');
 if(row.original_status==='unavailable')reasons.push('original_unavailable');
 if(value?.documentType!=='vacancy'||checks?.ok!==true||checks?.requiresVisualReview||checks?.issues?.length||value?.warnings?.length)reasons.push('extraction_uncertain');
 const {documentType,...facts}=value||{};
 const verified=validate(facts,row.caption||'',false);if(!verified.ok)reasons.push('unsupported_facts');
 if(!value?.company?.name||!value?.location?.name||value.positions?.length!==1)reasons.push('incomplete_or_multiple_roles');
 if(!REVIEW_CITIES.some(city=>normalizeContent(city)===normalizeContent(value?.location?.name||'')))reasons.push('location_not_confirmed_uae');
 const validEmail=Array.isArray(value?.emails)&&value.emails.some(v=>typeof v==='string'&&/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v));
 const validPhone=Array.isArray(value?.phones)&&value.phones.some(v=>typeof v==='string'&&/^\+?[\d\s().-]{7,30}$/.test(v)&&v.replace(/\D/g,'').length>=7&&v.replace(/\D/g,'').length<=15);
 if(!validEmail&&!validPhone)reasons.push('no_direct_contact');
 if(!/\b(?:hiring|vacancy|vacancies|looking for|recruiting)\b|ваканси|требуется|ищем/iu.test(row.caption||''))reasons.push('hiring_unclear');
 if(isPromotion({caption:row.caption||'',images})||/\b(?:fee|fees|deposit|payment|pay to|expired|closed|deadline|interview date|walk.?in|guaranteed|crypto|investment)\b|оплат|взнос|депозит|закрыт|срок подачи|собеседовани[ея].{0,20}\d/iu.test(row.caption||''))reasons.push('terms_need_review');
 return{eligible:reasons.length===0,reasons};
}
export async function publishAutomatic(env,{time=Date.now(),loadOriginal}={}){
 if(env.AUTO_PUBLISH_ENABLED!=='true')return{state:'disabled',published:0};
 const rows=(await env.JOBS.prepare(`SELECT p.*,a.result ai_result,a.checks,a.state ai_state,d.source decision_source,d.revision,sc.status original_status,${DUPLICATE_EXISTS} duplicate_content,EXISTS(SELECT 1 FROM jobs j WHERE j.generation=(SELECT value FROM job_meta WHERE key='active') AND json_extract(j.payload,'$.sourceUrl')='https://t.me/'||p.source||'/'||p.message_id) already_in_feed FROM job_cloud_pilot_posts p LEFT JOIN job_cloud_pilot_ai a ON a.cache_key=p.result_key LEFT JOIN job_review_decisions d ON d.source=p.source AND d.message_id=p.message_id ${QUALITY_JOIN} LEFT JOIN job_source_checks sc ON sc.source_url='https://t.me/'||p.source||'/'||p.message_id WHERE p.state='review' AND d.source IS NULL AND a.state='complete' AND json_valid(p.images) AND json_array_length(p.images)=0 AND p.source IN ('jobs_in_dubai','mnogovacansii','dubaiprofi','dubai_job_uae','dubai_jobs_uae','dubaiworkfood_beverage') AND julianday(p.published_at)>=julianday(?) AND julianday(p.published_at)<=julianday(?) ORDER BY p.published_at DESC LIMIT 200`).bind(new Date(time-7*86400000).toISOString(),new Date(time).toISOString()).all()).results;
 let published=0,eligible=0,conflicts=0;const deferred={};
 for(const row of rows){const policy=automaticEligibility(row,time);if(!policy.eligible){for(const reason of policy.reasons)deferred[reason]=(deferred[reason]||0)+1;continue;}
  if(eligible>=50)break;eligible++;
  const value={action:'approve',fields:fieldDefaults(row,parseJSON(row.ai_result)),fingerprint:row.fingerprint,resultKey:row.result_key,revision:0,requestId:crypto.randomUUID()};
  try{const response=await commitReviewDecision(env,row,row.source,row.message_id,value,{time,json:(v,status=200)=>Response.json(v,{status}),loadOriginal,automatic:true});if(response.ok)published++;else conflicts++;}catch{conflicts++;}
 }
 return{state:'completed',policy:'caption-evidence-v1',candidates:rows.length,eligible,published,conflicts,deferred};
}
