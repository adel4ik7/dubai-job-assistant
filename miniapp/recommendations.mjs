import{reportScope,reportArchiveFlag}from'./job-reports.mjs';
import{freshnessCutoff,decorateJob,presentCatalogRow}from'./catalog.mjs';
import{roleCriteria,recommendJob,SEARCH_CITIES,sourceKey}from'./recommendations-core.mjs';
import{digest}from'./match-core.mjs';
import{searchSetup}from'./search-setup.mjs';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join()===keys.sort().join();
const KEY="COALESCE(NULLIF(TRIM(json_extract(j.payload,'$.sourceUrl')),''),'id:'||j.id)";
export async function recommendationsApi(request,env,url,{signed,limit,body,json,now}){
  const{owner}=await signed(request,env);await limit('recommendations:'+owner,75);const db=env.JOBS;
  if(url.pathname==='/api/recommendations/setup')return searchSetup(request,db,owner,{body,json,now});
  const read=async()=>JSON.parse(await body(request,4000));
  async function settings(){const row=await db.prepare('SELECT * FROM job_recommendation_preferences WHERE owner=?').bind(owner).first();return{city:row?.city||'UAE',includeUnknownSalary:row?Boolean(row.include_unknown_salary):true,revision:row?.version||0};}
  if(url.pathname==='/api/recommendations/preferences'){
    if(request.method==='GET')return json({preferences:await settings()});
    if(request.method==='POST'){
      const value=await read();if(!exact(value,['city','includeUnknownSalary','revision'])||!SEARCH_CITIES.includes(value.city)||typeof value.includeUnknownSalary!=='boolean'||!Number.isSafeInteger(value.revision)||value.revision<0||value.revision>1000000)throw Error('input');
      let row=await db.prepare('UPDATE job_recommendation_preferences SET city=?,include_unknown_salary=?,version=version+1,updated_at=? WHERE owner=? AND version=? RETURNING version').bind(value.city,Number(value.includeUnknownSalary),now(),owner,value.revision).first();
      if(!row&&value.revision===0)row=await db.prepare('INSERT OR IGNORE INTO job_recommendation_preferences VALUES (?,?,?,1,?) RETURNING version').bind(owner,value.city,Number(value.includeUnknownSalary),now()).first();
      return row?json({preferences:{city:value.city,includeUnknownSalary:value.includeUnknownSalary,revision:row.version}}):json({error:'conflict'},409);
    }
    return json({error:'route'},404);
  }
  if(url.pathname==='/api/recommendations/hidden'&&request.method==='GET'){
    const rows=(await db.prepare('SELECT source_key,job_id,title,created_at FROM job_recommendation_hidden WHERE owner=? ORDER BY created_at DESC,source_key LIMIT 500').bind(owner).all()).results;
    return json({items:rows.map(r=>({sourceKey:r.source_key,jobId:r.job_id,title:r.title,createdAt:r.created_at}))});
  }
  if(url.pathname==='/api/recommendations/restore'&&request.method==='POST'){
    const value=await read();if(!exact(value,['sourceKey'])||typeof value.sourceKey!=='string'||!value.sourceKey||value.sourceKey.length>2048)throw Error('input');
    await db.prepare('DELETE FROM job_recommendation_hidden WHERE owner=? AND source_key=?').bind(owner,value.sourceKey).run();return json({restored:true});
  }
  if(url.pathname==='/api/recommendations/clear-hidden'&&request.method==='POST'){
    if(!exact(await read(),[]))throw Error('input');await db.prepare('DELETE FROM job_recommendation_hidden WHERE owner=?').bind(owner).run();return json({restored:true});
  }
  const generation=(await db.prepare("SELECT value FROM job_meta WHERE key='active'").first())?.value||'';
  if(url.pathname==='/api/recommendations/hide'&&request.method==='POST'){
    const value=await read();if(!exact(value,['jobId'])||!Number.isSafeInteger(value.jobId)||value.jobId<1)throw Error('input');
    const row=await db.prepare('SELECT payload FROM jobs WHERE generation=? AND id=?').bind(generation,value.jobId).first();if(!row)return json({error:'missing'},404);const job=JSON.parse(row.payload),key=sourceKey(job);
    const inserted=await db.prepare('INSERT OR IGNORE INTO job_recommendation_hidden SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM job_recommendation_hidden WHERE owner=?)<500 RETURNING source_key').bind(owner,key,job.id,job.title,now(),owner).first();
    if(!inserted&&!(await db.prepare('SELECT 1 present FROM job_recommendation_hidden WHERE owner=? AND source_key=?').bind(owner,key).first()))return json({error:'hidden_limit'},409);
    return json({hidden:true,sourceKey:key});
  }
  if(request.method!=='GET'||(url.pathname!=='/api/recommendations'&&!/^\/api\/recommendations\/job\/[1-9][0-9]*$/.test(url.pathname)))return json({error:'route'},404);
  const preferences=await settings(),profileRow=await db.prepare('SELECT payload,version FROM job_profiles WHERE owner=?').bind(owner).first(),profile=profileRow?JSON.parse(profileRow.payload):null;
  const role=profile?.desiredRole?.trim()||'',minimum=Number(profile?.desiredSalary||0),roles=roleCriteria(role),criteria={...preferences,...roles,minimum,language:request.headers.get('X-Job-Language')==='en'?'en':'ru'};
  if(!role||!roles.query)return url.pathname.includes('/job/')?json({error:'recommendation_changed'},409):json({needsProfile:true,preferences,criteria:{role,minimum,city:preferences.city},items:[],total:0,hasMore:false,page:0});
  const hidden=(await db.prepare('SELECT source_key FROM job_recommendation_hidden WHERE owner=? ORDER BY source_key').bind(owner).all()).results;
  const scope=url.searchParams.get('scope')||'fresh';if(!['fresh','archive','all'].includes(scope))throw Error('input');const moderationRevision=scope==='all'?0:(await db.prepare('SELECT COALESCE(SUM(revision),0) n FROM job_report_decisions').first()).n;const snapshot=await digest(JSON.stringify({scope,moderationRevision,day:new Date(now()).toISOString().slice(0,10),generation,profileVersion:profileRow.version,role,minimum,preferences,hidden:hidden.map(v=>v.source_key)}));
  if(url.pathname.startsWith('/api/recommendations/job/')){
    const id=Number(url.pathname.split('/').at(-1));if(!Number.isSafeInteger(id))throw Error('input');
    const row=await db.prepare('SELECT payload FROM jobs WHERE generation=? AND id=?').bind(generation,id).first();if(!row)return json({error:'missing'},404);
    const job=JSON.parse(row.payload),result=recommendJob(job,criteria);if(!result)return json({error:'recommendation_changed'},409);return json(await decorateJob(env,result,now()));
  }
  const page=Number(url.searchParams.get('page')||0);if(!Number.isInteger(page)||page<0||page>1000)throw Error('input');
  if(page>0&&url.searchParams.get('snapshot')!==snapshot)return json({error:'recommendation_changed'},409);
  const {total,items}=await selectRecommendations(env,owner,{criteria,generation,scope,time:now(),limit:12,offset:page*12});
  return json({needsProfile:false,preferences,criteria:{role,minimum,city:preferences.city},scope,snapshot,total,page,hasMore:(page+1)*12<total,items,hiddenCount:hidden.length});
}

