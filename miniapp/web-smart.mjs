// Official SmartRecruiters postings only; never follow API-provided URLs.
export const smartURL=(source,id,offset=0)=>'https://api.smartrecruiters.com/v1/companies/'+source.board+'/postings'+(id?'/'+checkedId(id):'?country=ae&limit=100&offset='+offset);
function checkedId(id){if(typeof id!=='string'||!/^\d{12,18}$/.test(id))throw Error('invalid');return id;}
export const isSmartClosed=(value,source,id)=>source.provider==='smartrecruiters'&&value?.id===String(id)&&value.company?.identifier===source.board&&value.active===false;
export function smartId(id){checkedId(id);let hash=14695981039346656037n;for(const ch of id)hash=BigInt.asUintN(64,(hash^BigInt(ch.charCodeAt(0)))*1099511628211n);return Number(hash%100000000000n);}
export function smartJobURL(value,source,id){try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.hostname!=='jobs.smartrecruiters.com'||!new RegExp('^/'+source.board+'/'+checkedId(id)+'(?:-[^/]*)?/?$','i').test(u.pathname))return null;u.search='';u.hash='';return u.href;}catch{return null;}}
export function smartListing(row,source,now=Date.now()){
 checkedId(row?.id);
 if(typeof row.name!=='string'||!row.name.trim()||row.name.length>240||row.company?.identifier!==source.board||typeof row.location?.country!=='string')throw Error('invalid');
 if(row.location.country.toLowerCase()!=='ae'||row.visibility!=='PUBLIC'||row.active===false||/talent\s*(pool|community)|general\s+application|expression\s+of\s+interest|open application/i.test(row.name))return null;
 const location=String(row.location.fullLocation||row.location.city||'United Arab Emirates').trim();if(location.length>160)throw Error('invalid');
 const published=Date.parse(row.releasedDate);if(!Number.isFinite(published)||published>now+300000)throw Error('invalid');
 return{id:row.id,title:row.name.trim(),location,publishedAt:new Date(published).toISOString(),updatedAt:row.releasedDate,url:'https://jobs.smartrecruiters.com/'+source.board+'/'+row.id};
}
export function smartManifest(value,source,now){
 if(!value||!Number.isInteger(value.totalFound)||!Array.isArray(value.content)||value.content.length!==value.totalFound||value.totalFound>(source.maxJobs||600))throw Error('invalid');
 const seen=new Set(),items=[];for(const row of value.content){if(seen.has(row?.id))throw Error('invalid');seen.add(row?.id);const item=smartListing(row,source,now);if(item)items.push(item);}return items;
}
export function cleanSmartRow(row){return{id:row.id,name:row.name,company:{identifier:row.company?.identifier},location:{country:row.location?.country,city:row.location?.city,fullLocation:row.location?.fullLocation},releasedDate:row.releasedDate,visibility:row.visibility};}
export function validateSmartPage(value,source,offset){
 if(!value||value.offset!==offset||value.limit!==100||!Number.isInteger(value.totalFound)||value.totalFound<0||value.totalFound>(source.maxJobs||600)||!Array.isArray(value.content)||value.content.length!==Math.min(100,Math.max(0,value.totalFound-offset)))throw Error('invalid');
 for(const row of value.content)smartListing(row,source);
 return value.content.map(cleanSmartRow);
}
export function normalizeSmartJob(value,source,now,{htmlText,webId,uaeCities}){
 const meta=smartListing(value,source,now);if(!meta)throw Error('not_uae');
 const url=smartJobURL(value.postingUrl,source,meta.id);if(!url||value.active!==true)throw Error('invalid');
 const sections=value.jobAd?.sections;if(!sections||typeof sections.jobDescription?.text!=='string')throw Error('invalid');
 const description=['companyDescription','jobDescription','qualifications','additionalInformation'].map(key=>sections[key]?.text?htmlText(sections[key].text):'').filter(Boolean).join('\n\n');if(!description)throw Error('invalid');
 const cities=uaeCities(meta.location);
 return{id:webId(source,meta.id),title:meta.title,company:source.company,location:meta.location,cities:cities.length?cities:['UAE'],uae:true,salaryMin:null,salaryMax:null,currency:'',description:description.slice(0,20000),sourceTitle:source.company+' · сайт работодателя',sourceUrl:url,applyUrl:url,publishedAt:meta.publishedAt,skills:[],web:{provider:'smartrecruiters',sourceKey:source.key,remoteId:meta.id,verifiedAt:now,closed:false,truncated:description.length>20000}};
}
