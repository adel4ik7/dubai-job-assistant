import{sourceByKey,officialWebURL,webId}from'./web-sources.mjs';
// Extract literal application contacts from public vacancy data only. No inference or requests.
const contextPattern=/\b(?:apply|application|send|submit|forward|cv|resume|résumé|recruit\w*|hiring|contact|email|e-mail|whatsapp|whats\s*app|telegram|hr)\b|отклик|резюме|написать|писать|контакт|почт|ватсап|телеграм/iu;
const advertising=/\b(?:for\s+(?:advertising|promotion)|advertising\s*(?::|contact|enquir)|paid\s+(?:post|promotion)|promotion\s+(?:contact|enquir))|реклам|платно[еий]\s+размещ|размещени[ея]\s+(?:объявлен|ваканс)/iu;
const channel=/\b(?:channel|join|subscribe)\b|канал|подпис/iu;
function safeURL(value){
  try{const url=new URL(value);if(url.protocol!=='https:'||url.username||url.password||value.length>2048)return null;
    if(/^(?:localhost|127\.|0\.|10\.|192\.168\.|169\.254\.|\[)/i.test(url.hostname))return null;
    return url;
  }catch{return null;}
}
export function extractContacts(job){
 if(job.web?.provider){const source=sourceByKey(job.web.sourceKey);if(!source||(source.provider||'greenhouse')!==job.web.provider)return[];let id;try{id=webId(source,job.web.remoteId);}catch{return[];}const url=officialWebURL(job.applyUrl,source,job.web.remoteId);return url&&id===job.id&&url===job.sourceUrl?[{kind:'link',value:url,url,quote:'Официальная форма отклика: '+url,evidenceType:'employer_url'}]:[];}
  const source=[job.originalText,job.description].filter(v=>typeof v==='string').join('\n\n').slice(0,30000);
  const contacts=[],seen=new Set();
  function around(index,length){
    const before=source.lastIndexOf('\n',index-1)+1,end=source.indexOf('\n',index+length);
    const lineEnd=end===-1?source.length:end,line=source.slice(before,lineEnd);
    const previous=source.slice(Math.max(0,before-140),before);
    return{line,context:previous+'\n'+line,quote:source.slice(Math.max(before,index-100),Math.min(lineEnd,index+length+100)).trim()};
  }
  function add(kind,value,index,length,url=null){
    const evidence=around(index,length),key=kind+':'+value.toLowerCase();
    if(seen.has(key)||advertising.test(evidence.line)||(!contextPattern.test(evidence.line)&&advertising.test(evidence.context)))return;
    seen.add(key);contacts.push({kind,value,quote:evidence.quote,url});
  }
  for(const match of source.matchAll(/[\p{L}\p{N}][\p{L}\p{N}._%+-]{0,63}@[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?(?:\.[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?)+/gu)){
    if(match[0].length>254)continue;
    const word=source.slice(Math.max(0,match.index-100),match.index).split(/\s/).at(-1);
    if(word.includes('://'))continue;
    add('email',match[0],match.index,match[0].length);
  }
  for(const match of source.matchAll(/https:\/\/[^\s<>"']+/giu)){
    const literal=match[0].replace(/[.,;!?)\]]+$/g,''),url=safeURL(literal);if(!url)continue;
    const evidence=around(match.index,literal.length);
    if(!contextPattern.test(evidence.context)||advertising.test(evidence.line))continue;
    if(url.hostname==='t.me'||url.hostname==='telegram.me'){
      if(!/^\/[A-Za-z][A-Za-z0-9_]{4,31}\/?$/.test(url.pathname)||url.search||url.hash)continue;
      if(literal===job.sourceUrl||channel.test(evidence.line)||(!contextPattern.test(evidence.line)&&channel.test(evidence.context)))continue;
      add('telegram',url.pathname.replaceAll('/',''),match.index,literal.length,'https://t.me/'+url.pathname.replaceAll('/',''));
    }else if(url.hostname==='wa.me'&&/^\/[1-9][0-9]{7,14}\/?$/.test(url.pathname)&&!url.search&&!url.hash){
      const digits=url.pathname.replaceAll('/','');add('whatsapp','+'+digits,match.index,literal.length,'https://wa.me/'+digits);
    }else if(url.hostname!=='wa.me'&&!/^(?:www\.)?(?:facebook|instagram|youtube)\.com$/.test(url.hostname)){
      if(url.href===safeURL(job.sourceUrl)?.href)continue;
      add('link',literal,match.index,literal.length,url.href);
    }
  }
  for(const match of source.matchAll(/(?<![\p{L}\p{N}_.%+-])@([A-Za-z][A-Za-z0-9_]{4,31})(?![A-Za-z0-9_])/gu)){
    const evidence=around(match.index,match[0].length);
    if(!contextPattern.test(evidence.context)||channel.test(evidence.line)||(!contextPattern.test(evidence.line)&&channel.test(evidence.context)))continue;
    const url='https://t.me/'+match[1];if(url===job.sourceUrl?.replace(/\/$/,''))continue;
    add('telegram',match[1],match.index,match[0].length,url);
  }
  for(const match of source.matchAll(/\+\d[\d () .-]{5,25}\d/g)){
    const evidence=around(match.index,match[0].length),digits=match[0].replace(/\D/g,'');
    if(digits.length<8||digits.length>15||!contextPattern.test(evidence.context))continue;
    const whatsapp=/whats\s*app|ватсап/iu.test(evidence.context);
    add(whatsapp?'whatsapp':'phone','+'+digits,match.index,match[0].length,whatsapp?'https://wa.me/'+digits:null);
  }
  const apply=safeURL(job.applyUrl);
  // Only a URL literally present in the public text is accepted. Never guess from company/domain.
  if(apply&&apply.href!==safeURL(job.sourceUrl)?.href){const index=source.indexOf(job.applyUrl);if(index>=0&&contextPattern.test(around(index,job.applyUrl.length).context)&&!['t.me','telegram.me','wa.me'].includes(apply.hostname))add('link',job.applyUrl,index,job.applyUrl.length,apply.href);}
  return contacts.slice(0,8);
}