export async function selectRecommendations(env,owner,{criteria,generation,scope='fresh',time=Date.now(),afterSeq=null,throughSeq=null,limit=12,offset=0}){
 const db=env.JOBS,{query,city,minimum,includeUnknownSalary}=criteria;
 if(!query)return{total:0,items:[]};
 const clauses=['j.generation=?','j.uae=1','jobs_search MATCH ?',`NOT EXISTS(SELECT 1 FROM job_recommendation_hidden h WHERE h.owner=? AND (h.source_key=${KEY} OR EXISTS(SELECT 1 FROM job_catalog_sources hs WHERE hs.group_key=j.group_key AND hs.source_key=h.source_key)))`],params=[generation,query,owner];
 if(scope!=='all'){clauses.push(reportScope('j',scope));params.push(freshnessCutoff(time));}
 if(afterSeq!==null){clauses.push('j.discovery_seq>?');params.push(afterSeq);}if(throughSeq!==null){clauses.push('j.discovery_seq<=?');params.push(throughSeq);}
 if(city!=='UAE'){clauses.push('EXISTS(SELECT 1 FROM json_each(j.cities) WHERE value=?)');params.push(city);}
 const known="j.currency='AED' AND (j.salary_min IS NOT NULL OR j.salary_max IS NOT NULL) AND NOT(j.salary_min IS NOT NULL AND j.salary_max IS NOT NULL AND j.salary_max<j.salary_min)";
 if(minimum){clauses.push('('+((includeUnknownSalary?'NOT('+known+') OR ':'')+'('+known+' AND COALESCE(j.salary_max,j.salary_min)>=?)')+')');params.push(minimum);}else if(!includeUnknownSalary)clauses.push('('+known+')');
 const from=' FROM job_feed_catalog j JOIN jobs_search f ON f.generation=j.generation AND CAST(f.id AS INTEGER)=j.id WHERE '+clauses.join(' AND ');
 const total=(await db.prepare('SELECT COUNT(*) n'+from).bind(...params).first()).n;
 const rows=(await db.prepare('SELECT j.payload,j.group_key,j.discovery_seq,j.first_seen_at,j.first_published_at,j.original_first_published_at,j.source_status,j.source_checked_at,j.publication_count,'+reportArchiveFlag('j')+' report_archived'+from+' ORDER BY j.first_published_at DESC,j.id DESC LIMIT ? OFFSET ?').bind(...params,limit,offset).all()).results;
 const items=rows.map(row=>recommendJob(presentCatalogRow(row,time),criteria)).filter(Boolean).map(job=>{delete job.description;delete job.originalText;return job;});return{total,items};
}
export async function notificationCandidates(env,owner,{afterSeq,throughSeq,time}){
 const db=env.JOBS,generation=(await db.prepare("SELECT value FROM job_meta WHERE key='active'").first())?.value||'',profileRow=await db.prepare('SELECT payload FROM job_profiles WHERE owner=?').bind(owner).first();
 if(!profileRow)return{total:0,items:[]};const profile=JSON.parse(profileRow.payload),prefs=await db.prepare('SELECT * FROM job_recommendation_preferences WHERE owner=?').bind(owner).first(),criteria={...roleCriteria(profile.desiredRole||''),minimum:Number(profile.desiredSalary||0),city:prefs?.city||'UAE',includeUnknownSalary:prefs?Boolean(prefs.include_unknown_salary):true};
 return selectRecommendations(env,owner,{criteria,generation,time,afterSeq,throughSeq,limit:5});
}
