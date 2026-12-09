import{isJobAdmin}from'./job-usage.mjs';import{freshnessCutoff}from'./catalog.mjs';
export async function adminApi(request,env,url,{signed,json,now,limit}){
 const identity=await signed(request,env);if(!isJobAdmin(env,identity.user))return json({error:'forbidden'},403);await limit('admin:'+identity.owner,20);
 if(request.method!=='GET'||url.pathname!=='/api/admin/stats')return json({error:'route'},404);const days=Number(url.searchParams.get('days')||7);if(![7,30,90].includes(days))throw Error('input');
 const time=now(),today=new Date(time).toISOString().slice(0,10),from=new Date(Date.parse(today+'T00:00:00Z')-(days-1)*86400000).toISOString().slice(0,10),db=env.JOBS;
 const active=(await db.prepare("SELECT value FROM job_meta WHERE key='active'").first())?.value||'';
 const users=await db.prepare('SELECT COUNT(DISTINCT owner) activeUsers,COALESCE(SUM(count),0) actions FROM job_usage_daily WHERE day>=?').bind(from).first();
 const newcomers=await db.prepare('SELECT COUNT(*) count FROM job_usage_users WHERE first_seen>=?').bind(Date.parse(from+'T00:00:00Z')).first();
 const daily=(await db.prepare('SELECT day,COUNT(DISTINCT owner) users,SUM(count) actions FROM job_usage_daily WHERE day>=? GROUP BY day ORDER BY day').bind(from).all()).results;
 const actions=(await db.prepare('SELECT type,SUM(count) actions,COUNT(DISTINCT owner) users FROM job_usage_daily WHERE day>=? GROUP BY type ORDER BY actions DESC').bind(from).all()).results;
 const catalog=await db.prepare('SELECT COUNT(*) uniqueAnnouncements,SUM(CASE WHEN first_published_at>=? THEN 1 ELSE 0 END) fresh FROM job_feed_catalog WHERE generation=?').bind(freshnessCutoff(time),active).first();
 catalog.rawPublications=(await db.prepare('SELECT COUNT(*) n FROM jobs WHERE generation=?').bind(active).first()).n;catalog.fresh=Number(catalog.fresh||0);catalog.archived=catalog.uniqueAnnouncements-catalog.fresh;catalog.collapsed=catalog.rawPublications-catalog.uniqueAnnouncements;
 const cloud={};for(const[key,table]of[['profiles','job_profiles'],['cvs','job_cvs'],['applications','job_applications'],['favourites','job_saved']])cloud[key]=(await db.prepare('SELECT COUNT(*) n FROM '+table).first()).n;
 const notifications=await db.prepare("SELECT COUNT(*) total,COALESCE(SUM(CASE WHEN enabled=1 THEN 1 ELSE 0 END),0) enabled FROM job_notifications").first();
 notifications.deliveries=(await db.prepare('SELECT state,COUNT(*) count FROM job_notification_deliveries WHERE day>=? GROUP BY state').bind(from).all()).results;
 const imports=await db.prepare('SELECT exported_at,created_at,total FROM job_imports WHERE id=?').bind(active).first(),settings=(await db.prepare('SELECT key,value FROM job_operational_settings').all()).results;
 const webSources=(await db.prepare('SELECT key,company,enabled,checked_at,last_success,failures,last_error,eligible_count FROM job_web_sources ORDER BY key').all()).results;const webCounts=await db.prepare('SELECT COUNT(*) total,SUM(CASE WHEN closed=0 AND payload IS NOT NULL THEN 1 ELSE 0 END) open FROM job_web_items').first();
 return json({web:{sources:webSources,counts:webCounts,scheduler:settings.find(v=>v.key==='last_web_scheduler')?.value?JSON.parse(settings.find(v=>v.key==='last_web_scheduler').value):null},days,timezone:'UTC',from,to:time,trackingStartedAt:Number(settings.find(v=>v.key==='usage_started_at')?.value||time),ownerExcluded:true,users:{...users,newUsers:newcomers.count},daily,actions,catalog,cloud,notifications,imports:imports||null,scheduler:settings.find(v=>v.key==='last_scheduler')?.value?JSON.parse(settings.find(v=>v.key==='last_scheduler').value):null});
}
