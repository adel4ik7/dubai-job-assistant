// Read only the public post already attached to a published vacancy.
// No Telegram user session, bot token or private source is used.
export function publicPost(value){
 try{const u=new URL(value);if(u.protocol!=='https:'||u.hostname!=='t.me'||u.port||u.username||u.password)return null;const match=u.pathname.match(/^\/([A-Za-z][A-Za-z0-9_]{3,31})\/([1-9][0-9]{0,12})\/?$/);if(!match)return null;return `https://t.me/${match[1]}/${match[2]}?embed=1&mode=tme&single=1`;}catch{return null;}
}
export function postImages(html){
 const images=[];
 // Extract photo URLs only; never render upstream HTML or scripts in the app.
 for(const tag of html.matchAll(/<a\b[^>]{0,12000}>/gi)){
  if(!/\bclass="[^"]*\btgme_widget_message_photo_wrap\b/.test(tag[0]))continue;
  const image=tag[0].match(/background-image\s*:\s*url\(['"]?(https:\/\/[^'"()\s<>]+)['"]?\)/i)?.[1];
  if(!image||image.length>2048)continue;
  try{const u=new URL(image);if(u.protocol==='https:'&&/^cdn[0-9]*\.telesco\.pe$/.test(u.hostname)&&!u.port&&!u.username&&!u.password&&u.pathname.startsWith('/file/')&&!images.includes(u.href))images.push(u.href);}catch{}
  if(images.length===10)break;
 }
 return images;
}
export async function readOriginal(source,fetcher=fetch,includeText=false){
 const url=publicPost(source);if(!url)return{status:'unsupported',images:[]};
 try{
  const response=await fetcher(url,{redirect:'manual',signal:AbortSignal.timeout(8000),cf:{cacheTtl:600,cacheEverything:true}});
  if(!response.ok)return{status:'unavailable',images:[],reason:response.status>=500||response.status===429?'source_error':'http_unavailable'};
  const reader=response.body.getReader(),chunks=[];let size=0;
  try{for(;;){const item=await reader.read();if(item.done)break;size+=item.value.length;if(size>600000)throw Error('size');chunks.push(item.value);}}finally{await reader.cancel().catch(()=>{});}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}const html=new TextDecoder().decode(bytes);
  const expected=new URL(source).pathname.replace(/\/$/,'').slice(1).toLowerCase();
  const identities=[...html.matchAll(/<(?:div|article)\b[^>]{0,3000}\bdata-post=["']([^"']+)["']/gi)].map(m=>m[1].toLowerCase());
  const target=identities.includes(expected),error=html.match(/<(?:div|span)\b[^>]{0,1500}class=["'][^"']*(?:tgme_widget_message_error|tgme_page_error)[^"']*["'][^>]*>([\s\S]{0,3000}?)<\/(?:div|span)>/i);
  if(error){const text=error[1].replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();const missing=!target&&/\b(?:post|message)\s+(?:(?:was|has been)\s+)?(?:not found|deleted|removed)\b/i.test(text);return{status:'unavailable',images:[],reason:missing?'message_missing':'source_error'};}
  if(!target)return{status:'unavailable',images:[],reason:'source_error'};
  const images=postImages(html);return{status:images.length?'photos':'text',images,...(includeText?{text:originalCaption(html)}:{})};
 }catch{return{status:'unavailable',images:[],reason:'source_error'};}
}

// Fail closed for unknown HTML or nested blocks; automatic publishing requires exact current text.
export function originalCaption(html){
 const value=html.match(/<div\b[^>]*class="[^"<>]*\btgme_widget_message_text\b[^"<>]*"[^>]*>([\s\S]*?)<\/div>/i)?.[1];if(value===undefined)return null;
 return value.replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]*>/g,'').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi,(m,k)=>{if(k[0]==='#'){const n=k[1].toLowerCase()==='x'?parseInt(k.slice(2),16):Number(k.slice(1));return n>0&&n<=0x10ffff?String.fromCodePoint(n):' ';}return{amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '}[k.toLowerCase()]||m;}).trim();
}
