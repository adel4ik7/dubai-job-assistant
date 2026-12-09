// Manual bounded refresh using the production adapters and existing Cloudflare OAuth.
import fs from 'node:fs';
import {cloudQuery} from './cloud-query.mjs';
import {runWebImport} from './web-import.mjs';

import {cloudDB as db} from './cloud-db.mjs';
import {WEB_SOURCES} from './web-sources.mjs';
const started = Date.now();
const before = await cloudQuery('SELECT key,eligible_count,last_success,failures,last_error FROM job_web_sources ORDER BY key');
await cloudQuery('UPDATE job_web_sources SET next_check=0 WHERE enabled=1 AND lease_until<?', [started]);
await cloudQuery('UPDATE job_web_items SET next_detail=0 WHERE closed=0 AND lease_until<?', [started]);
const steps = [];
const maxSteps=Math.min(2000,WEB_SOURCES.reduce((sum,s)=>sum+(s.maxJobs||40)+8,0));
for (let i = 0; i < maxSteps; i++) {
  const result = await runWebImport({JOBS: db});
  steps.push(result);
  console.log(JSON.stringify(result));
  if (result.state === 'idle') break;
  if (result.state === 'error' || result.state.endsWith('_error')) throw Error('Refresh failed; inspect operational source status');
}
if(steps.at(-1)?.state!=='idle')throw Error('Refresh step limit reached; inspect due public sources before retrying');
const after = await cloudQuery('SELECT key,eligible_count,last_success,failures,last_error FROM job_web_sources ORDER BY key;SELECT source_key,COUNT(*) AS total,MIN(verified_at) AS oldestVerification,MAX(verified_at) AS newestVerification FROM job_web_items WHERE closed=0 AND payload IS NOT NULL GROUP BY source_key');
const report = {startedAt: new Date(started).toISOString(), finishedAt: new Date().toISOString(), before: before[0].results, after: after.map(r => r.results), steps};
fs.writeFileSync(new URL('./source-refresh-verification.json', import.meta.url), JSON.stringify(report, null, 2));
