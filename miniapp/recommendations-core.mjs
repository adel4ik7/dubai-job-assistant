import {PROFESSION_GROUPS,vacancySearchText} from './presentation.mjs';
export const SEARCH_CITIES=['UAE','Dubai','Abu Dhabi','Sharjah','Ajman','Ras Al Khaimah','Fujairah','Umm Al Quwain'];
export const normalizeRole=value=>String(value||'').normalize('NFKD').replace(/(\p{Script=Latin})\p{M}+/gu,'$1').normalize('NFKC').toLowerCase().replaceAll('ё','е').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
const specific=[
  ['chef de partie','cdp','шеф де парти'],
  ['demi chef de partie','dcdp','деми шеф'],
  ['commis','commis chef','комми','коммис','комми шеф'],
  ['sous chef','су шеф'],['head chef','шеф повар'],['pastry chef','кондитер','повар кондитер'],
  ['software developer','software engineer','программист','разработчик'],
  ['data analyst','аналитик данных'],['sales manager','менеджер по продажам']
];
export function roleCriteria(value){
  // Operators, punctuation and URLs cannot enter FTS syntax. At most three explicit target roles.
  const parts=String(value||'').split(/[,;/|\n]+/).map(v=>normalizeRole(vacancySearchText(v))).filter(Boolean).slice(0,3);
  const terms=[...new Set(parts.flatMap(part=>specific.find(group=>group.includes(part))||PROFESSION_GROUPS.find(group=>group.includes(part))?.filter(v=>v!=='кухня')||[part]))].slice(0,24);
  return{terms,query:terms.length?'title : ('+terms.map(term=>'"'+term+'"').join(' OR ')+')':''};
}
function roleMatches(label,terms){const words=normalizeRole(label).split(' ');return terms.some(term=>{const target=term.split(' ');return words.some((_,start)=>target.every((word,index)=>words[start+index]===word));});}
export function salaryCategory(job,minimum){
  if(!minimum)return'not_requested';
  const min=job.salaryMin,max=job.salaryMax;
  if(job.currency!=='AED'||(min===null&&max===null)||(min!==null&&max!==null&&max<min))return'unknown';
  if(min!==null&&min>=minimum)return'minimum';
  return(max??min)>=minimum?'range':'below';
}
export function recommendJob(job,criteria){
  const roles=job.positions?.length?job.positions:[job.title],matched=roles.filter(role=>roleMatches(role,criteria.terms));
  if(!matched.length)return null;
  if(!job.uae||(criteria.city!=='UAE'&&!job.cities.includes(criteria.city)))return null;
  const salary=salaryCategory(job,criteria.minimum);
  if(salary==='below'||!criteria.includeUnknownSalary&&salaryCategory(job,criteria.minimum||1)==='unknown')return null;
  const en=criteria.language==='en',number=value=>value.toLocaleString(en?'en-GB':'ru-RU');
  const reasons=[(en?'In the position title: ':'В названии позиции: ')+matched.slice(0,3).join(' · '),criteria.city==='UAE'?(en?'Listing location: UAE':'Локация объявления: ОАЭ'):(en?'Listing location: ':'Локация объявления: ')+criteria.city];
  if(salary==='minimum')reasons.push((en?'The stated minimum salary is at least ':'Указанная нижняя граница зарплаты не ниже ')+number(criteria.minimum)+' AED.');
  if(salary==='range')reasons.push((en?'The upper end reaches your expectation of ':'Верхняя граница достигает твоего ожидания ')+number(criteria.minimum)+(en?' AED; the lower end does not confirm this amount.':' AED; нижняя граница не подтверждает эту сумму.'));
  if(salary==='unknown')reasons.push(job.currency&&job.currency!=='AED'?(en?'Currency: ':'Валюта ')+job.currency+(en?'; salary is not compared with your AED expectation.':': зарплата не сравнивается с ожиданием в AED.'):(en?'Salary is not confirmed in AED — you allowed these listings.':'Зарплата не подтверждена в AED — ты разрешил такие объявления.'));
  if(criteria.minimum&&roles.length>1)reasons.push((en?'Salary applies to the listing as a whole. Confirm the terms for your chosen role.':'Зарплата относится к объявлению в целом. Условия выбранной роли нужно уточнить.'));
  if(!job.publishedAt||Date.now()-Date.parse(job.publishedAt)>14*86400000)reasons.push((en?'The listing is over two weeks old or undated — check whether recruitment is open.':'Объявление старше двух недель или без даты — уточни, открыт ли набор.'));
  const title=matched.slice(0,3).join(' · ')+(matched.length>3?' · +'+(matched.length-3):'');
  return{...job,title:title.slice(0,240),originalTitle:job.title,matchedRoles:matched,recommendationSalary:salary,recommendationReasons:reasons};
}
export const sourceKey=job=>job.sourceUrl?.trim()||'id:'+job.id;
