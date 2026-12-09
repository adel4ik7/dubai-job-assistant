// First population of new, disabled public sources; existing sources are untouched.
import fs from 'node:fs';
import {cloudQuery} from './cloud-query.mjs';
import {cloudDB as db} from './cloud-db.mjs';
import {WEB_SOURCES,sourceURL,fetchPublicJSON,fetchWebDetail,fetchWebBoardPage,isPagedBoard,verifiedWebClosure,normalizeWebJob} from './web-sources.mjs';
import {acceptManifest,webProjectionStatements} from './web-import.mjs';
import {vacancySearchText} from './presentation.mjs';
const startedAt=new Date().toISOString(),reports=[];
const keys=process.argv.slice(2);
const sources=keys.length?WEB_SOURCES.filter(source=>keys.includes(source.key)):WEB_SOURCES.slice(2,9);
if(keys.length&&sources.length!==new Set(keys).size)throw Error('Unknown source key');
for(const source of sources){
 const state=await db.prepare('SELECT enabled FROM job_web_sources WHERE key=?').bind(source.key).first();
 if(!state||state.enabled)throw Error('Bootstrap requires an existing disabled source: '+source.key);
 let manifest;
 if(isPagedBoard(source)){
  let total=null,content=[];
  do{
   const value=await fetchWebBoardPage(source,content.length),page=value.content;
   if(total!==null&&total!==value.totalFound)throw Error('Board changed during pagination; retry bootstrap');
   total=value.totalFound;content.push(...page);
  }while(content.length<total);
  manifest={totalFound:total,content};
 }else manifest=await fetchPublicJSON(sourceURL(source));
 const accepted=await acceptManifest(db,source.key,manifest,Date.now());
 const rows=(await db.prepare('SELECT id,remote_id,listing,listing_version FROM job_web_items WHERE source_key=? AND closed=0 AND missing_scans=0 AND (payload IS NULL OR rendered_version!=listing_version)').bind(source.key).all()).results;
 let imported=0,closed=0;const failures=[];
 for(let start=0;start<rows.length;start+=8){
  const batch=rows.slice(start,start+8),values=[];
  // Four simultaneous bounded public GETs; database publication remains sequential.
  for(let offset=0;offset<batch.length;offset+=4){
   const result=await Promise.allSettled(batch.slice(offset,offset+4).map(async row=>{
    let detail;
    for(let attempt=0;attempt<3;attempt++){
     try{detail=await fetchWebDetail(source,row.remote_id,JSON.parse(row.listing));break;}
     catch(error){if(attempt===2||/^http_[34]/.test(error.message))throw error;}
    }
    if(verifiedWebClosure(detail,source,row.remote_id,Date.now()))return{row,closed:true};
    const job=normalizeWebJob(detail,source);
    if(job.id!==row.id)throw Error('identity');
    return{row,job};
   }));
   for(let i=0;i<result.length;i++){const r=result[i];if(r.status==='fulfilled')values.push(r.value);else failures.push({id:batch[offset+i].remote_id,error:r.reason?.message||'unavailable'});}
  }
  const statements=[];
  for(const {row,job,closed:inactive} of values){
   if(inactive){statements.push(db.prepare('UPDATE job_web_items SET closed=1,verified_at=?,next_detail=? WHERE id=? AND listing_version=?').bind(Date.now(),Date.now()+7*86400000,row.id,row.listing_version),...webProjectionStatements(db,{id:row.id}));closed++;continue;}
   const normalize=value=>value.normalize('NFKC').toLowerCase().replace(/ё/g,'е');
   statements.push(db.prepare('UPDATE job_web_items SET payload=?,rendered_version=?,verified_at=?,next_detail=?,failures=0,last_error=NULL,search_title=?,search_company=?,search_body=? WHERE id=? AND listing_version=? AND closed=0 AND EXISTS(SELECT 1 FROM job_web_sources WHERE key=? AND enabled=0)').bind(JSON.stringify(job),row.listing_version,job.web.verifiedAt,Date.now()+(isPagedBoard(source)?7*86400000:86400000),normalize(job.title),normalize(job.company),normalize(vacancySearchText(job.description)),row.id,row.listing_version,source.key));
   statements.push(...webProjectionStatements(db,{id:row.id,time:Date.now()}));
  }
  if(statements.length)await db.batch(statements);
  imported+=values.filter(v=>v.job).length;
  if(start%80===0)console.log(JSON.stringify({source:source.key,imported,total:rows.length}));
 }
 const report={source:source.key,eligible:accepted.count,imported,closed,failures};reports.push(report);
 fs.writeFileSync(new URL('./web-expansion-population.json',import.meta.url),JSON.stringify({startedAt,reports},null,2));
 console.log(JSON.stringify(report));
}
if(reports.some(r=>r.failures.length))throw Error('Some public details could not be imported; rerun to retry only incomplete jobs');
console.log('Public source population completed; enable only after deploying both updated Workers.');
