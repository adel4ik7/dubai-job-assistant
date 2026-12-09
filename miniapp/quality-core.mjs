// Public vacancy text only. Quotes are evidence, never inferred benefits or requirements.
export const QUALITY_VERSION=1,FRESH_DAYS=30;
export const normalizeContent=value=>String(value||'').normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g,'').toLowerCase().replace(/\s+/gu,' ').trim();
export function contentIdentity({text='',caption='',images=[]}){
 const normalized=normalizeContent(text||caption),media=Array.isArray(images)?[...new Set(images.filter(v=>typeof v==='string'))].sort():[];
 if(!media.length&&normalized.length<60)return'';
 if(media.length&&media.some(v=>!/^https:\/\/(?:cdn[0-9]*\.telesco\.pe\/file\/|dubai-job-cloud-pilot\.adel4ik1926\.workers\.dev\/media\/[a-f0-9]{64}$)/.test(v)))return'';
 return JSON.stringify({version:QUALITY_VERSION,text:normalized,images:media});
}
export function isPromotion({text='',caption='',images=[]}){
 if(images?.length)return false;
 const value=normalizeContent(text||caption);
 // A narrow, text-only subscription advert. Never classify posters or mixed hiring posts.
 return value.length<700&&/join us on (?:whatsapp|telegram).*\b(?:job notifications|job alerts)\b/.test(value)&&!/\b(?:we(?:'|’)?re hiring|we are hiring|vacanc(?:y|ies)|position|salary|experience|required|send.{0,25}(?:cv|resume))\b|ваканси|требуется|зарплат/.test(value);
}
const CONDITION_PATTERNS=[
 ['experience',/\b(?:previous|prior|relevant|proven|minimum|required|preferred)\s+(?:\w+\s+){0,3}experience\b|\bexperience\s+(?:as|in|with|of|required|preferred|is|must|needed)\b|\b\d+(?:\s*[-–+]\s*\d+|\+)?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:\w+\s+){0,2}experience\b|опыт.{0,25}(?:работ|лет|года|год)|стаж/iu],
 ['english',/\b(?:fluent|good|excellent|basic|conversational|native|spoken|written|proficient|command of)\s+(?:in\s+)?english\b|\benglish\s*[:\-–]?\s*(?:[ABC][12]\b|(?:is\s+)?(?:required|mandatory|essential|speaking|communication|fluency|proficiency|level))|(?:уровень|знание|разговорный|свободный|базовый).{0,18}английск|английск.{0,18}(?:[ABCАВС][12]\b|обяз|свобод|разговор|базов|знани|язык)/iu],
 ['visa',/\b(?:own|valid|employment|residence|working|work|company|no)\s+(?:\w+\s+){0,2}visa\b|\bvisa\s*(?:[:\-–]|provided|sponsor|not|support|status|processing|assistance)|визов(?:ое оформление|ая поддержка|ый статус)|(?:своя|рабочая|предоставляется)\s+виз|виз.{0,10}(?:оформ|предостав|не предостав)/iu],
 ['housing',/\b(?:free|shared|no)\s+(?:(?:company|staff)\s+)?(?:accommodation|housing)\b|\b(?:accommodation|housing)\s*(?:[:\-–]|provided|included|allowance|not)|(?:проживани|жиль[её]).{0,15}(?:предостав|бесплат|оплач|не предостав)|(?:бесплатн|предостав).{0,15}(?:проживани|жиль)|^[\s\W]*(?:(?:company|staff)\s+)?(?:accommodation|housing)[\s\W]*$/iu],
 ['meals',/\b(?:free|duty|staff|no)\s+(?:meals?|food)\b|\b(?:meals?|food)\s*(?:[:\-–]|provided|included|allowance|not)|питани[ея].{0,15}(?:предостав|бесплат|включ|не предостав)|бесплатн.{0,10}питани|^[\s\W]*meals?[\s\W]*$/iu],
 ['transport',/\b(?:free|company|staff|no)\s+transport(?:ation)?\b|\btransport(?:ation)?\s*(?:[:\-–]|provided|included|allowance|not)|транспорт.{0,15}(?:предостав|компани|бесплат)|развоз|^[\s\W]*transport(?:ation)?[\s\W]*$/iu],
 ['schedule',/\b(?:working hours|work schedule|hours per (?:day|week)|days? (?:a|per) week|rotating shifts|night shifts?)\b|график|смен[аы]\s*[:\-–]|часов.{0,10}(?:день|недел)/iu]
];
export function advertisedConditions(job){
 const sources=[job.originalText,job.description,job.caption].filter(v=>typeof v==='string'&&v.trim());
 const lines=[...new Set(sources.flatMap(v=>v.slice(0,30000).split(/[\r\n]+/).map(s=>s.trim()).filter(Boolean)))];
 return CONDITION_PATTERNS.map(([key,pattern])=>{
  const searchable=line=>line.replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,m=>' '.repeat(m.length));
  const line=lines.find(v=>{
   if(v.length>400||/^(?:company|employer|position(?:s)?|job title|role|компания|работодатель|должност[ьи]|позици[яи])\s*[:\-–]/iu.test(v))return false;
   if(/\b(?:LLC|LTD|FZ-LLC|Limited)\.?$/iu.test(v)&&!/(?:provided|required|included|allowance|must|предостав|требу)/iu.test(v))return false;
   if(key==='experience'&&/^(?:our company|company|о компании|компания|we have|мы работаем)\b/iu.test(v))return false;
   if(['visa','housing','meals','transport'].includes(key)&&/\b(?:manager|specialist|supervisor|coordinator|officer|agent|consultant)\b|менеджер|специалист|координатор/iu.test(v)&&!/(?:provided|included|allowance|free|предостав|бесплат|включ)/iu.test(v))return false;
   return pattern.test(searchable(v));
  });if(!line)return{key,quote:null};
  return{key,quote:line,truncated:false};
 });
}
export function qualityHints(row,extracted,time=Date.now()){
 const date=Date.parse(row.published_at),ageDays=Number.isFinite(date)?Math.floor((time-date)/86400000):null,images=Array.isArray(row.images)?row.images:[];
 const caption=typeof row.caption==='string'?row.caption:'',location=extracted?.location;
 const outside=typeof location?.name==='string'&&typeof location.evidence==='string'&&caption.includes(location.evidence)&&/^(?:bahrain|qatar|saudi arabia|ksa|kuwait|oman|bahrein|бахрейн|катар|саудовская аравия|кувейт|оман)$/i.test(location.name.trim());
 const flags=[];
 if(ageDays===null||ageDays<0)flags.push('date_uncertain');else if(time-date>FRESH_DAYS*86400000)flags.push('older_than_30_days');
 if(isPromotion({caption,images})||['advertisement','other'].includes(extracted?.documentType))flags.push('not_a_vacancy');
 if(outside)flags.push('outside_uae');
 if(!extracted?.company?.name)flags.push('company_unknown');
 if(!location?.name)flags.push('location_unknown');
 if(row.duplicate_source)flags.push('duplicate_content');
 if(row.original_status==='unavailable')flags.push('source_unavailable');
 if(row.state==='media_unavailable')flags.push('incomplete_images');
 return{ageDays,flags,conditions:advertisedConditions({caption}),documentType:extracted?.documentType||null};
}
