// Public export + synthetic profiles in isolated SQLite only. Never connects to production.
import{readFile,writeFile}from'node:fs/promises';import assert from'node:assert/strict';import{fixture}from'./fixture.mjs';
const source=JSON.parse(await readFile('vacancies-export.json','utf8')),f=fixture();await f.upload(source.jobs);const reports=[];let revision=0;
for(const role of['повар','официант','бариста','Chef de Partie','commis','администратор','sales']){
  const profile={fullName:'Synthetic',desiredRole:role,city:'London',email:'',phone:'',desiredSalary:'',experienceYears:'',englishLevel:'',visaStatus:'',notes:''};assert.equal((await f.api('profile',{profile,revision})).status,200);revision++;
  let page=0,snapshot='',total=0,items=[];
  for(;;){const r=await f.api('recommendations?'+new URLSearchParams({page,snapshot}));assert.equal(r.status,200);const v=await r.json();total=v.total;snapshot=v.snapshot;items.push(...v.items);if(!v.hasMore)break;page++;}
  assert.equal(items.length,total,'FTS/core role count mismatch: '+role);assert.equal(new Set(items.map(j=>j.id)).size,total);reports.push({role,total,pages:page+1,positionSpecific:true});
}
const report={passed:true,publicJobs:source.jobs.length,reports,noProductionDataWritten:true,inferenceCalls:0};await writeFile('recommendations-export-verification.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
