import fs from 'node:fs';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {homedir} from 'node:os';
import path from 'node:path';
const dir=process.cwd(),file=path.join(dir,'.env');
if(!fs.existsSync(file))fs.writeFileSync(file,'PILOT_KEY='+randomBytes(32).toString('hex')+'\n');
const key=fs.readFileSync(file,'utf8').match(/^PILOT_KEY=(.+)$/m)?.[1];if(!key)throw Error('Pilot credential unavailable');
const wrangler=path.join(homedir(),'AppData/Local/npm-cache/_npx/32026684e21afda6/node_modules/wrangler/bin/wrangler.js');
if(process.argv[2]==='secret'){const r=spawnSync(process.execPath,[wrangler,'secret','put','PILOT_KEY','--config','wrangler.jsonc'],{cwd:dir,input:key,encoding:'utf8',windowsHide:true});console.log(JSON.stringify({ok:r.status===0,output:r.stdout,errors:r.stderr}));process.exitCode=r.status||0;}
else if(process.argv[2]==='probe'){const r=await fetch('https://dubai-job-cloud-pilot.adel4ik1926.workers.dev/probe',{method:'POST',headers:{Authorization:'Bearer '+key},signal:AbortSignal.timeout(120000)});const v=await r.json();fs.writeFileSync(path.join(dir,'probe-result.json'),JSON.stringify(v,null,2));console.log(JSON.stringify({http:r.status,...v}));}
else if(process.argv[2]==='feeds'){const sources=['jobs_in_dubai','mnogovacansii','dubaiprofi','job_in_dubai','dubai_job_uae','jobking_org','dubai_jobs_uae','dubaiworkfood_beverage'];const results=[];for(const source of sources){const r=await fetch('https://dubai-job-cloud-pilot.adel4ik1926.workers.dev/feed',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({source}),signal:AbortSignal.timeout(20000)});const v=await r.json();fs.writeFileSync(path.join(dir,'feed-'+source+'-result.json'),JSON.stringify(v,null,2));results.push({source,http:r.status,upstream:v.http,posts:v.posts?.length,images:v.posts?.filter(p=>p.images.length).length,newest:v.posts?.at(-1)?.publishedAt});}console.log(JSON.stringify(results));}
else {const action=process.argv[2],body=process.argv[3]?JSON.parse(process.argv[3]):{};if(!['collect','step','status','run'].includes(action))throw Error('Unknown action');const r=await fetch('https://dubai-job-cloud-pilot.adel4ik1926.workers.dev/'+action,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(action==='run'?750000:90000)});const v=await r.json();fs.writeFileSync(path.join(dir,action+'-result.json'),JSON.stringify(v,null,2));console.log(JSON.stringify({http:r.status,...v}));}
