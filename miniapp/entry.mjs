import{WorkerEntrypoint}from'cloudflare:workers';
import worker from'./worker.mjs';
import{publishAutomatic}from'./auto-publish.mjs';
import{readOriginal}from'./original.mjs';
// Service-binding RPC only. No public route and no Telegram identity impersonation.
export class VacancyPublisher extends WorkerEntrypoint{
 async run(){return publishAutomatic(this.env,{loadOriginal:url=>readOriginal(url,fetch,true)});}
}
export default worker;
