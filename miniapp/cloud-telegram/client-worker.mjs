import {WorkerEntrypoint,DurableObject} from 'cloudflare:workers';
import {TelegramClient,Api} from 'teleproto';
import {StringSession} from 'teleproto/sessions';
import {Logger} from 'teleproto/extensions';
import {validateInput,normaliseMessages} from './reader.mjs';
export class TelegramReader extends DurableObject {
 async fetch(request){
  let input;try{input=validateInput(await request.json());}catch{return Response.json({state:'invalid_input'},{status:400});}
  // One globally named Durable Object serialises every use of this account key.
  return this.ctx.blockConcurrencyWhile(async()=>{
   const env=this.env,start=Date.now();let timer;
   const client=new TelegramClient(new StringSession(env.TELEGRAM_SESSION),Number(env.TELEGRAM_API_ID),env.TELEGRAM_API_HASH,{baseLogger:new Logger('none'),connectionRetries:1,requestRetries:1,timeout:8,autoReconnect:false,floodSleepThreshold:0,catchUp:false,deviceModel:'Dubai Job Cloud Collector',appVersion:'1.0'});
   // teleproto 1.233.0 otherwise starts account-wide update recovery on connect.
   // This bounded reader uses explicit InvokeWithoutUpdates RPCs only.
   client._updateLoop.start=()=>{};
   client.updateManager.receive=()=>{};
   try{
    const collect=async()=>{
     await client.connect();
     const invoke=query=>client.invoke(new Api.InvokeWithoutUpdates({query}));
     const resolved=await invoke(new Api.contacts.ResolveUsername({username:input.source}));
     const channel=resolved.chats?.find(c=>c.className==='Channel'&&c.username?.toLowerCase()===input.source);
     if(!channel||!channel.accessHash)throw Error('source_identity_mismatch');
     if(input.checkId){
      const found=await invoke(new Api.channels.GetMessages({channel:new Api.InputChannel({channelId:channel.id,accessHash:channel.accessHash}),id:[new Api.InputMessageID({id:input.checkId})]}));
      return{state:'checked',source:input.source,id:input.checkId,available:found.messages?.some(m=>m.className==='Message'&&m.id===input.checkId)===true};
     }
     const history=await invoke(new Api.messages.GetHistory({peer:new Api.InputPeerChannel({channelId:channel.id,accessHash:channel.accessHash}),offsetId:input.before,offsetDate:0,addOffset:0,limit:20,maxId:0,minId:input.minId,hash:0n}));
     const messages=history.messages||[];
     // Finish an album at the page boundary so it becomes one review card.
     const tail=messages.at(-1);
     if(messages.length===20&&tail?.groupedId){
      const extra=await invoke(new Api.messages.GetHistory({peer:new Api.InputPeerChannel({channelId:channel.id,accessHash:channel.accessHash}),offsetId:tail.id,offsetDate:0,addOffset:0,limit:10,maxId:0,minId:input.minId,hash:0n}));
      for(const m of extra.messages||[]){if(m.groupedId?.toString()!==tail.groupedId.toString())break;messages.push(m);}
     }
     const posts=normaliseMessages(input.source,messages),media=[];
     for(const post of posts){
      if(!post.hasPhoto)continue;
      const message=messages.find(m=>m.id===post.id);
      try{
       const sizes=message.media.photo.sizes.filter(s=>s.className==='PhotoSize'||s.className==='PhotoSizeProgressive').filter(s=>(s.size??Math.max(...(s.sizes||[])))<=900000).sort((a,b)=>(b.w*b.h)-(a.w*a.h));
       if(!sizes.length)throw Error('photo_size');
       const data=await client.downloadMedia(message,{thumb:sizes.find(s=>s.type==='x')||sizes[0]});
       if(!data||typeof data==='string'||data.length>900000||data[0]!==255||data[1]!==216)throw Error('photo_invalid');
       const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
       media.push({id:post.id,hash,data:data.toString('base64'),bytes:data.length});post.imageHash=hash;
      }catch{post.mediaError=true;}
     }
     return{state:'read',source:input.source,posts,media,oldest:messages.length?Math.min(...messages.map(m=>m.id)):null,rawCount:messages.length,elapsedMs:Date.now()-start};
    };
    return Response.json(await Promise.race([collect(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('read_timeout')),23000);})]));
   }catch(e){
    const code=e.errorMessage||e.message;
    return Response.json({state:'reader_error',source:input.source,error:['source_identity_mismatch','read_timeout','AUTH_KEY_UNREGISTERED','SESSION_REVOKED','AUTH_KEY_DUPLICATED','USERNAME_NOT_OCCUPIED','CHANNEL_PRIVATE'].includes(code)?code: /^FLOOD_WAIT_\d+$/.test(code||'')?'flood_wait':'telegram_read_failed',posts:[]},{status:503});
   }finally{clearTimeout(timer);await client.destroy().catch(()=>{});}
  });
 }
}
async function read(env,input){
 const value=validateInput(input);
 const response=await env.READER.getByName('two-public-sources-v1').fetch('https://reader.internal/read',{method:'POST',body:JSON.stringify(value)});
 return response.json();
}
export class SourceReader extends WorkerEntrypoint {async read(input){return read(this.env,input);}async check({source,id}){if(!Number.isSafeInteger(id)||id<1)throw Error('invalid_id');return read(this.env,{source,checkId:id});}}
export default {async fetch(request,env){
 if(!env.PROBE_KEY||request.headers.get('Authorization')!=='Bearer '+env.PROBE_KEY)return new Response('Unauthorized',{status:401});
 if(request.method!=='POST'||new URL(request.url).pathname!=='/read')return new Response('Missing',{status:404});
 try{return Response.json(await read(env,await request.json()));}catch{return Response.json({state:'invalid_input'},{status:400});}
}};
