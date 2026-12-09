import{reportArchiveFlag}from'./job-reports.mjs';
import{digest}from'./match-core.mjs';
import{advertisedConditions}from'./quality-core.mjs';
export const FRESH_DAYS=30;
const normalize=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
export const publicationDate=value=>value&&Number.isFinite(Date.parse(value))?new Date(value).toISOString():'';
export async function catalogEntry(job){
 const parts=[job.originalText,job.description].filter(v=>typeof v==='string'&&v.trim()).map(text=>text.split('\n').filter(line=>!/^\s*(?:telegram\s+channel|join\s+our\s+channel|канал|подписывайтесь)\s*[:@]/iu.test(line)).join('\n'));
 let text=[...new Set(parts.map(normalize))].join('\n');if(job.sourceUrl)text=text.split(normalize(job.sourceUrl)).join(' ').replace(/\s+/g,' ').trim();
 const structured={company:normalize(job.company),roles:(job.positions?.length?job.positions:[job.title]).map(normalize).sort(),location:normalize(job.location),cities:[...job.cities].sort(),salaryMin:job.salaryMin,salaryMax:job.salaryMax,currency:job.currency};
 const hasContact=/[\p{L}\p{N}._+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}|\+\d[\d ()-]{7,}/u.test(text);
 const eligible=text.length>=160&&(Boolean(structured.company)||hasContact);
 const groupKey=await digest(JSON.stringify({version:'exact-v1',...(eligible?{}:{singleSource:job.sourceUrl?.trim()||'id:'+job.id}),text,...structured}));
 return{groupKey,sourceKey:job.sourceUrl?.trim()||'id:'+job.id,publishedAt:publicationDate(job.publishedAt)};
}
export function scopeClause(scope,alias='j'){
 if(!['fresh','archive','all'].includes(scope))throw Error('input');
 return scope==='all'?{sql:'1=1',params:[]}:scope==='fresh'?{sql:`${alias}.first_published_at>=?`,params:[]}:{sql:`(${alias}.first_published_at IS NULL OR ${alias}.first_published_at<?)`,params:[]};
}
export const freshnessCutoff=now=>new Date(now-FRESH_DAYS*86400000).toISOString();
export function catalogFields(row,now){return{groupKey:row.group_key,discoverySeq:row.discovery_seq,firstSeenAt:row.first_seen_at,firstPublishedAt:(row.original_first_published_at??row.first_published_at)||null,moderated:!!row.report_archived,archived:!!row.report_archived||row.source_status==='unavailable'||!row.first_published_at||row.first_published_at<freshnessCutoff(now),publicationCount:row.publication_count||1,expiryDays:FRESH_DAYS};}
const sourceCheck=row=>row.source_status?{status:row.source_status,checkedAt:row.source_checked_at}:null;
export function presentCatalogRow(row,now){const job=JSON.parse(row.payload);delete job.sourcePhotos;return{...job,conditionPreview:conditionPreview(job),catalog:catalogFields(row,now),sourceCheck:sourceCheck(row)};}
export async function decorateJob(env,job,now,{sources=true}={}){
 job={...job};delete job.sourcePhotos;
 const row=await env.JOBS.prepare('SELECT c.group_key,'+reportArchiveFlag('c')+' report_archived,i.seq discovery_seq,i.first_seen_at,i.first_published_at,(SELECT status FROM job_source_checks WHERE source_url=json_extract((SELECT payload FROM jobs WHERE generation=c.generation AND id=c.job_id),\'$.sourceUrl\')) source_status,(SELECT checked_at FROM job_source_checks WHERE source_url=json_extract((SELECT payload FROM jobs WHERE generation=c.generation AND id=c.job_id),\'$.sourceUrl\')) source_checked_at,(SELECT COUNT(*) FROM job_catalog_sources s WHERE s.group_key=c.group_key) publication_count FROM job_catalog c JOIN job_catalog_identity i ON i.group_key=c.group_key WHERE c.generation=(SELECT value FROM job_meta WHERE key=\'active\') AND c.job_id=?').bind(job.id).first();
 if(!row)return{...job,conditions:advertisedConditions(job)};const result={...job,conditions:advertisedConditions(job),catalog:catalogFields(row,now),sourceCheck:sourceCheck(row)};if(job.web?.closed)result.catalog.archived=true;
 if(sources){const rows=(await env.JOBS.prepare("SELECT job_id,source_url,source_title,published_at FROM job_catalog_sources WHERE group_key=? AND source_url!='' ORDER BY published_at DESC,job_id DESC LIMIT 30").bind(row.group_key).all()).results;result.publications=rows.map(v=>({jobId:v.job_id,sourceUrl:v.source_url,sourceTitle:v.source_title,publishedAt:v.published_at}));}
 return result;
}
export function identityCommitStatements(db,generation,time){return[
 db.prepare(`INSERT INTO job_catalog_identity(group_key,first_seen_at,last_seen_at,first_published_at) SELECT group_key,?,?,MIN(NULLIF(published_at,'')) FROM job_catalog WHERE generation=? GROUP BY group_key ON CONFLICT(group_key) DO UPDATE SET last_seen_at=excluded.last_seen_at,first_published_at=CASE WHEN job_catalog_identity.first_published_at IS NULL THEN excluded.first_published_at WHEN excluded.first_published_at IS NULL THEN job_catalog_identity.first_published_at ELSE MIN(job_catalog_identity.first_published_at,excluded.first_published_at) END`).bind(time,time,generation),
 db.prepare(`INSERT INTO job_catalog_sources SELECT c.group_key,c.source_key,c.job_id,COALESCE(json_extract(j.payload,\'$.sourceUrl\'),''),COALESCE(json_extract(j.payload,'$.sourceTitle'),''),c.published_at,? FROM job_catalog c JOIN jobs j ON j.generation=c.generation AND j.id=c.job_id WHERE c.generation=? ON CONFLICT(group_key,source_key) DO UPDATE SET job_id=excluded.job_id,source_url=excluded.source_url,source_title=excluded.source_title,published_at=excluded.published_at,last_seen_at=excluded.last_seen_at`).bind(time,generation)
 ];}

