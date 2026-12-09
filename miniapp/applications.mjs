import {extractContacts} from './contacts.mjs';
export const APPLICATION_STATUSES=['planned','sent','interview','offer','rejected','closed'];
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join()===keys.sort().join();
const idOK=id=>typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id);
const clean=(s,max)=>typeof s==='string'&&s.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s);
const record=row=>({id:row.id,jobId:row.job_id,role:row.role,job:JSON.parse(row.snapshot),status:row.status,notes:row.notes,subject:row.subject,letter:row.letter,revision:row.version,createdAt:row.created_at,updatedAt:row.updated_at});

export async function applicationsApi(request,env,url,{signed,limit,body,json,now}) {
  const {owner}=await signed(request,env);
  await limit('applications:'+owner,60);
  const db=env.JOBS,time=now();
  if(url.pathname==='/api/applications'&&request.method==='GET'){
    const rows=(await db.prepare('SELECT * FROM job_applications WHERE owner=? ORDER BY updated_at DESC,id LIMIT 200').bind(owner).all()).results;
    return json({items:rows.map(record)});
  }
  if(url.pathname==='/api/applications'&&request.method==='POST'){
    const value=JSON.parse(await body(request,2000));
    if(!exact(value,['id','jobId','role'])||!idOK(value.id)||!Number.isSafeInteger(value.jobId)||value.jobId<1||!clean(value.role,160)||!value.role.trim())throw Error('input');
    // Existing entries remain usable after source removal. Creation never overwrites a draft.
    const existing=await db.prepare('SELECT * FROM job_applications WHERE owner=? AND job_id=? AND role=?').bind(owner,value.jobId,value.role).first();
    if(existing)return json({application:record(existing),existing:true});
    const generation=(await db.prepare("SELECT value FROM job_meta WHERE key='active'").first())?.value||'';
    const source=await db.prepare('SELECT payload FROM jobs WHERE generation=? AND id=?').bind(generation,value.jobId).first();
    if(!source)return json({error:'job_missing'},404);
    const job=JSON.parse(source.payload),roles=job.positions?.length?job.positions:[job.title];
    if(!roles.includes(value.role))throw Error('input');
    const snapshot=JSON.stringify({id:job.id,title:job.title,company:job.company,location:job.location,sourceUrl:job.sourceUrl,publishedAt:job.publishedAt,contacts:extractContacts(job)});
    const inserted=await db.prepare("INSERT OR IGNORE INTO job_applications SELECT ?,?,?,?,?, 'planned','','','',1,?,? WHERE (SELECT COUNT(*) FROM job_applications WHERE owner=?)<200 RETURNING *").bind(owner,value.id,value.jobId,value.role,snapshot,time,time,owner).first();
    if(inserted)return json({application:record(inserted),existing:false});
    const raced=await db.prepare('SELECT * FROM job_applications WHERE owner=? AND job_id=? AND role=?').bind(owner,value.jobId,value.role).first();
    return raced?json({application:record(raced),existing:true}):json({error:'application_limit'},409);
  }
  const match=url.pathname.match(/^\/api\/applications\/([a-f0-9-]{36})(?:\/(delete|contacts))?$/);
  if(!match||!idOK(match[1]))return json({error:'route'},404);
  const row=await db.prepare('SELECT * FROM job_applications WHERE owner=? AND id=?').bind(owner,match[1]).first();
  if(!row)return json({error:'missing'},404);
  if(request.method==='GET'&&match[2]==='contacts'){
    const generation=(await db.prepare("SELECT value FROM job_meta WHERE key='active'").first())?.value||'';
    const source=await db.prepare('SELECT payload FROM jobs WHERE generation=? AND id=?').bind(generation,row.job_id).first();
    const snapshot=JSON.parse(row.snapshot),contacts=source?extractContacts(JSON.parse(source.payload)):(Array.isArray(snapshot.contacts)?snapshot.contacts.slice(0,8):[]);
    return json({contacts,fromSnapshot:!source,recordedAt:row.created_at,sourceAvailable:!!source});
  }
  if(request.method==='GET'&&!match[2])return json({application:record(row)});
  if(match[2]==='contacts')return json({error:'route'},404);
  if(request.method!=='POST')return json({error:'route'},404);
  const value=JSON.parse(await body(request,40000));
  if(match[2]==='delete'){
    if(!exact(value,['revision'])||!Number.isSafeInteger(value.revision)||value.revision<1)throw Error('input');
    const removed=await db.prepare('DELETE FROM job_applications WHERE owner=? AND id=? AND version=? RETURNING id').bind(owner,row.id,value.revision).first();
    return removed?json({deleted:true}):json({error:'conflict'},409);
  }
  if(!exact(value,['revision','status','notes','subject','letter'])||!Number.isSafeInteger(value.revision)||value.revision<1||!APPLICATION_STATUSES.includes(value.status)||!clean(value.notes,2000)||!clean(value.subject,240)||/[\r\n]/.test(value.subject)||!clean(value.letter,6000))throw Error('input');
  const saved=await db.prepare('UPDATE job_applications SET status=?,notes=?,subject=?,letter=?,version=version+1,updated_at=? WHERE owner=? AND id=? AND version=? RETURNING *').bind(value.status,value.notes,value.subject,value.letter,time,owner,row.id,value.revision).first();
  return saved?json({application:record(saved)}):json({error:'conflict'},409);
}
