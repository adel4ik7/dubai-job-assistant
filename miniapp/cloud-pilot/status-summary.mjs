import fs from 'node:fs';
const key=fs.readFileSync('.env','utf8').match(/^PILOT_KEY=(.+)$/m)[1];
const r=await fetch('https://dubai-job-cloud-pilot.adel4ik1926.workers.dev/status',{method:'POST',headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(20000)}),v=await r.json();
fs.writeFileSync('status-result.json',JSON.stringify(v,null,2));const states={};for(const a of v.ai||[])states[a.state]=(states[a.state]||0)+1;
console.log(JSON.stringify({http:r.status,posts:(v.posts||[]).reduce((n,p)=>n+p.count,0),aiRecords:v.ai?.length,aiStates:states,runs:v.runs?.map(r=>({day:r.day,state:r.state,started:r.started_at,finished:r.finished_at})),sources:v.sources,events:v.events}));
