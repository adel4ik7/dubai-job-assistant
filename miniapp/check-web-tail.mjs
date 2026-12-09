import fs from'node:fs';import{spawn}from'node:child_process';
const cli='C:/Users/Адель/AppData/Local/npm-cache/_npx/32026684e21afda6/node_modules/wrangler/bin/wrangler.js',reports=[];
const child=spawn(process.execPath,[cli,'tail',process.argv[2]||'dubai-job-assistant','--format','json'],{windowsHide:true,stdio:['ignore','pipe','pipe'],cwd:'C:/Users/Адель/Desktop/dubai_job_assistant/miniapp'});
let buffer='',depth=0,inString=false,escape=false,capturing=false;
function accept(value){if(value.event?.cron){const r={at:value.eventTimestamp,cron:value.event.cron,outcome:value.outcome,cpuTime:value.cpuTime,wallTime:value.wallTime};reports.push(r);console.log(JSON.stringify({scheduled:r}));if(value.event.cron==='*/2 * * * *')setTimeout(()=>child.kill(),100);}}
child.stdout.setEncoding('utf8');child.stdout.on('data',chunk=>{for(const c of chunk){if(!capturing){if(c!=='{')continue;capturing=true;buffer='';depth=0;inString=false;escape=false;}buffer+=c;if(inString){if(escape)escape=false;else if(c==='\\')escape=true;else if(c==='"')inString=false;}else if(c==='"')inString=true;else if(c==='{')depth++;else if(c==='}')depth--;if(depth===0&&!inString){try{accept(JSON.parse(buffer));}catch{}capturing=false;buffer='';}}});
// Never persist request headers, bodies, URLs, logs or exception contents from tail output.
child.stderr.on('data',()=>{});
await new Promise(resolve=>{const timer=setTimeout(()=>{child.kill();resolve();},145000);child.on('exit',()=>{clearTimeout(timer);resolve();});});fs.writeFileSync(process.argv[2]==='dubai-job-public-sources'?'web-collector-metrics.json':'web-scheduled-metrics.json',JSON.stringify({scheduledOnly:true,reports},null,2));if(!reports.length){console.log('No scheduled trace observed during bounded window.');process.exitCode=1;}
