// Read-only account usage. Credentials stay in the existing Wrangler login.
import {readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
const config=JSON.parse(await readFile(new URL('./wrangler.jsonc',import.meta.url),'utf8'));
const token=(await readFile(join(homedir(),'.wrangler','config','default.toml'),'utf8')).match(/^oauth_token\s*=\s*"([^"]+)"/m)?.[1];
if(!token)throw Error('Cloudflare login unavailable');
const end=new Date().toISOString().slice(0,10),start=new Date(Date.now()-2*86400000).toISOString().slice(0,10);
const query=`query { viewer { accounts(filter:{accountTag:"${config.account_id}"}) { d1AnalyticsAdaptiveGroups(limit:100,filter:{date_geq:"${start}",date_leq:"${end}"},orderBy:[date_DESC]) { dimensions { date databaseId } sum { rowsRead rowsWritten readQueries writeQueries } } } } }`;
const response=await fetch('https://api.cloudflare.com/client/v4/graphql',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({query}),signal:AbortSignal.timeout(30000)});
const value=await response.json();
if(!response.ok||value.errors?.length){console.log(JSON.stringify({ok:false,status:response.status,errors:value.errors?.map(e=>e.message)}));process.exitCode=1;}
else console.log(JSON.stringify({ok:true,jobDatabaseId:config.d1_databases[0].database_id,daysUTC:value.data.viewer.accounts[0].d1AnalyticsAdaptiveGroups},null,2));
