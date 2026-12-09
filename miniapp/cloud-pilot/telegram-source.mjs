import {storePosts} from './pipeline.mjs';
export const AUTH_SOURCES=['job_in_dubai','jobking_org'];
export const MEDIA_ORIGIN='https://dubai-job-cloud-pilot.adel4ik1926.workers.dev';
export function groupPosts(source,posts,available){
 const groups=new Map();
 for(const p of posts){
  const key=p.groupedId?'album:'+p.groupedId:'post:'+p.id;
  let g=groups.get(key);if(!g){g={source,id:p.id,text:'',publishedAt:p.publishedAt,images:[],mediaError:false};groups.set(key,g);}
  g.id=Math.min(g.id,p.id);if(p.text&&!g.text.includes(p.text))g.text+=(g.text?'\n':'')+p.text;
  if(p.hasPhoto){if(p.imageHash&&available.has(p.imageHash)){const url=MEDIA_ORIGIN+'/media/'+p.imageHash;if(!g.images.includes(url))g.images.push(url);}else g.mediaError=true;}
 }
 return [...groups.values()].map(p=>({...p,text:p.text.slice(0,12000),images:p.images.slice(0,10)}));
}
export async function collectAuthenticatedSource(env,source){
 if(!AUTH_SOURCES.includes(source))throw Error('source_not_allowed');
 const db=env.JOBS,previous=await db.prepare('SELECT last_message FROM job_cloud_pilot_sources WHERE source=?').bind(source).first(),checkpoint=previous?.last_message||0;
 const eventKey='mtproto_cursor_'+source,saved=await db.prepare('SELECT value FROM job_cloud_pilot_events WHERE key=?').bind(eventKey).first();
 let cursor;try{cursor=JSON.parse(saved?.value||'null');}catch{}
 if(!cursor||cursor.checkpoint!==checkpoint||!Number.isSafeInteger(cursor.before)||!Number.isSafeInteger(cursor.newest))cursor=null;
 let before=cursor?.before||0,newest=cursor?.newest||checkpoint,received=0,changed=0,complete=false,mediaUnavailable=0;
 const saveState=async state=>db.prepare('INSERT INTO job_cloud_pilot_sources VALUES(?,?,?,?) ON CONFLICT(source) DO UPDATE SET last_message=excluded.last_message,checked_at=excluded.checked_at,state=excluded.state').bind(source,complete?newest:checkpoint,Date.now(),state).run();
 try{
  for(let page=0;page<2;page++){
   const r=await env.TELEGRAM_READER.read({source,before,minId:0});
   if(r.state!=='read')throw Error('reader_error');
   if(!r.rawCount){complete=true;break;}
   const media=(r.media||[]).filter(m=>/^[a-f0-9]{64}$/.test(m.hash)&&Number.isSafeInteger(m.bytes)&&m.bytes>0&&m.bytes<=900000&&typeof m.data==='string'&&m.data.length<=1200000);
   if(media.length)await db.batch(media.map(m=>db.prepare('INSERT INTO job_cloud_pilot_media(hash,data,bytes,created_at) SELECT ?,?,?,? WHERE (SELECT COALESCE(SUM(bytes),0) FROM job_cloud_pilot_media)+?<=67108864 ON CONFLICT(hash) DO NOTHING').bind(m.hash,m.data,m.bytes,Date.now(),m.bytes)));
   const hashes=media.map(m=>m.hash),available=new Set();
   if(hashes.length){const rows=await db.prepare('SELECT hash FROM job_cloud_pilot_media WHERE hash IN (SELECT value FROM json_each(?))').bind(JSON.stringify(hashes)).all();for(const m of rows.results)available.add(m.hash);}
   const posts=groupPosts(source,r.posts,available),stored=await storePosts(db,posts);received+=stored.received;changed+=stored.changed||0;
   const failed=posts.filter(p=>p.mediaError);mediaUnavailable+=failed.length;
   if(failed.length)await db.batch(failed.map(p=>db.prepare("UPDATE job_cloud_pilot_posts SET state='media_unavailable',result_key=NULL WHERE source=? AND message_id=?").bind(source,p.id)));
   newest=Math.max(newest,...r.posts.map(p=>p.id));
   if(!checkpoint||r.rawCount<20||r.oldest<=checkpoint){complete=true;break;}
   if(!Number.isSafeInteger(r.oldest)||r.oldest<1||before&&r.oldest>=before)throw Error('invalid_cursor');
   before=r.oldest;
  }
  if(complete)await db.prepare('DELETE FROM job_cloud_pilot_events WHERE key=?').bind(eventKey).run();
  else await db.prepare('INSERT INTO job_cloud_pilot_events VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(eventKey,JSON.stringify({checkpoint,before,newest})).run();
  await saveState(complete?'collected':'page_limit');
  return{source,state:complete?'collected':'page_limit',transport:'mtproto',received,changed,mediaUnavailable,coverage:checkpoint?'since_checkpoint':'latest_page_baseline',continuationSaved:!complete};
 }catch{complete=false;await saveState('transient_error');return{source,state:'source_error',transport:'mtproto',checkpointPreserved:true};}
}
