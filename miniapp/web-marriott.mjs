const ORIGIN='https://careers.marriott.com';
const LOCATION='Dubai - United Arab Emirates';
const CATEGORY='Culinary';
export const MARRIOTT_PAGE_SIZE=10;
const REF=/^P1-([1-9]\d{4,8})-(0|[1-9]\d?)$/;

export function marriottId(id){
 const parts=typeof id==='string'&&id.match(REF);
 if(!parts)throw Error('invalid');
 return Number(parts[1])*100+Number(parts[2]);
}

export function marriottJobURL(value,id){
 try{
  marriottId(id);
  const url=new URL(value);
  if(url.origin!==ORIGIN||url.username||url.password||url.search||url.hash||
     !/^\/[a-z0-9-]+\/job\/P1-\d{5,9}-\d{1,2}$/i.test(url.pathname)||
     !url.pathname.endsWith('/'+id))return null;
  return url.href;
 }catch{return null;}
}

export function marriottURL(id,offset=0,listing=null){
 if(id){const url=marriottJobURL(listing?.url,id);if(!url)throw Error('invalid');return url;}
 return ORIGIN+'/jobs?'+new URLSearchParams({
  location_name:LOCATION,location_type:'2',page_number:String(1+offset/MARRIOTT_PAGE_SIZE),'filter[cf_jobfield][0]':CATEGORY
 });
}

function readState(html){
 const script=html.match(/window\.__PRELOAD_STATE__\s*=\s*(\{[^\n]+\});/);
 if(!script||script[1].length>400000)throw Error('invalid');
 try{return JSON.parse(script[1]).jobSearch;}catch{throw Error('invalid');}
}

export function parseMarriottPage(html,source,offset){
 const state=readState(html),params=state?.params,total=state?.totalJob;
 if(state?.isLoading!==false||params?.location_name!==LOCATION||params?.location_type!==2||params?.page_number!==1+offset/MARRIOTT_PAGE_SIZE||
    !Array.isArray(params.filter?.cf_jobfield)||params.filter.cf_jobfield.length!==1||params.filter.cf_jobfield[0]!==CATEGORY||
    !Number.isInteger(total)||total<0||total>source.maxJobs||!Array.isArray(state.jobs)||
    state.jobs.length!==Math.min(MARRIOTT_PAGE_SIZE,Math.max(0,total-offset)))throw Error('invalid');
 const content=state.jobs.map(row=>{
  const id=row.reference;
  const url=typeof row.originalURL==='string'&&marriottJobURL(ORIGIN+'/'+row.originalURL,id);
  if(!url||!['true','false'].includes(row.isInternal)||!Array.isArray(row.locations)||!row.locations.length||
     row.locations.some(location=>!(/^[A-Z]{2}$/).test(location?.countryAbbr||''))||
     typeof row.title!=='string'||!row.title.trim()||row.title.length>240)throw Error('invalid');
  const publicUae=row.isInternal==='false'&&row.locations.some(location=>location?.countryAbbr==='AE');
  return {id,title:row.title.trim(),url,publicUae};
 });
 return {totalFound:total,content};
}

export function marriottManifest(value,source){
 if(!Number.isInteger(value?.totalFound)||value.totalFound>source.maxJobs||!Array.isArray(value.content)||value.content.length!==value.totalFound||
    new Set(value.content.map(item=>item?.id)).size!==value.content.length)throw Error('invalid');
 for(const item of value.content)if(!marriottJobURL(item?.url,item?.id)||typeof item.title!=='string'||!item.title.trim()||item.title.length>240||typeof item.publicUae!=='boolean')throw Error('invalid');
 return value.content.filter(item=>item.publicUae&&!/talent\s*(?:pool|community)|general\s+application|expression\s+of\s+interest/i.test(item.title))
  .map(item=>({...item,publishedAt:'',updatedAt:''}));
}

export function parseMarriottDetail(html,id){
 for(const script of html.matchAll(/<script\b[^>]{0,600}type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
  try{const job=JSON.parse(script[1]);if(job?.['@type']==='JobPosting'&&job.identifier?.value===id&&marriottJobURL(job.url,id))return {...job,id};}catch{/* Other JSON-LD can be invalid. */}
 }
 throw Error('invalid');
}

export function marriottExpired(value,id,time){
 const deadline=value?.validThrough&&Date.parse(value.validThrough);
 return value?.id===id&&value.identifier?.value===id&&value.hiringOrganization?.name==='Marriott'&&
  !!marriottJobURL(value.url,id)&&Number.isFinite(deadline)&&deadline<time;
}

export function normalizeMarriottJob(value,source,now,{htmlText,webId,uaeCities}){
 const id=value?.id,url=marriottJobURL(value?.url,id),published=Date.parse(value?.datePosted);
 const locations=Array.isArray(value?.jobLocation)?value.jobLocation:[value?.jobLocation];
 const city=locations.map(x=>x?.address).find(x=>x?.addressCountry==='AE'&&typeof x.addressLocality==='string'&&x.addressLocality.trim())?.addressLocality?.trim();
 const deadline=value?.validThrough?Date.parse(value.validThrough):null;
 if(!url||value?.identifier?.value!==id||value?.hiringOrganization?.name!=='Marriott'||
    !city||city.length>100||!Number.isFinite(published)||published>now+300000||
    (deadline!==null&&(!Number.isFinite(deadline)||deadline<now))||
    typeof value.title!=='string'||!value.title.trim()||value.title.length>240)throw Error('invalid');
 const description=htmlText(value.description);
 if(!description)throw Error('invalid');
 const location=city+', United Arab Emirates';
 return {id:webId(source,id),title:value.title.trim(),company:source.company,location,cities:uaeCities(location),
  uae:true,salaryMin:null,salaryMax:null,currency:'',description:description.slice(0,20000),sourceTitle:source.company+' · сайт работодателя',
  sourceUrl:url,applyUrl:url,publishedAt:new Date(published).toISOString(),skills:[],
  web:{provider:source.provider,sourceKey:source.key,remoteId:id,verifiedAt:now,closed:false,truncated:description.length>20000}};
}
