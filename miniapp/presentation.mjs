const normalize=value=>value.normalize('NFKC').toLowerCase().replaceAll('ё','е').replace(/[^\p{L}\p{N}]+/gu,' ').trim().replace(/\s+/g,' ');
export const PROFESSION_GROUPS=[['повар','повара','cook','chef','commis','cdp','dcdp','кухня'],['официант','waiter','waitress','server'],['бариста','barista'],['бармен','bartender','barman'],['аналитик','analyst','data analyst'],['бухгалтер','accountant'],['водитель','driver'],['администратор','administrator','receptionist','front desk'],['уборщик','cleaner','housekeeping','housekeeper'],['продавец','sales','sales assistant'],['менеджер','manager']];
// Most specific alternatives go first, so Chef de Partie is not shortened to Chef.
const ROLE_PATTERNS=[
 /(?<![\p{L}])(?:(?:executive|sous|head|pastry|commis|demi|assistant)\s+){0,2}(?:chef\s+de\s+partie|chef|cook)(?:\s+(?:de\s+partie|[i1]{1,3}))?(?![\p{L}])/giu,
 /(?<![\p{L}])(?:dcdp|cdp|commis)(?![\p{L}])/giu,
 /(?<![\p{L}])(?:шеф[ -]повар|су[ -]шеф|шеф[ -]де[ -]парти|деми[ -]шеф|комми(?:с)?(?:[ -]шеф)?|повар(?:[ -](?:универсал|кондитер|сушист))?)(?![\p{L}])/giu,
 /(?<![\p{L}])(?:head\s+)?(?:waiter|waitress|server|barista|bartender|barman|официант(?:ка)?|бариста|бармен)(?![\p{L}])/giu,
 /(?<![\p{L}])(?:(?:senior|junior|data|business|financial|sales|front\s+desk|software|head)\s+)?(?:analyst|accountant|driver|administrator|receptionist|cleaner|housekeeper|sales\s+(?:executive|assistant|manager)|manager|аналитик|бухгалтер|водитель|администратор|уборщик|продавец|менеджер)(?![\p{L}])/giu
];
const ABBREVIATIONS={cdp:'chef de partie',dcdp:'demi chef de partie'};
export const vacancySearchText=text=>text.replace(/https?:\/\/[^\s<>]+/gi,' ').replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,' ');
function roles(text){text=vacancySearchText(text);const found=[];for(const pattern of ROLE_PATTERNS){pattern.lastIndex=0;for(const match of text.matchAll(pattern))found.push({label:match[0].replace(/\s+/g,' ').trim(),index:match.index});}return found.sort((a,b)=>a.index-b.index);}
function relevant(label,query,group){const value=normalize(label),expanded=ABBREVIATIONS[value]||value;if(group)return group.some(term=>expanded.split(' ').includes(term)||expanded.includes(term));return expanded.includes(query)||query.includes(expanded);}
export function presentJob(job,query=''){
 // Employer boards supply an authoritative single-role title. Body references
 // to supervisors, colleagues or experience must never rename that opening.
 if(job.web)return job;
 const q=normalize(query);if(!q)return job;const group=PROFESSION_GROUPS.find(g=>g.includes(q));
 const found=job.positions?.length?job.positions.map(label=>({label})):roles((job.originalText||'')+'\n'+job.description),unique=new Map();
 for(const {label} of found){if(!relevant(label,q,group))continue;const key=ABBREVIATIONS[normalize(label)]||normalize(label);if(!unique.has(key))unique.set(key,label);}
 // A generic Chef/Commis is redundant when a more specific matching title exists.
 const all=[...unique].filter(([key])=>!['chef','commis','cook'].includes(key)||![...unique.keys()].some(other=>other!==key&&other.includes(key))),matched=all.map(([,label])=>label);
 if(!matched.length)return job;
 const title=matched.slice(0,3).map(label=>label[0].toLocaleUpperCase()+label.slice(1)).join(' · ')+(matched.length>3?' · +'+(matched.length-3):'');
 return{...job,title:title.slice(0,240),originalTitle:job.title,matchedRoles:matched.slice(0,12)};
}
