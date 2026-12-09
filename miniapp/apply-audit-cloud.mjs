import fs from 'node:fs';
import {cloudQuery} from './cloud-query.mjs';
import {cloudDB as db} from './cloud-db.mjs';
import {sourceByKey,fetchWebDetail,officialWebURL} from './web-sources.mjs';
import {storeWebJob} from './web-import.mjs';
const snapshot=JSON.parse(fs.readFileSync(new URL('../runtime/job-audit/snapshot.json',import.meta.url),'utf8'));
const telegram=JSON.parse(fs.readFileSync(new URL('./telegram-audit.json',import.meta.url),'utf8'));
const employer=JSON.parse(fs.readFileSync(new URL('../runtime/job-audit/web-results.json',import.meta.url),'utf8'));
if(telegram.generation!==snapshot.generation||telegram.results.length!==snapshot.jobs.filter(j=>!j.web).length)throw Error('Incomplete or different Telegram audit');
const rows=telegram.results.map(result=>{
 const job=snapshot.jobs.find(j=>j.id===result.id);
 if(!['available','deleted_or_unavailable'].includes(result.status))throw Error('Unconfirmed post cannot be automatically archived');
 return{url:job.sourceUrl,status:result.status==='deleted_or_unavailable'?'unavailable':result.captionChanged?'changed':'available',at:Date.parse(telegram.checkedAt)};
});
const before=(await cloudQuery("SELECT (SELECT COUNT(*) FROM job_profiles) profiles,(SELECT COUNT(*) FROM job_cvs) cvs,(SELECT COUNT(*) FROM job_saved) saved,(SELECT COUNT(*) FROM job_applications) applications"))[0].results[0];
await cloudQuery(fs.readFileSync(new URL('./source-checks-schema.sql',import.meta.url),'utf8'));
await cloudQuery("INSERT INTO job_source_checks(source_url,status,checked_at) SELECT json_extract(value,'$.url'),json_extract(value,'$.status'),json_extract(value,'$.at') FROM json_each(?) WHERE 1=1 ON CONFLICT(source_url) DO UPDATE SET status=excluded.status,checked_at=excluded.checked_at",[JSON.stringify(rows)]);
const updates=[];
for(const result of Object.values(employer).filter(r=>r.status==='closed_by_employer'||r.status==='available'&&r.changes?.length)){
 const row=await db.prepare('SELECT listing,lease_until FROM job_web_items WHERE id=?').bind(result.id).first();
 if(row.lease_until>Date.now())throw Error('Live collector owns this row; retry after its lease');
 const source=sourceByKey(result.source),listing=JSON.parse(row.listing),detail=await fetchWebDetail(source,listing.id,listing);
 await storeWebJob(db,source,listing,detail,Date.now());updates.push({id:result.id,reason:result.status,fields:result.changes||[]});
}
const after=(await cloudQuery("SELECT (SELECT COUNT(*) FROM job_profiles) profiles,(SELECT COUNT(*) FROM job_cvs) cvs,(SELECT COUNT(*) FROM job_saved) saved,(SELECT COUNT(*) FROM job_applications) applications"))[0].results[0];
if(JSON.stringify(before)!==JSON.stringify(after))throw Error('Private aggregate changed during public-only repair; inspect concurrent activity');
const report={at:new Date().toISOString(),sourceChecks:rows.length,archivedUnavailable:rows.filter(r=>r.status==='unavailable').length,changedSources:rows.filter(r=>r.status==='changed').length,employerUpdates:updates,privateCountsBefore:before,privateCountsAfter:after};
fs.writeFileSync(new URL('./vacancy-audit-repairs.json',import.meta.url),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
