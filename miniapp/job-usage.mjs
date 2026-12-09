export const isJobAdmin=(env,user)=>/^[1-9][0-9]{4,15}$/.test(String(env.ADMIN_TELEGRAM_ID||''))&&String(user?.id)===String(env.ADMIN_TELEGRAM_ID);
const clientTypes=new Set(['app_open','screen_jobs','screen_for_you','screen_saved','screen_applications','screen_cv','screen_profile']);
export async function usageEvent(env,identity,type,time){
 if(!identity||isJobAdmin(env,identity.user))return;
 const day=new Date(time).toISOString().slice(0,10),owner=identity.owner,db=env.JOBS;
 try{await db.batch([db.prepare('INSERT INTO job_usage_users VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET last_seen=MAX(last_seen,excluded.last_seen)').bind(owner,time,time),db.prepare('INSERT INTO job_usage_daily VALUES(?,?,?,1,?) ON CONFLICT(owner,day,type) DO UPDATE SET count=MIN(count+1,1000),last_at=excluded.last_at').bind(owner,day,type,time)]);}catch{/* Activity accounting must never fail a completed user action. */}
}
export async function usageApi(request,env,{signed,body,json,now,limit}){
 const identity=await signed(request,env);await limit('usage:'+identity.owner,20);if(request.method!=='POST')return json({error:'route'},404);
 const value=JSON.parse(await body(request,2000));if(!value||Object.keys(value).sort().join()!=='eventId,type'||!clientTypes.has(value.type)||!/^[a-f0-9-]{36}$/.test(value.eventId))throw Error('input');
 if(isJobAdmin(env,identity.user))return json({recorded:false,ownerExcluded:true});
 const time=now(),start=Math.floor(time/86400000)*86400000;
 const added=await env.JOBS.prepare('INSERT OR IGNORE INTO job_usage_client_events SELECT ?,?,? WHERE (SELECT COUNT(*) FROM job_usage_client_events WHERE owner=? AND at>=?)<500 RETURNING event_id').bind(identity.owner,value.eventId,time,identity.owner,start).first();if(added)await usageEvent(env,identity,value.type,time);return json({recorded:!!added});
}
export async function observeApi(env,identity,request,response,time){
 if(!identity||!response.ok)return;const url=new URL(request.url),path=url.pathname,method=request.method;let type;
 if(path==='/api/jobs'&&url.searchParams.get('q'))type='search';
 else if(/^\/api\/(?:job\/[1-9][0-9]*|recommendations\/job\/[1-9][0-9]*)$/.test(path)&&method==='GET')type='job_view';
 else if(path==='/api/recommendations'&&method==='GET')type='for_you_load';
 else if(path==='/api/saved'&&method==='POST')type='saved_change';
 else if(path==='/api/profile'&&method==='POST')type='profile_save';
 else if(path==='/api/cvs'&&method==='POST')type='cv_create';
 else if(path==='/api/cvs/upload'&&method==='POST')type='cv_upload';
 else if(/^\/api\/cvs\/[^/]+\/download$/.test(path))type='cv_download';
 else if(path==='/api/applications'&&method==='POST')type='application_open_or_create';
 else if(/^\/api\/applications\/[^/]+$/.test(path)&&method==='POST')type='application_save';
 else if(path==='/api/match/run'&&method==='POST')type='ai_match_ready';
 else if(path==='/api/letter/run'&&method==='POST')type='ai_letter_ready';
 else if(path==='/api/recommendations/hide'&&method==='POST')type='recommendation_hide';
 if(type)await usageEvent(env,identity,type,time);
}
