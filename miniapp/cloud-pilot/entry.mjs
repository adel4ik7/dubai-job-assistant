import {WorkerEntrypoint} from 'cloudflare:workers';
import worker from './worker.mjs';
import {dailyRun} from './pipeline.mjs';
import {isDailyPilotTime} from './schedule.mjs';
export class DailyTrigger extends WorkerEntrypoint {
 async run(scheduledTime){
  if(!isDailyPilotTime(scheduledTime))return{state:'outside_daily_window'};
  await this.env.JOBS.prepare("INSERT INTO job_cloud_pilot_events VALUES('last_scheduled',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").bind(JSON.stringify({at:Date.now(),scheduledTime,scheduler:'dubai-job-public-sources'})).run();
  return dailyRun(this.env,scheduledTime);
 }
}
export default worker;
