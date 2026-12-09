import {sourceByKey,parseManifest,webId,sourceURL,fetchPublicJSON,isPagedBoard,fetchWebBoardPage} from './web-sources.mjs';
const SIX_HOURS=21600000;

export async function acceptBoard(db,key,value,time,token,projection){
 const source=sourceByKey(key);if(!source)throw Error('invalid');
 const items=parseManifest(value,source,time);
 const existing=(await db.prepare('SELECT id,remote_id,closed,listing,missing_scans,missing_since FROM job_web_items WHERE source_key=?').bind(key).all()).results;
 const previous=new Map(existing.map(row=>[row.remote_id,row]));
 if(existing.length+items.filter(item=>!previous.has(String(item.id))).length>Math.max(200,(source.maxJobs||40)*3))throw Error('source_limit');
 if(token&&(await db.prepare('SELECT lease_token FROM job_web_sources WHERE key=?').bind(key).first())?.lease_token!==token)return{stale:true};
 const rows=items.map(item=>{
   const old=previous.get(String(item.id));if(!item.publishedAt&&old?.listing)item.publishedAt=JSON.parse(old.listing).publishedAt||'';
   return{id:webId(source,item.id),remote:String(item.id),listing:JSON.stringify(item),version:item.updatedAt||JSON.stringify(item)};
 });
 const encoded=JSON.stringify(rows),fence=token?' AND EXISTS(SELECT 1 FROM job_web_sources WHERE key=? AND lease_token=?)':'',args=token?[key,token]:[];
 // Set-based writes keep large complete manifests within D1 query limits. An ID
 // hash collision fails the transaction instead of replacing a different job.
 const marriott=source.provider==='marriott';
 const closedValue=marriott?'job_web_items.closed':'0';
 const closedOnMissing=marriott?'0':'1';
 const keepClosed=marriott?' AND NOT(job_web_items.closed=1 AND job_web_items.missing_scans=0 AND job_web_items.listing_version=excluded.listing_version)':'';
 const statements=[
 db.prepare(`INSERT INTO job_web_items(id,source_key,remote_id,listing,listing_version,first_seen,next_detail)
 SELECT json_extract(j.value,'$.id'),?,json_extract(j.value,'$.remote'),json_extract(j.value,'$.listing'),json_extract(j.value,'$.version'),?,0 FROM json_each(?) j WHERE 1=1${fence}
 ON CONFLICT(source_key,remote_id) DO UPDATE SET listing=excluded.listing,listing_version=excluded.listing_version,missing_scans=0,missing_since=NULL,closed=${closedValue},next_detail=CASE WHEN job_web_items.listing_version!=excluded.listing_version OR job_web_items.missing_scans>0 OR job_web_items.closed=1 THEN 0 ELSE job_web_items.next_detail END
 WHERE (job_web_items.listing!=excluded.listing OR job_web_items.listing_version!=excluded.listing_version OR job_web_items.missing_scans!=0 OR job_web_items.closed!=0)${keepClosed}`).bind(key,time,encoded,...args),
 db.prepare(`UPDATE job_web_items SET next_detail=CASE WHEN source_key='marriott' AND missing_scans>0 AND missing_since IS NOT NULL THEN MIN(next_detail,missing_since+21600000) ELSE next_detail END,missing_scans=missing_scans+1,missing_since=COALESCE(missing_since,?),closed=CASE WHEN missing_scans+1>=2 AND ?-COALESCE(missing_since,?)>=? THEN ${closedOnMissing} ELSE closed END WHERE source_key=? AND (closed=0 OR (source_key='marriott' AND missing_scans=0)) AND remote_id NOT IN(SELECT json_extract(value,'$.remote') FROM json_each(?))${fence}`).bind(time,time,time,SIX_HOURS,key,encoded,...args),
 ];
 const present=new Set(rows.map(row=>row.remote));
 // Only a visible closure/reopening needs projection. A first missing scan
 // changes internal evidence, not the public job. Never rewrite an entire board.
 const changed=[];for(const row of existing){
   const reopened=row.closed&&present.has(row.remote_id)&&!marriott;
   const closed=!marriott&&!row.closed&&!present.has(row.remote_id)&&row.missing_scans+1>=2&&time-(row.missing_since??time)>=SIX_HOURS;
   if(reopened||closed)changed.push(row.id);
 }
 if(changed.length)statements.push(...projection(db,{ids:changed,time}));
 statements.push(db.prepare(`UPDATE job_web_sources SET checked_at=?,last_success=?,next_check=?,failures=0,last_error=NULL,eligible_count=?,lease_token=NULL,lease_until=0 WHERE key=?${token?' AND lease_token=?':''}`).bind(time,time,time+SIX_HOURS,items.length,key,...(token?[token]:[])));
 await db.batch(statements);return{count:items.length};
}

export async function fetchBoardStep(db,source,time,token,fetcher){
 if(!isPagedBoard(source))return{complete:true,value:await fetchPublicJSON(sourceURL(source),{fetcher})};
 let scan=await db.prepare('SELECT * FROM job_web_scans WHERE source_key=?').bind(source.key).first();
 if(scan&&time-scan.started_at>(source.provider==="marriott"?60:180)*60000)scan=null;
 const offset=scan?.next_offset||0;
 let data;
 try{data=await fetchWebBoardPage(source,offset,fetcher);}
 catch(error){if(source.provider==='marriott'&&scan)await db.prepare('DELETE FROM job_web_scans WHERE source_key=? AND EXISTS(SELECT 1 FROM job_web_sources WHERE key=? AND lease_token=?)').bind(source.key,source.key,token).run();throw error;}
 const page=data.content;
 if(scan&&data.totalFound!==scan.total){await db.prepare('DELETE FROM job_web_scans WHERE source_key=?').bind(source.key).run();throw Error('invalid');}
 const content=[...(scan?JSON.parse(scan.items):[]),...page];
 if(new Set(content.map(row=>row.id)).size!==content.length){await db.prepare('DELETE FROM job_web_scans WHERE source_key=?').bind(source.key).run();throw Error('invalid');}
 if(content.length===data.totalFound)return{complete:true,value:{totalFound:data.totalFound,content}};
 await db.batch([
  db.prepare('INSERT INTO job_web_scans(source_key,started_at,total,next_offset,items) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM job_web_sources WHERE key=? AND lease_token=?) ON CONFLICT(source_key) DO UPDATE SET started_at=excluded.started_at,total=excluded.total,next_offset=excluded.next_offset,items=excluded.items').bind(source.key,scan?.started_at||time,data.totalFound,offset+page.length,JSON.stringify(content),source.key,token),
  db.prepare('UPDATE job_web_sources SET checked_at=?,next_check=?,lease_token=NULL,lease_until=0 WHERE key=? AND lease_token=?').bind(time,time,source.key,token),
 ]);
 return{complete:false,received:content.length,total:data.totalFound};
}
