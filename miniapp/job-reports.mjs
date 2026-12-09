import {isJobAdmin} from './job-usage.mjs';

const reasons = new Set(['closed','contact','suspicious']);
// Source history links revised or reimported versions of the same posting.
function sameListing(left,right){
 return `(${left}=${right} OR EXISTS(
  SELECT 1 FROM job_catalog_sources x JOIN job_catalog_sources y ON y.source_key=x.source_key
  WHERE x.group_key=${left} AND y.group_key=${right} AND x.source_url!=''
 ))`;
}
export const reportArchiveFlag = alias => `EXISTS(SELECT 1 FROM job_report_decisions rd WHERE rd.archived=1 AND ${sameListing('rd.group_key',alias+'.group_key')})`;

export function reportScope(alias,scope){
 const moderated=reportArchiveFlag(alias);
 return scope==='archive'
  ? `(${moderated} OR ${alias}.first_published_at IS NULL OR ${alias}.first_published_at<?)`
  : `(NOT ${moderated} AND ${alias}.first_published_at>=?)`;
}

export async function reportApi(request,env,url,{signed,body,json,now,limit}){
 const {owner,user}=await signed(request,env);
 const admin=url.pathname==='/api/admin/reports';
 if(admin&&!isJobAdmin(env,user))return json({error:'forbidden'},403);
 await limit('job-reports:'+owner,admin?60:20);
 const db=env.JOBS;
 if(!admin&&request.method==='POST'){
  const value=JSON.parse(await body(request,2000));
  if(!value||Object.keys(value).sort().join()!=='jobId,reason'||!Number.isSafeInteger(value.jobId)||value.jobId<1||!reasons.has(value.reason))throw Error('input');
  const job=await db.prepare(`SELECT COALESCE((SELECT r.group_key FROM job_reports r WHERE ${sameListing('r.group_key','c.group_key')} ORDER BY r.id LIMIT 1),c.group_key) group_key,j.title FROM job_catalog c JOIN jobs j ON j.generation=c.generation AND j.id=c.job_id WHERE c.generation=(SELECT value FROM job_meta WHERE key='active') AND c.job_id=?`).bind(value.jobId).first();
  if(!job)return json({error:'missing'},404);
  const time=now();
  const sent=await db.prepare(`INSERT INTO job_reports(group_key,owner,reason,job_id,title,created_at)
   SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM job_reports WHERE owner=? AND created_at>?)<10
   ON CONFLICT(group_key,owner,reason) DO NOTHING RETURNING id`).bind(job.group_key,owner,value.reason,value.jobId,job.title,time,owner,time-86400000).first();
  if(sent)return json({reported:true});
  const prior=await db.prepare('SELECT 1 FROM job_reports WHERE group_key=? AND owner=? AND reason=?').bind(job.group_key,owner,value.reason).first();
  return prior?json({reported:true,duplicate:true}):json({error:'report_limit'},429);
 }
 if(admin&&request.method==='GET'){
  const kind=url.searchParams.get('kind')||'pending',page=Number(url.searchParams.get('page')||0);
  if(!['pending','archived'].includes(kind)||!Number.isInteger(page)||page<0||page>500)throw Error('input');
  const where=kind==='archived'?'d.archived=1':'COALESCE(d.archived,0)=0 AND r.id>COALESCE(d.handled_through,0)';
  const {results}=await db.prepare(`WITH grouped AS (
   SELECT r.group_key,MAX(r.id) version,COUNT(DISTINCT r.owner) reporters,
    SUM(r.reason='closed') closed,SUM(r.reason='contact') contact,SUM(r.reason='suspicious') suspicious
   FROM job_reports r LEFT JOIN job_report_decisions d ON d.group_key=r.group_key WHERE ${where} GROUP BY r.group_key
   ) SELECT g.*,r.title,r.created_at lastAt,
    (SELECT MAX(c.job_id) FROM job_catalog c WHERE ${sameListing('c.group_key','g.group_key')} AND c.generation=(SELECT value FROM job_meta WHERE key='active')) jobId
   FROM grouped g JOIN job_reports r ON r.id=g.version ORDER BY g.version DESC LIMIT 21 OFFSET ?`).bind(page*20).all();
  return json({items:results.slice(0,20),hasMore:results.length>20});
 }
 if(admin&&request.method==='POST'){
  const value=JSON.parse(await body(request,2000));
  if(!value||Object.keys(value).sort().join()!=='action,group,version'||!['archive','dismiss','restore'].includes(value.action)||typeof value.group!=='string'||!value.group||value.group.length>256||!Number.isSafeInteger(value.version)||value.version<1)throw Error('input');
  const changed=await db.prepare(`INSERT INTO job_report_decisions(group_key,handled_through,archived,updated_at,revision)
   SELECT ?,?,?,?,1 WHERE (SELECT MAX(id) FROM job_reports WHERE group_key=?)=?
    AND COALESCE((SELECT archived FROM job_report_decisions WHERE group_key=?),0)=?
    AND (?=1 OR COALESCE((SELECT handled_through FROM job_report_decisions WHERE group_key=?),0)<?)
   ON CONFLICT(group_key) DO UPDATE SET handled_through=excluded.handled_through,archived=excluded.archived,updated_at=excluded.updated_at,revision=job_report_decisions.revision+1 RETURNING archived`)
   .bind(value.group,value.version,Number(value.action==='archive'),now(),value.group,value.version,value.group,Number(value.action==='restore'),Number(value.action==='restore'),value.group,value.version).first();
  return changed?json({archived:!!changed.archived}):json({error:'report_conflict'},409);
 }
 return json({error:'route'},404);
}
