import{emptyProfile,profileFields}from'./personal.mjs';
import{SEARCH_CITIES,roleCriteria}from'./recommendations-core.mjs';
import{digest}from'./match-core.mjs';

// Changes only search fields; contacts, current residence, CVs and notifications stay intact.
export async function searchSetup(request,db,owner,{body,json,now}){
 const profileRow=await db.prepare('SELECT payload,version FROM job_profiles WHERE owner=?').bind(owner).first();
 const preferenceRow=await db.prepare('SELECT * FROM job_recommendation_preferences WHERE owner=?').bind(owner).first();
 const profile=profileRow?JSON.parse(profileRow.payload):emptyProfile();
 const setup={role:profile.desiredRole||'',minimum:Number(profile.desiredSalary||0),city:preferenceRow?.city||'UAE',includeUnknownSalary:preferenceRow?!!preferenceRow.include_unknown_salary:true,profileRevision:profileRow?.version||0,preferencesRevision:preferenceRow?.version||0};
 if(request.method==='GET')return json({setup,accountKey:await digest('search-ui-v1:'+owner)});
 if(request.method!=='POST')return json({error:'route'},404);
 const value=JSON.parse(await body(request,3000));
 if(!value||typeof value!=='object'||Object.keys(value).sort().join()!=='city,includeUnknownSalary,minimum,preferencesRevision,profileRevision,role'||typeof value.role!=='string'||!value.role.trim()||value.role.length>120||!roleCriteria(value.role).query||!SEARCH_CITIES.includes(value.city)||!Number.isInteger(value.minimum)||value.minimum<0||value.minimum>100000||typeof value.includeUnknownSalary!=='boolean'||[value.profileRevision,value.preferencesRevision].some(n=>!Number.isSafeInteger(n)||n<0||n>=10000000))throw Error('input');
 if(value.profileRevision!==setup.profileRevision||value.preferencesRevision!==setup.preferencesRevision)return json({error:'conflict'},409);
 const next=profileFields({...profile,desiredRole:value.role,desiredSalary:value.minimum?String(value.minimum):''}),time=now();
 try{
  await db.batch([
   // D1 batches are atomic. An intentionally invalid JSON aborts the entire batch
   // if either revision changed after the reads; neither half of the setup is saved.
   db.prepare("SELECT CASE WHEN COALESCE((SELECT version FROM job_profiles WHERE owner=?),0)=? AND COALESCE((SELECT version FROM job_recommendation_preferences WHERE owner=?),0)=? THEN 1 ELSE json('search_setup_conflict') END AS unchanged").bind(owner,value.profileRevision,owner,value.preferencesRevision),
   db.prepare('INSERT INTO job_profiles VALUES(?,?,1,?) ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload,version=version+1,updated_at=excluded.updated_at').bind(owner,JSON.stringify(next),time),
   db.prepare('INSERT INTO job_recommendation_preferences VALUES(?,?,?,1,?) ON CONFLICT(owner) DO UPDATE SET city=excluded.city,include_unknown_salary=excluded.include_unknown_salary,version=version+1,updated_at=excluded.updated_at').bind(owner,value.city,Number(value.includeUnknownSalary),time)
  ]);
 }catch(e){if(/malformed JSON/i.test(e.message||''))return json({error:'conflict'},409);throw e;}
 return json({setup:{...value,role:next.desiredRole,profileRevision:value.profileRevision+1,preferencesRevision:value.preferencesRevision+1}});
}
