import{reportArchiveFlag}from'./job-reports.mjs';
import{notificationCandidates}from'./recommendations.mjs';import{usageEvent}from'./job-usage.mjs';
export const NOTIFICATION_CONSENT='job-daily-v1';
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join()===keys.sort().join();
export function nextDue(time,minute,offset){const shifted=time+offset*60000,base=Math.floor(shifted/86400000)*86400000-offset*60000,candidate=base+minute*60000;return candidate>time?candidate:candidate+86400000;}
export const offsetLabel=offset=>'UTC'+(offset>=0?'+':'−')+String(Math.floor(Math.abs(offset)/60)).padStart(2,'0')+':'+String(Math.abs(offset)%60).padStart(2,'0');
const localDay=(time,offset)=>new Date(time+offset*60000).toISOString().slice(0,10);
const meta=row=>({enabled:!!row?.enabled,time:row?String(Math.floor(row.minute_of_day/60)).padStart(2,'0')+':'+String(row.minute_of_day%60).padStart(2,'0'):'09:00',utcOffset:row?.utc_offset??240,revision:row?.version||0,nextDue:row?.enabled?row.next_due:null,status:row?.status||'disabled'});
async function globalSlot(db,time){const day=new Date(time).toISOString().slice(0,10);return db.prepare('INSERT INTO job_notification_global VALUES(?,1) ON CONFLICT(day) DO UPDATE SET attempts=attempts+1 WHERE attempts<300 RETURNING attempts').bind(day).first();}
export async function notificationsApi(request,env,url,{signed,body,json,now,limit,call}){
 const identity=await signed(request,env);await limit('notifications:'+identity.owner,20);const db=env.JOBS,time=now(),row=await db.prepare('SELECT * FROM job_notifications WHERE owner=?').bind(identity.owner).first();
 if(url.pathname==='/api/notifications'&&request.method==='GET'){const last=await db.prepare('SELECT day,state,at,count,error FROM job_notification_deliveries WHERE owner=? ORDER BY at DESC LIMIT 1').bind(identity.owner).first();return json({subscription:meta(row),lastDelivery:last||null,consentVersion:NOTIFICATION_CONSENT});}
 if(request.method!=='POST')return json({error:'route'},404);const value=JSON.parse(await body(request,2000));
 if(url.pathname==='/api/notifications/test'){
  if(!exact(value,['revision'])||!row?.enabled||value.revision!==row.version)return json({error:'notification_changed'},409);
  const day=new Date(time).toISOString().slice(0,10),slot=await db.prepare('INSERT INTO job_notification_tests VALUES(?,?,1,?) ON CONFLICT(owner,day) DO UPDATE SET count=count+1,last_at=excluded.last_at WHERE count<3 AND last_at<? RETURNING count').bind(identity.owner,day,time,time-600000).first();if(!slot||!await globalSlot(db,time))return json({error:'notification_limit'},429);
  const current=await db.prepare('SELECT enabled,version FROM job_notifications WHERE owner=?').bind(identity.owner).first();if(!current?.enabled||current.version!==row.version)return json({error:'notification_changed'},409);
  try{const sent=await call(env,'sendMessage',{chat_id:Number(identity.user.id),text:'Тест Job Assistant: связь с ботом работает.\nПодборка новых подходящих объявлений — в '+meta(row).time+' ('+offsetLabel(row.utc_offset)+'), только если после включения или предыдущей проверки появились новые совпадения.\nОтключить: /stop',reply_markup:{inline_keyboard:[[{text:'Открыть «Для тебя»',web_app:{url:'https://dubai-job-assistant.adel4ik1926.workers.dev/app?feed=personal'}}]]}});if(!sent.ok)return json({error:'notification_send'},503);await usageEvent(env,identity,'notification_test',time);return json({sent:true});}catch{return json({error:'notification_uncertain'},503);}
 }
 if(url.pathname!=='/api/notifications')return json({error:'route'},404);
 if(!exact(value,['enabled','time','utcOffset','revision','consentVersion'])||typeof value.enabled!=='boolean'||!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(value.time)||!Number.isInteger(value.utcOffset)||value.utcOffset< -720||value.utcOffset>840||value.utcOffset%15!==0||!Number.isSafeInteger(value.revision)||value.revision<0||value.consentVersion!==NOTIFICATION_CONSENT)throw Error('input');
 if((row?.version||0)!==value.revision)return json({error:'conflict'},409);
 const minute=Number(value.time.slice(0,2))*60+Number(value.time.slice(3));
 if(value.enabled){const profile=await db.prepare('SELECT payload FROM job_profiles WHERE owner=?').bind(identity.owner).first();if(!profile||!JSON.parse(profile.payload).desiredRole?.trim())return json({error:'notification_profile'},409);const chat=await call(env,'getChat',{chat_id:Number(identity.user.id)});if(!chat.ok||chat.result?.type!=='private'||String(chat.result.id)!==String(identity.user.id))return json({error:'notification_start_bot'},409);}
 const cursor=(await db.prepare('SELECT COALESCE(MAX(seq),0) n FROM job_catalog_identity').first()).n,baseline=value.enabled&&!row?.enabled?cursor:row?.cursor_seq??cursor;
 const due=nextDue(time,minute,value.utcOffset),status=value.enabled?'enabled':'disabled';
 let saved=await db.prepare('UPDATE job_notifications SET enabled=?,minute_of_day=?,utc_offset=?,cursor_seq=?,next_due=?,version=version+1,updated_at=?,status=? WHERE owner=? AND version=? RETURNING *').bind(Number(value.enabled),minute,value.utcOffset,baseline,due,time,status,identity.owner,value.revision).first();
 if(!saved&&value.revision===0)saved=await db.prepare('INSERT OR IGNORE INTO job_notifications VALUES(?,?,?,?,?,?,?,1,?,?) RETURNING *').bind(identity.owner,String(identity.user.id),Number(value.enabled),minute,value.utcOffset,baseline,due,time,status).first();
 if(!saved)return json({error:'conflict'},409);await usageEvent(env,identity,value.enabled?'notifications_enable':'notifications_disable',time);return json({subscription:meta(saved)});
}
function digestText(items,total){const lines=['Новые вакансии для тебя · Job Assistant',''];for(const[jobIndex,job]of items.entries()){const salary=job.currency==='AED'&&(job.salaryMin!==null||job.salaryMax!==null)?(job.salaryMin!==null?'от '+job.salaryMin:'до '+job.salaryMax)+' AED':'зарплату уточни';lines.push((jobIndex+1)+'. '+job.title.slice(0,130),[job.company?.slice(0,60),job.location?.slice(0,50),salary].filter(Boolean).join(' · '),'');}if(total>items.length)lines.push('Ещё '+(total-items.length)+' — в приложении.');lines.push('Это новые объявления в базе, не подтверждение открытого набора.','Отключить уведомления: /stop');return lines.join('\n').slice(0,3800);}
export async function runNotifications(env,{call,now=Date.now}={}){
 const db=env.JOBS,time=now();await db.prepare("INSERT INTO job_operational_settings VALUES('last_scheduler',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify({at:time,state:'running'})).run();
 await db.prepare('DELETE FROM job_usage_client_events WHERE at<?').bind(time-7*86400000).run();await db.prepare('DELETE FROM job_usage_daily WHERE day<?').bind(new Date(time-90*86400000).toISOString().slice(0,10)).run();
 const due=(await db.prepare('SELECT * FROM job_notifications WHERE enabled=1 AND next_due<=? ORDER BY next_due LIMIT 10').bind(time).all()).results;
 const report={at:time,state:'ok',checked:due.length,sent:0,empty:0,failed:0,unknown:0};
 for(const row of due){
  const day=localDay(time,row.utc_offset),next=nextDue(time,row.minute_of_day,row.utc_offset),upper=(await db.prepare('SELECT COALESCE(MAX(seq),0) n FROM job_catalog_identity').first()).n;
  const old=await db.prepare('SELECT * FROM job_notification_deliveries WHERE owner=? AND day=?').bind(row.owner,day).first();
  if(old&&['sent','empty','unknown','cancelled'].includes(old.state)){await db.prepare('UPDATE job_notifications SET next_due=? WHERE owner=? AND version=?').bind(next,row.owner,row.version).run();continue;}
  if(old?.state==='claimed'){
   if(time-old.at<120000)continue;await db.prepare("UPDATE job_notification_deliveries SET state='unknown',error='interrupted',at=? WHERE owner=? AND day=? AND state='claimed'").bind(time,row.owner,day).run();await db.prepare("UPDATE job_notifications SET next_due=?,cursor_seq=MAX(cursor_seq,?),status='delivery_uncertain' WHERE owner=? AND version=?").bind(next,old.upper_seq,row.owner,row.version).run();report.unknown++;continue;
  }
  const claimed=await db.prepare("INSERT INTO job_notification_deliveries VALUES(?,?,'claimed',1,?,?,0,NULL) ON CONFLICT(owner,day) DO UPDATE SET state='claimed',attempts=attempts+1,at=excluded.at,upper_seq=excluded.upper_seq,error=NULL WHERE state='failed' AND attempts<3 RETURNING attempts").bind(row.owner,day,time,upper).first();
  if(!claimed){await db.prepare('UPDATE job_notifications SET next_due=? WHERE owner=? AND version=?').bind(next,row.owner,row.version).run();continue;}
  let outcome='empty',error=null,count=0,retryAt=next,advance=true,disable=false;
  try{
   const selected=await notificationCandidates(env,row.owner,{afterSeq:row.cursor_seq,throughSeq:upper,time});count=selected.total;
   if(selected.items.length){
    const current=await db.prepare('SELECT enabled,version FROM job_notifications WHERE owner=?').bind(row.owner).first();
    if(!current?.enabled||current.version!==row.version){outcome='cancelled';advance=false;}
    else if(!await globalSlot(db,time)){outcome='failed';error='global_limit';retryAt=time+3600000;advance=false;}
    else{
     // Check subscriber settings and moderation together after the quota wait.
     const ids=selected.items.map(item=>item.id);
     const {results:allowed}=await db.prepare(`SELECT c.job_id FROM job_notifications n
      LEFT JOIN job_catalog c ON c.generation=(SELECT value FROM job_meta WHERE key='active')
       AND c.job_id IN (SELECT value FROM json_each(?)) AND NOT ${reportArchiveFlag('c')}
      WHERE n.owner=? AND n.enabled=1 AND n.version=?`).bind(JSON.stringify(ids),row.owner,row.version).all();
     const available=new Set(allowed.map(item=>item.job_id)),items=selected.items.filter(item=>available.has(item.id));
     count=Math.max(0,selected.total-(selected.items.length-items.length));
     if(!allowed.length){outcome='cancelled';advance=false;}
     else if(items.length){
     let sent;try{sent=await call(env,'sendMessage',{chat_id:Number(row.chat_id),text:digestText(items,count),reply_markup:{inline_keyboard:[[{text:'Открыть подборку',web_app:{url:'https://dubai-job-assistant.adel4ik1926.workers.dev/app?feed=personal'}}]]}});}catch{outcome='unknown';error='network_uncertain';}
     if(sent){if(sent.ok){outcome='sent';report.sent++;}else if(sent.errorCode===403||sent.errorCode===400){outcome='failed';error='bot_unavailable';disable=true;}else{outcome='failed';error=sent.errorCode===429?'rate_limit':'telegram_error';advance=false;retryAt=time+Math.max(60000,Math.min(3600000,(Number(sent.retryAfter)||60)*1000));}}
     }else count=0;
    }
   }
  }catch{outcome='failed';error='processing_error';advance=false;retryAt=time+60000;}
  if(claimed.attempts>=3&&outcome==='failed'){retryAt=next;advance=true;}
  await db.prepare('UPDATE job_notification_deliveries SET state=?,at=?,count=?,error=? WHERE owner=? AND day=?').bind(outcome,time,count,error,row.owner,day).run();
  await db.prepare('UPDATE job_notifications SET enabled=CASE WHEN ? THEN 0 ELSE enabled END,next_due=?,cursor_seq=CASE WHEN ? THEN MAX(cursor_seq,?) ELSE cursor_seq END,status=? WHERE owner=? AND version=?').bind(Number(disable),retryAt,Number(advance),upper,disable?'bot_unavailable':outcome,row.owner,row.version).run();
  if(outcome==='empty')report.empty++;if(outcome==='failed')report.failed++;if(outcome==='unknown')report.unknown++;
 }
 await db.prepare("INSERT INTO job_operational_settings VALUES('last_scheduler',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify(report)).run();return report;
}
