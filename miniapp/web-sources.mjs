import{marriottId,marriottURL,marriottJobURL,marriottManifest,parseMarriottDetail,normalizeMarriottJob,parseMarriottPage,marriottExpired}from'./web-marriott.mjs';
export const WEB_ID_BASE=1000000000000;
import {smartListing,smartManifest,normalizeSmartJob,smartId,smartURL,smartJobURL,validateSmartPage,isSmartClosed} from './web-smart.mjs';
export const WEB_SOURCES=[{key:'careem',company:'Careem',slot:1},{key:'deliveroo',company:'Deliveroo',slot:2,office:412896,officeName:'Dubai, United Arab Emirates'},
 {key:'tamara',company:'Tamara',slot:3},{key:'binance',company:'Binance',slot:4,maxJobs:100},{key:'okx',company:'OKX',slot:5},
 {key:'accorhotel',board:'AccorHotel',company:'Accor Hotels',slot:6,provider:'smartrecruiters',maxJobs:600},
 {key:'accorcorpo',board:'AccorCorpo',company:'Accor',slot:7,provider:'smartrecruiters',maxJobs:40},
 {key:'aecom',board:'AECOM2',company:'AECOM',slot:8,provider:'smartrecruiters',maxJobs:400},
 {key:'egis',board:'EgisGroup',company:'Egis Group',slot:9,provider:'smartrecruiters',maxJobs:300},
 {key:'radisson',board:'RHG',company:'Radisson Hotel Group',slot:10,provider:'smartrecruiters',maxJobs:120},
 {key:'marriott',company:'Marriott International',slot:11,provider:'marriott',maxJobs:150}];
export const sourceByKey=key=>WEB_SOURCES.find(s=>s.key===key);
export const sourceURL=(source,id,offset=0,listing=null)=>source.provider==='marriott'?marriottURL(id,offset,listing):source.provider==='smartrecruiters'?smartURL(source,id,offset):'https://boards-api.greenhouse.io/v1/boards/'+source.key+(id?'/jobs/'+id:source.office?'/offices/'+source.office+'?render_as=tree':'/jobs');
export function webId(source,id){if(source.provider==='marriott')return WEB_ID_BASE+source.slot*100000000000+marriottId(id);if(source.provider==='smartrecruiters')return WEB_ID_BASE+source.slot*100000000000+smartId(id);const n=Number(id);if(!Number.isSafeInteger(n)||n<1||n>=100000000000)throw Error('invalid');return WEB_ID_BASE+source.slot*100000000000+n;}
const cityPatterns=[['Dubai',/\bdubai\b/i],['Abu Dhabi',/\babu\s+dhabi\b/i],['Sharjah',/\bsharjah\b/i],['Ajman',/\bajman\b/i],['Ras Al Khaimah',/\bras\s+al\s+khaimah\b/i],['Fujairah',/\bfujairah\b/i],['Umm Al Quwain',/\bumm\s+al\s+quwain\b/i]];
export function uaeCities(location){if(typeof location!=='string'||location.length>160)return[];const cities=cityPatterns.filter(([,re])=>re.test(location)).map(([name])=>name);return cities.length?cities:/\bunited arab emirates\b|\bu\.?a\.?e\.?\b/i.test(location)?['UAE']:[];}
const plain=v=>typeof v==='string'?v.trim():'';
export function safeJobURL(value,source,id){try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||!['boards.greenhouse.io','job-boards.greenhouse.io','job-boards.eu.greenhouse.io'].includes(u.hostname)||u.pathname.toLowerCase()!=='/'+source.key+'/jobs/'+id)return null;u.search='';u.hash='';return u.href;}catch{return null;}}
export function listingFields(row,source,now=Date.now()){
 if(source.provider==='smartrecruiters')return smartListing(row,source,now);
 if(!row||typeof row!=='object'||!Number.isSafeInteger(row.id)||row.id<1||row.id>=100000000000||typeof row.title!=='string'||!row.title.trim()||row.title.length>240||typeof row.location?.name!=='string'||row.location.name.length>2000)throw Error('invalid');
 const location=plain(row.location.name),cities=uaeCities(location);if(!cities.length||row.internal_job_id===null||/talent\s*(?:pool|community)|general\s+application|expression\s+of\s+interest/i.test(row.title))return null;
 const url=safeJobURL(row.absolute_url,source,row.id);if(!url)throw Error('invalid');
 const published=row.first_published&&Number.isFinite(Date.parse(row.first_published))&&Date.parse(row.first_published)<=now+300000?new Date(row.first_published).toISOString():'';
 return{id:row.id,title:plain(row.title),location,cities,publishedAt:published,updatedAt:typeof row.updated_at==='string'?row.updated_at.slice(0,60):'',url};
}
export function parseManifest(value,source,now){
 if(source.provider==='marriott')return marriottManifest(value,source);
 if(source.provider==='smartrecruiters')return smartManifest(value,source,now);
 if(source.office){if(value?.id!==source.office||value.name!==source.officeName||!Array.isArray(value.departments)||!Array.isArray(value.children))throw Error('invalid');const rows=[],seen=new Set();let nodes=0;const visit=(node,depth=0)=>{if(depth>12||++nodes>3000)throw Error('source_limit');if(!node||typeof node!=='object')throw Error('invalid');if(node.jobs!==undefined&&!Array.isArray(node.jobs))throw Error('invalid');for(const job of node.jobs||[]){if(!seen.has(job?.id)){seen.add(job?.id);rows.push(job);}}for(const key of ['children','departments']){if(node[key]!==undefined&&!Array.isArray(node[key]))throw Error('invalid');for(const child of node[key]||[])visit(child,depth+1);}};visit(value);value={jobs:rows,meta:{total:rows.length}};}
 if(!value||!Array.isArray(value.jobs)||value.jobs.length>500||value.meta?.total!==value.jobs.length)throw Error('invalid');const ids=new Set(),items=[];for(const row of value.jobs){if(ids.has(row?.id))throw Error('invalid');ids.add(row?.id);const item=listingFields(row,source,now);if(item)items.push(item);}if(items.length>(source.maxJobs||40))throw Error('source_limit');return items;}
