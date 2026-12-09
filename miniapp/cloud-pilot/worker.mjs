import {storePosts,processOne,dailyRun,DAILY_CAP,DAILY_NEURON_BUDGET} from './pipeline.mjs';
import {AUTH_SOURCES,collectAuthenticatedSource} from './telegram-source.mjs';
export const SOURCES=['jobs_in_dubai','mnogovacansii','dubaiprofi','job_in_dubai','dubai_job_uae','jobking_org','dubai_jobs_uae','dubaiworkfood_beverage'];
const json=(v,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'no-store'}});
export async function readLimited(response,max=1500000){const reader=response.body.getReader(),parts=[];let size=0;try{for(;;){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>max)throw Error('source_too_large');parts.push(r.value);}}finally{await reader.cancel().catch(()=>{});}const all=new Uint8Array(size);let offset=0;for(const p of parts){all.set(p,offset);offset+=p.length;}return new TextDecoder().decode(all);}
export async function probe(source){const started=Date.now();try{const response=await fetch('https://t.me/s/'+source,{redirect:'manual',signal:AbortSignal.timeout(12000),headers:{'User-Agent':'DubaiJobAssistant/1.0 (public vacancy collection)'}});if(!response.ok)return{source,ok:false,http:response.status,redirect:response.headers.get('location')};const html=await readLimited(response),ids=[...html.matchAll(/data-post="([A-Za-z0-9_]+)\/(\d+)"/g)].filter(m=>m[1].toLowerCase()===source.toLowerCase()).map(m=>Number(m[2]));return{source,ok:ids.length>0,http:response.status,posts:ids.length,oldest:Math.min(...ids)||null,newest:Math.max(...ids)||null,hasPhotos:/tgme_widget_message_photo_wrap/.test(html),elapsedMs:Date.now()-started};}catch(e){return{source,ok:false,error:e.name==='TimeoutError'?'timeout':'fetch_failed'};}}
export function photoURL(style){const match=style?.match(/background-image\s*:\s*url\(['"]?(https:\/\/[^'"()\s<>]+)['"]?\)/i);if(!match)return null;try{const u=new URL(match[1]);return /^cdn[0-9]*\.telesco\.pe$/.test(u.hostname)&&u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&u.pathname.startsWith('/file/')?u.href:null;}catch{return null;}}
const decode=s=>s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,(m,k)=>{if(k[0]==='#'){const n=k[1].toLowerCase()==='x'?parseInt(k.slice(2),16):Number(k.slice(1));return n>0&&n<=0x10ffff?String.fromCodePoint(n):' ';}return{amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '}[k.toLowerCase()]||m;});
export async function parseFeed(html,source){const posts=[];let current=null;const r=new HTMLRewriter().on('div[data-post]',{element(e){const match=e.getAttribute('data-post')?.match(/^([A-Za-z0-9_]+)\/(\d+)$/);current=match&&match[1].toLowerCase()===source.toLowerCase()?{source,id:Number(match[2]),text:'',images:[],publishedAt:''}:null;if(current)posts.push(current);}}).on('div.tgme_widget_message_text',{text(t){if(current&&current.text.length<12000)current.text+=t.text;}}).on('div.tgme_widget_message_text br',{element(){if(current)current.text+='\n';}}).on('a.tgme_widget_message_date time',{element(e){if(current)current.publishedAt=e.getAttribute('datetime')||'';}}).on('a.tgme_widget_message_photo_wrap',{element(e){const url=photoURL(e.getAttribute('style'));if(current&&url&&current.images.length<10&&!current.images.includes(url))current.images.push(url);}});
await r.transform(new Response(html)).text();return posts.map(p=>({...p,text:decode(p.text).trim(),url:'https://t.me/'+source+'/'+p.id})).filter(p=>Number.isSafeInteger(p.id)&&p.id>0&&Number.isFinite(Date.parse(p.publishedAt))&&Date.parse(p.publishedAt)<=Date.now()+300000);}
export async function collectSource(env,source,{fetcher=fetch,parse=parseFeed}={}){
 if(AUTH_SOURCES.includes(source)&&env.TELEGRAM_READER)return collectAuthenticatedSource(env,source);
 const previous=await env.JOBS.prepare('SELECT last_message FROM job_cloud_pilot_sources WHERE source=?').bind(source).first(),checkpoint=previous?.last_message||0;
 let before=null,newest=checkpoint,received=0,changed=0,complete=false;
 for(let page=0;page<5;page++){
  let r,posts;
  try{
   r=await fetcher('https://t.me/s/'+source+(before?'?before='+before:''),{redirect:'manual',signal:AbortSignal.timeout(12000)});
   if(r.ok)posts=await parse(await readLimited(r),source);
  }catch{
   await env.JOBS.prepare("INSERT INTO job_cloud_pilot_sources VALUES(?,?,?,'transient_error') ON CONFLICT(source) DO UPDATE SET checked_at=excluded.checked_at,state=excluded.state").bind(source,checkpoint,Date.now()).run();
   return{source,state:'source_error',checkpointPreserved:true};
  }
  if(!r.ok){await env.JOBS.prepare("INSERT INTO job_cloud_pilot_sources VALUES(?,?,?,'unavailable') ON CONFLICT(source) DO UPDATE SET checked_at=excluded.checked_at,state=excluded.state").bind(source,checkpoint,Date.now()).run();return{source,state:'source_unavailable',http:r.status};}
  if(!posts.length){complete=page>0;break;}
  const stored=await storePosts(env.JOBS,posts);received+=stored.received;changed+=stored.changed||0;
  newest=Math.max(newest,...posts.map(p=>p.id));const oldest=Math.min(...posts.map(p=>p.id));
  if(!checkpoint||oldest<=checkpoint){complete=true;break;}
  if(before!==null&&oldest>=before)break;before=oldest;
 }
 const state=complete?'collected':received?'page_limit':'empty';
 await env.JOBS.prepare('INSERT INTO job_cloud_pilot_sources VALUES(?,?,?,?) ON CONFLICT(source) DO UPDATE SET last_message=excluded.last_message,checked_at=excluded.checked_at,state=excluded.state').bind(source,complete?newest:checkpoint,Date.now(),state).run();
 return{source,state,received,changed,coverage:checkpoint?'since_checkpoint':'latest_page_baseline'};
}
export default {
 async scheduled(event,env,ctx){ctx.waitUntil((async()=>{await env.JOBS.prepare("INSERT INTO job_cloud_pilot_events VALUES('last_scheduled',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify({at:Date.now(),cron:event.cron,scheduledTime:event.scheduledTime})).run();await dailyRun(env);})());},
 async fetch(request,env){
  const media=new URL(request.url).pathname.match(/^\/media\/([a-f0-9]{64})$/);
  if(request.method==='GET'&&media){
   const row=await env.JOBS.prepare('SELECT data FROM job_cloud_pilot_media WHERE hash=?').bind(media[1]).first();
   if(!row)return new Response('Missing',{status:404});
   return new Response(Uint8Array.from(atob(row.data),c=>c.charCodeAt(0)),{headers:{'Content-Type':'image/jpeg','Cache-Control':'public,max-age=31536000,immutable','X-Content-Type-Options':'nosniff'}});
  }
  if(!env.PILOT_KEY||request.headers.get('Authorization')!=='Bearer '+env.PILOT_KEY)return json({error:'auth'},401);
  const path=new URL(request.url).pathname;if(request.method!=='POST')return json({error:'missing'},404);
  try{
   if(path==='/publish')return json(env.PUBLISHER?await env.PUBLISHER.run():{state:'disabled',published:0});
   if(path==='/run')return json(await dailyRun(env));
   if(path==='/step'){const v=await request.json();return json(await processOne(env,{source:v.source??null,id:v.id??null}));}
   if(path==='/status'){const posts=(await env.JOBS.prepare('SELECT source,state,COUNT(*) count FROM job_cloud_pilot_posts GROUP BY source,state').all()).results,ai=(await env.JOBS.prepare('SELECT cache_key,day,state,result,checks,usage,error FROM job_cloud_pilot_ai ORDER BY started_at DESC LIMIT 20').all()).results,runs=(await env.JOBS.prepare('SELECT * FROM job_cloud_pilot_runs ORDER BY day DESC LIMIT 3').all()).results,sources=(await env.JOBS.prepare('SELECT * FROM job_cloud_pilot_sources ORDER BY source').all()).results,events=(await env.JOBS.prepare('SELECT * FROM job_cloud_pilot_events').all()).results;const published=(await env.JOBS.prepare('SELECT COUNT(*) n FROM job_auto_publications').first()).n;return json({posts,ai,runs,sources,events,publishedToBot:published,mode:'conservative_auto',dailyCallCap:DAILY_CAP,estimatedDailyNeuronBudget:DAILY_NEURON_BUDGET});}
   if(path==='/feed'||path==='/collect'){
    const value=await request.json();if(!SOURCES.includes(value.source))return json({error:'input'},400);
    if(path==='/collect')return json(await collectSource(env,value.source));
    const r=await fetch('https://t.me/s/'+value.source,{redirect:'manual',signal:AbortSignal.timeout(12000)});
    if(!r.ok)return json({source:value.source,state:'source_unavailable',http:r.status,posts:[]});
    const posts=await parseFeed(await readLimited(r),value.source);
    if(path==='/feed')return json({source:value.source,posts});
    return json({source:value.source,state:posts.length?'collected':'empty',...await storePosts(env.JOBS,posts)});
   }
   if(path!=='/probe')return json({error:'missing'},404);const results=[];for(const source of SOURCES)results.push(await probe(source));return json({at:new Date().toISOString(),runtime:'cloudflare-workers',userSessionUsed:false,results});
  }catch{return json({error:'pilot_step_failed'},500);}
 }
};
