// Optional manual smoke test. Only hardcoded synthetic data is sent to Cloudflare.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {letterPayload,validateLetter} from './letter-core.mjs';
import {parseMatch,MATCH_MODEL} from './match-core.mjs';
const config=await readFile('C:/Users/Адель/.wrangler/config/default.toml','utf8');
const token=config.match(/^oauth_token\s*=\s*"([^"]+)"/m)?.[1];
if(!token)throw Error('Cloudflare login unavailable');
const reports=[];
await mkdir('match-test-data',{recursive:true});
for(const [language,cvText] of [
  ['en','Role: Chef de Partie\nSummary: HACCP certified chef.\nExperience: Three years preparing hot dishes at Example Restaurant.\nSkills: HACCP, food safety, hot kitchen\nLanguages: English B2'],
  ['ru','Должность: Повар\nОпыт: Три года готовил горячие блюда в ресторане Example Restaurant.\nНавыки: безопасность пищевых продуктов, работа на горячем цехе\nЯзыки: английский B2']
]){
  const input={role:'Chef de Partie',cvText,jobText:'Chef de Partie\nHot kitchen experience required\nFood safety knowledge required\nEnglish B2 required\nFive years preferred.'};
  const started=Date.now();
  const response=await fetch('https://api.cloudflare.com/client/v4/accounts/cbf305c2664c4867686d67727709860c/ai/run/'+MATCH_MODEL,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(letterPayload(input)),signal:AbortSignal.timeout(60000)});
  const envelope=await response.json();
  if(!response.ok||envelope.success===false){console.log(JSON.stringify({passed:false,status:response.status,errorCode:envelope.errors?.[0]?.code}));process.exitCode=1;break;}
  const raw=envelope.result??envelope;
  try{const result=validateLetter(parseMatch(raw),input);reports.push({language,passed:true,durationMs:Date.now()-started,points:result.points.length,rejected:result.rejectedItems,usage:raw.usage});await writeFile('match-test-data/real-letter-'+language+'.json',JSON.stringify({input,result,usage:raw.usage},null,2));}
  catch(error){console.log(JSON.stringify({passed:false,language,reason:error.message,finish:raw.choices?.[0]?.finish_reason}));process.exitCode=1;break;}
}
if(reports.length===2){const proof={passed:true,syntheticDataOnly:true,model:MATCH_MODEL,reports};await writeFile('letter-ai-verification.json',JSON.stringify(proof,null,2));console.log(JSON.stringify(proof));}