const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',rsquo:'’',lsquo:'‘',rdquo:'”',ldquo:'“',ndash:'–',mdash:'—',bull:'•'};
function decode(text){return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(s,key)=>{if(key[0]!=='#')return entities[key.toLowerCase()]??s;const n=key[1].toLowerCase()==='x'?parseInt(key.slice(2),16):Number(key.slice(1));return n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):' ';});}
export function htmlText(value){if(typeof value!=='string'||value.length>200000)throw Error('invalid');let s=value;for(let i=0;i<3;i++)s=decode(s);return s.replace(/<(script|style|iframe|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'').replace(/<\s*br\s*\/?\s*>/gi,'\n').replace(/<\s*li\b[^>]*>/gi,'\n• ').replace(/<\s*\/?(?:p|div|h[1-6]|ul|ol|section)\b[^>]*>/gi,'\n').replace(/<[^>]*>/g,'').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').replace(/[ \t]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim();}
export function normalizeWebJob(value,source,now=Date.now()){
 if(source.provider==='marriott')return normalizeMarriottJob(value,source,now,{htmlText,webId,uaeCities});
 if(source.provider==='smartrecruiters')return normalizeSmartJob(value,source,now,{htmlText,webId,uaeCities});
 const meta=listingFields(value,source,now);if(!meta)throw Error('not_uae');if(value.company_name&&value.company_name.trim().toLowerCase()!==source.company.toLowerCase())throw Error('company');const text=htmlText(value.content);if(!text)throw Error('invalid');const truncated=text.length>20000;
 return{id:webId(source,meta.id),title:meta.title,company:source.company,location:meta.location,cities:meta.cities,uae:true,salaryMin:null,salaryMax:null,currency:'',description:text.slice(0,20000),sourceTitle:source.company+' · сайт работодателя',sourceUrl:meta.url,applyUrl:meta.url,publishedAt:meta.publishedAt,skills:[],web:{provider:'greenhouse',sourceKey:source.key,remoteId:String(meta.id),verifiedAt:now,closed:false,truncated}};
}
async function fetchPublicText(url,{fetcher=fetch,limit=700000,timeout=8500,accept='application/json'}={}){const response=await fetcher(url,{method:'GET',redirect:'manual',headers:{Accept:accept,'User-Agent':'DubaiJobAssistant/1.0 (public employer job-board pilot)'},signal:AbortSignal.timeout(timeout)});if(!response.ok){await response.body?.cancel().catch(()=>{});throw Error('http_'+response.status);}const declared=Number(response.headers.get('content-length')||0);if(declared>limit){await response.body?.cancel().catch(()=>{});throw Error('size');}const reader=response.body.getReader();let total=0,parts=[];try{for(;;){const r=await reader.read();if(r.done)break;total+=r.value.length;if(total>limit)throw Error('size');parts.push(r.value);}}finally{await reader.cancel().catch(()=>{});}const bytes=new Uint8Array(total);let p=0;for(const part of parts){bytes.set(part,p);p+=part.length;}return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}

export const fetchPublicJSON=async(url,options)=>JSON.parse(await fetchPublicText(url,options));
export const isPagedBoard=source=>['smartrecruiters','marriott'].includes(source.provider);
export function officialWebURL(url,source,id){
 if(source.provider==='marriott')return marriottJobURL(url,id);
 return (source.provider==='smartrecruiters'?smartJobURL:safeJobURL)(url,source,id);
}
export async function fetchWebBoardPage(source,offset,fetcher=fetch){
 const url=sourceURL(source,null,offset);
 if(source.provider==='marriott')return parseMarriottPage(await fetchPublicText(url,{fetcher,limit:1500000,accept:'text/html'}),source,offset);
 const value=await fetchPublicJSON(url,{fetcher});
 return {totalFound:value.totalFound,content:validateSmartPage(value,source,offset)};
}
export async function fetchWebDetail(source,id,listing,{fetcher=fetch}={}){
 const url=sourceURL(source,id,0,listing);
 if(source.provider==='marriott')return parseMarriottDetail(await fetchPublicText(url,{fetcher,limit:1500000,accept:'text/html'}),id);
 return fetchPublicJSON(url,{fetcher,limit:300000});
}

export function verifiedWebClosure(detail,source,id,time){return source.provider==='marriott'?marriottExpired(detail,id,time):isSmartClosed(detail,source,id);}
