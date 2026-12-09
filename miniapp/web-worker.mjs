import{runWebImport}from'./web-import.mjs';
import{isDailyPilotTime}from'./cloud-pilot/schedule.mjs';
export const createSourceWorker=({fetcher=fetch,now=Date.now,runImport=runWebImport}={})=>({
 async scheduled(event,env,ctx){
  const tasks=[runImport(env,{fetcher,now})];
  if(env.JOB_CLOUD_PILOT&&isDailyPilotTime(event?.scheduledTime))tasks.push(env.JOB_CLOUD_PILOT.run(event.scheduledTime));
  if(ctx?.waitUntil){for(const task of tasks)ctx.waitUntil(task);return;}
  const result=await Promise.allSettled(tasks);if(result[0].status==='rejected')throw result[0].reason;return result[0].value;
 },
 fetch(){return new Response('Not found',{status:404});}
});
export default createSourceWorker();
