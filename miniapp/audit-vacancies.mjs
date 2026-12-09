// Read-only whole-catalog audit. Only public vacancy tables and employer APIs.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {cloudQuery} from './cloud-query.mjs';
import {sourceByKey,fetchWebDetail,officialWebURL,normalizeWebJob,webId} from './web-sources.mjs';
import {isSmartClosed,smartJobURL} from './web-smart.mjs';
import {presentJob} from './presentation.mjs';
const cache=new URL('../runtime/job-audit/',import.meta.url);fs.mkdirSync(cache,{recursive:true});
const snapshotFile=new URL('snapshot.json',cache),resultFile=new URL('web-results.json',cache),started=Date.now();
const generation=(await cloudQuery("SELECT value FROM job_meta WHERE key='active'"))[0].results[0].value;
let jobs=[];
for(let offset=0;;offset+=100){const rows=(await cloudQuery('SELECT payload FROM jobs WHERE generation=? ORDER BY id LIMIT 100 OFFSET ?',[generation,offset]))[0].results;jobs.push(...rows.map(r=>JSON.parse(r.payload)));if(rows.length<100)break;}
fs.writeFileSync(snapshotFile,JSON.stringify({at:new Date().toISOString(),generation,jobs}));
const findings=[],counts={},flag=(job,code)=>{findings.push({id:job.id,source:job.web?.sourceKey||'telegram',code});counts[code]=(counts[code]||0)+1;};
const exact=new Map(),sameSource=new Map();
for(const j of jobs){
 if(!Number.isSafeInteger(j.id)||!j.title?.trim()||!j.description?.trim())flag(j,'invalid_required_fields');
 if(!Number.isFinite(Date.parse(j.publishedAt)))flag(j,'missing_publication_date');else if(Date.parse(j.publishedAt)>started+300000)flag(j,'future_date');
 if(j.salaryMin!==null&&j.salaryMax!==null&&j.salaryMin>j.salaryMax)flag(j,'reversed_salary');
 if([j.salaryMin,j.salaryMax].some(n=>n!==null&&(!Number.isFinite(n)||n<0)))flag(j,'invalid_salary');
 if((j.salaryMin!==null||j.salaryMax!==null)&&!j.currency)flag(j,'salary_currency_unknown');
 if(!j.company)flag(j,'employer_not_stated');
 if(/^Вакансия из источника$/i.test(j.title))flag(j,'role_not_extracted');
 if(!j.uae)flag(j,'outside_or_unconfirmed_uae');
 if(j.description.length<80)flag(j,'short_description');
 if(j.description.length>=12000&&!j.web)flag(j,'telegram_description_at_export_limit');
 try{const u=new URL(j.sourceUrl);if(u.protocol!=='https:'||u.username||u.password)flag(j,'unsafe_source_url');}catch{flag(j,'invalid_source_url');}
 if(j.web){
  const source=sourceByKey(j.web.sourceKey);if(!source||webId(source,j.web.remoteId)!==j.id)flag(j,'web_identity_mismatch');
  if(source&&!officialWebURL(j.sourceUrl,source,j.web.remoteId))flag(j,'employer_url_mismatch');
  if(j.applyUrl!==j.sourceUrl)flag(j,'apply_url_mismatch');
  if(['повар','официант','менеджер','администратор','водитель'].some(q=>presentJob(j,q).title!==j.title))flag(j,'official_title_replaced_in_search');
 }
 const sourceKey=j.sourceUrl;if(sameSource.has(sourceKey))flag(j,'duplicate_source_url');else sameSource.set(sourceKey,j.id);
 const fingerprint=createHash('sha256').update(JSON.stringify([j.company,j.title,j.location,j.description.normalize('NFKC').replace(/\s+/g,' ').trim()])).digest('hex');
 if(exact.has(fingerprint))flag(j,'identical_content_other_id');else exact.set(fingerprint,j.id);
}
console.log(JSON.stringify({snapshot:jobs.length,telegram:jobs.filter(j=>!j.web).length,web:jobs.filter(j=>j.web).length,staticFindings:counts}));
let saved={};try{saved=JSON.parse(fs.readFileSync(resultFile,'utf8'));}catch{}
const web=jobs.filter(j=>j.web&&!j.web.closed);let cursor=0,completed=0;
async function inspect(job){
 const source=sourceByKey(job.web.sourceKey);let detail;
 for(let attempt=0;attempt<3;attempt++){try{detail=await fetchWebDetail(source,job.web.remoteId,{url:job.sourceUrl});break;}catch(e){if(attempt===2||/^http_[34]/.test(e.message))return{id:job.id,source:source.key,status:e.message==='http_404'?'not_found':'unconfirmed',error:e.message,at:Date.now()};}}
 if(isSmartClosed(detail,source,job.web.remoteId))return{id:job.id,source:source.key,status:'closed_by_employer',at:Date.now()};
 try{
  const fresh=normalizeWebJob(detail,source),changes=['title','location','description','company','sourceUrl','publishedAt'].filter(key=>fresh[key]!==job[key]);
  return{id:job.id,source:source.key,status:'available',changes,at:Date.now(),fresh};
 }catch(e){return{id:job.id,source:source.key,status:'rejected_detail',error:e.message,at:Date.now()};}
}
await Promise.all(Array.from({length:4},async()=>{while(cursor<web.length){const job=web[cursor++];let r=saved[job.id];if(!r||started-r.at>3600000)r=await inspect(job);saved[job.id]=r;completed++;if(completed%40===0){fs.writeFileSync(resultFile,JSON.stringify(saved));console.log('Employer details checked:',completed,'/',web.length);}}}));
fs.writeFileSync(resultFile,JSON.stringify(saved));
const statuses={},changed={};for(const j of web){const r=saved[j.id];statuses[r.status]=(statuses[r.status]||0)+1;for(const key of r.changes||[])changed[key]=(changed[key]||0)+1;}
const report={startedAt:new Date(started).toISOString(),finishedAt:new Date().toISOString(),generation,total:jobs.length,telegram:jobs.filter(j=>!j.web).length,web:web.length,staticFindings:counts,findings,employerStatuses:statuses,changedEmployerFields:changed,employerIssues:web.map(j=>saved[j.id]).filter(r=>r.status!=='available').map(({fresh,...r})=>r),limits:['Availability is not proof that recruitment is ongoing or that a vacancy is genuine.','Telegram source checks are recorded separately.','Missing employer/role and duplicate candidates require evidence-based review, not automatic deletion.']};
fs.writeFileSync(new URL('./vacancy-audit.json',import.meta.url),JSON.stringify(report,null,2));
console.log(JSON.stringify({completed:true,total:report.total,employerStatuses:statuses,changedEmployerFields:changed}));