// Keep complete source lines so a short preview cannot drop a negation or exception.
function conditionPreview(job){
 if(job.positions?.length>1)return [];
 const originalText=job.originalText||(job.web?job.description:'');
 const lines=originalText.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
 const heading=lines.find(line=>/\b(?:hiring|vacanc(?:y|ies)|positions?)\b|ваканси|должност|требуются/i.test(line));
 if(heading&&/\/|;|,|\s(?:and|и)\s|\s&\s/i.test(heading)&&!job.positions?.length)return [];
 const conditions=advertisedConditions({originalText});
 const scopedOrContinued=quote=>{
  const index=lines.indexOf(quote),next=lines[index+1]||'',prev=lines[index-1]||'';
  if(index<0||/^(?:only|except|unless|subject to|if |for (?!example)|but |depending on|только|кроме|при условии|если |для |но )/iu.test(next))return true;
  if(/^(?:for |only |для |только )/iu.test(prev))return true;
  const label=quote.match(/^([^:]{1,50}):/)?.[1];
  return !!label&&!/^(?:visa|accommodation|housing|english|experience|schedule|working hours|transportation?|meals?|food|виза|жильё|жилье|проживание|английский|опыт|график|транспорт|питание)(?:\s+\S+)?$/iu.test(label.trim());
 };
 return ['visa','housing','english','experience','schedule','meals','transport']
  .map(key=>conditions.find(row=>row.key===key))
  .filter(row=>row?.quote&&row.quote.length<=95&&!scopedOrContinued(row.quote))
  .filter((row,index,rows)=>rows.findIndex(v=>v.quote===row.quote)===index).slice(0,2);
}
