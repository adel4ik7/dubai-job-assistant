import {safeSourcePhoto} from './source-photo.mjs';
import{catalogEntry}from'./catalog.mjs';
import{digest}from'./match-core.mjs';
import{vacancySearchText}from'./presentation.mjs';
export const REVIEW_CITIES=['UAE','Dubai','Abu Dhabi','Sharjah','Ajman','Ras Al Khaimah','Fujairah','Umm Al Quwain'];
export const REVIEW_CURRENCIES=['','AED','USD','EUR','GBP','QAR','SAR','BHD','KWD','OMR','INR','RUB'];
export const normalize=value=>String(value||'').normalize('NFKC').toLowerCase().replaceAll('ё','е').replace(/\s+/g,' ').trim();
export function safeReviewPhoto(value){return safeSourcePhoto(value);}
export const parseJSON=(value,fallback=null)=>{try{return JSON.parse(value)??fallback}catch{return fallback}};
export function reviewChecks(value){const parsed=parseJSON(value);if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return{ok:false,issues:['not_processed'],requiresVisualReview:false};return{ok:parsed.ok===true,issues:Array.isArray(parsed.issues)?parsed.issues.filter(v=>typeof v==='string').slice(0,40):[],requiresVisualReview:parsed.requiresVisualReview===true};}
export function validateFields(value){
 const keys='city,company,contactText,currency,description,location,positions,salaryMax,salaryMin';
 if(!value||Array.isArray(value)||Object.keys(value).filter(key=>key!=='roleNotes').sort().join()!==keys)throw Error('input');
 const fields={};for(const[key,max]of[['company',180],['location',160],['contactText',1000],['description',12000]]){if(typeof value[key]!=='string'||value[key].length>max)throw Error('input');fields[key]=value[key].trim();}
 if(!Array.isArray(value.positions)||!value.positions.length||value.positions.length>20)throw Error('input');
 fields.positions=[];const seen=new Set();for(const p of value.positions){if(typeof p!=='string'||!p.trim()||p.length>160)throw Error('input');const n=normalize(p);if(!seen.has(n)){seen.add(n);fields.positions.push(p.trim());}}
 if(!REVIEW_CITIES.includes(value.city)&&value.city!=='')throw Error('input');fields.city=value.city;
 if(!REVIEW_CURRENCIES.includes(value.currency))throw Error('input');fields.currency=value.currency;
 for(const key of['salaryMin','salaryMax']){const n=value[key];if(n!==null&&(!Number.isFinite(n)||n<0||n>10000000))throw Error('input');fields[key]=n;}
 if(fields.salaryMin!==null&&fields.salaryMax!==null&&fields.salaryMin>fields.salaryMax)throw Error('input');
 if((fields.salaryMin!==null||fields.salaryMax!==null)&&!fields.currency)throw Error('input');
 if(value.roleNotes!==undefined){
  if(!Array.isArray(value.roleNotes)||value.roleNotes.length>20)throw Error('input');
  const names=new Set();
  const notes=value.roleNotes.map(note=>{
   if(!note||Object.keys(note).sort().join()!=='text,title'||typeof note.title!=='string'||typeof note.text!=='string'||!note.text.trim()||note.text.length>650||!fields.positions.includes(note.title)||names.has(note.title))throw Error('input');
   names.add(note.title);
   return {title:note.title,text:note.text.trim()};
  });
  if(notes.length)fields.roleNotes=notes;
 }
 return fields;
}
export function fieldDefaults(row,extracted,existing){
 const positions=Array.isArray(extracted?.positions)?extracted.positions.map(p=>p?.title).filter(p=>typeof p==='string'&&p.trim()).slice(0,20):[];
 const location=typeof extracted?.location?.name==='string'?extracted.location.name:existing?.location||'';
 const city=REVIEW_CITIES.find(c=>normalize(c)===normalize(location))||existing?.cities?.find(c=>REVIEW_CITIES.includes(c))||'';
 return{company:(typeof extracted?.company?.name==='string'?extracted.company.name:typeof existing?.company==='string'?existing.company:'').slice(0,180),location:location.slice(0,160),city,
 positions:positions.length?positions:existing?.positions?.length?existing.positions:existing?.title?[existing.title]:[],
 salaryMin:existing?.salaryMin??null,salaryMax:existing?.salaryMax??null,currency:existing?.currency||'',
 contactText:[...(Array.isArray(extracted?.emails)?extracted.emails:[]),...(Array.isArray(extracted?.phones)?extracted.phones:[])].filter(v=>typeof v==='string').join('\n').slice(0,1000),
 description:(row.caption||'').slice(0,12000)};
}
export async function buildReviewedJob(row,fields,id,time){
 const sourceUrl='https://t.me/'+row.source+'/'+row.message_id;
 const date=Date.parse(row.published_at);if(!Number.isFinite(date)||date>time+300000)throw Error('input');
 let description=fields.description||['Должности: '+fields.positions.join(', '),fields.company?'Компания: '+fields.company:'',fields.location?'Локация: '+fields.location:''].filter(Boolean).join('\n');
 const contacts=fields.contactText.split('\n').map(v=>v.trim()).filter(v=>v&&!description.includes(v));if(contacts.length)description+='\n\nКонтакты:\n'+contacts.join('\n');
 const title=fields.positions.join(' / '),job={id,title:title.length<=240?title:fields.positions[0]+' +'+(fields.positions.length-1),positions:fields.positions,company:fields.company,location:fields.location||fields.city,cities:fields.city?[fields.city]:[],uae:!!fields.city,salaryMin:fields.salaryMin,salaryMax:fields.salaryMax,currency:fields.currency,description,originalText:(row.caption||'').slice(0,8000),sourceTitle:'@'+row.source,sourceUrl,applyUrl:'',publishedAt:new Date(date).toISOString(),skills:[]};
 const photos=parseJSON(row.images,[]).map(safeReviewPhoto).filter(Boolean).slice(0,10);
 if(photos.length){job.photoCount=photos.length;job.sourcePhotos=photos;}
 if(fields.roleNotes?.length)job.roleNotes=fields.roleNotes;
 const c=await catalogEntry(job);return{job,groupKey:c.groupKey,searchTitle:normalize(fields.positions.join(' ')),searchCompany:normalize(job.company),searchBody:normalize(vacancySearchText(job.description))};
}
export async function stableReviewId(url){return 2000000000000+parseInt((await digest('review-job-v1:'+url)).slice(0,12),16)%1000000000000;}
export function reviewProjectionStatements(db,{generation=null,sourceUrl=null,requestId=null,payloadHash=null,time=Date.now()}={}){
 const target=generation?'?':"(SELECT value FROM job_meta WHERE key='active')",base=generation?[generation]:[],filter='1=1'+(sourceUrl?' AND p.source_url=?':'')+(requestId?" AND EXISTS(SELECT 1 FROM job_review_decisions d WHERE d.request_id=? AND d.payload_hash=? AND d.action='approve')":''),params=[...(sourceUrl?[sourceUrl]:[]),...(requestId?[requestId,payloadHash]:[])];
 const q=(sql,args=[])=>db.prepare(sql).bind(...args),pub='job_review_publications p';
 return[
 q(`DELETE FROM jobs_search WHERE generation=${target} AND id IN(SELECT j.id FROM jobs j JOIN ${pub} ON json_extract(j.payload,'$.sourceUrl')=p.source_url WHERE j.generation=jobs_search.generation AND j.id!=p.job_id AND ${filter})`,[...base,...params]),
 q(`DELETE FROM job_catalog WHERE generation=${target} AND job_id IN(SELECT j.id FROM jobs j JOIN ${pub} ON json_extract(j.payload,'$.sourceUrl')=p.source_url WHERE j.generation=job_catalog.generation AND j.id!=p.job_id AND ${filter})`,[...base,...params]),
 q(`DELETE FROM jobs WHERE generation=${target} AND EXISTS(SELECT 1 FROM ${pub} WHERE json_extract(jobs.payload,'$.sourceUrl')=p.source_url AND jobs.id!=p.job_id AND ${filter})`,[...base,...params]),
 q(`INSERT OR REPLACE INTO jobs SELECT ${target},p.job_id,json_extract(p.payload,'$.title'),json_extract(p.payload,'$.company'),json_extract(p.payload,'$.location'),json_extract(p.payload,'$.cities'),json_extract(p.payload,'$.uae'),json_extract(p.payload,'$.salaryMin'),json_extract(p.payload,'$.salaryMax'),json_extract(p.payload,'$.currency'),json_extract(p.payload,'$.publishedAt'),p.payload FROM ${pub} WHERE ${filter}`,[...base,...params]),
 q(`DELETE FROM jobs_search WHERE generation=${target} AND id IN(SELECT p.job_id FROM ${pub} WHERE ${filter})`,[...base,...params]),
 q(`INSERT INTO jobs_search SELECT ${target},p.job_id,p.search_title,p.search_company,p.search_body FROM ${pub} WHERE ${filter}`,[...base,...params]),
 q(`INSERT OR REPLACE INTO job_catalog SELECT ${target},p.job_id,p.group_key,p.source_url,json_extract(p.payload,'$.publishedAt') FROM ${pub} WHERE ${filter}`,[...base,...params]),
 q(`INSERT INTO job_catalog_identity(group_key,first_seen_at,last_seen_at,first_published_at) SELECT p.group_key,?,?,json_extract(p.payload,'$.publishedAt') FROM ${pub} WHERE ${filter} ON CONFLICT(group_key) DO UPDATE SET last_seen_at=excluded.last_seen_at,first_published_at=CASE WHEN job_catalog_identity.first_published_at IS NULL THEN excluded.first_published_at ELSE MIN(job_catalog_identity.first_published_at,excluded.first_published_at) END`,[time,time,...params]),
 q(`INSERT INTO job_catalog_sources SELECT p.group_key,p.source_url,p.job_id,p.source_url,json_extract(p.payload,'$.sourceTitle'),json_extract(p.payload,'$.publishedAt'),? FROM ${pub} WHERE ${filter} ON CONFLICT(group_key,source_key) DO UPDATE SET job_id=excluded.job_id,published_at=excluded.published_at,last_seen_at=excluded.last_seen_at`,[time,...params])
 ];
}
