// Upload an already prepared public export using the same signed import protocol.
import fs from 'node:fs';
import {createHash, createHmac, randomUUID} from 'node:crypto';

const folder = new URL('./', import.meta.url);
const data = JSON.parse(fs.readFileSync(new URL('vacancies-export.json', folder), 'utf8'));
if (!data.jobs?.length) throw Error('Empty export; cloud data was not replaced');
const line = fs.readFileSync(new URL('.env', folder), 'utf8').split(/\r?\n/).find(s => /^\s*IMPORT_KEY\s*=/.test(s));
const key = line?.slice(line.indexOf('=') + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
if (!key) throw Error('Missing local import credential');
const origin = 'https://dubai-job-assistant.adel4ik1926.workers.dev';
const resume = process.argv.find(value => value.startsWith('--resume='))?.slice('--resume='.length);
if (resume && !/^[a-f0-9-]{36}$/.test(resume)) throw Error('Invalid resume generation');
const generation = resume || randomUUID();
const received = new Map();
if (resume) {
  const {cloudQuery} = await import('./cloud-query.mjs');
  const record = (await cloudQuery('SELECT state,total,chunks,exported_at FROM job_imports WHERE id=?', [generation]))[0].results[0];
  if (!record || record.state !== 'uploading' || record.total !== data.jobs.length || record.chunks !== Math.ceil(data.jobs.length / 10) || record.exported_at !== data.exportedAt) throw Error('Resume snapshot does not match the current public export');
  const chunks = (await cloudQuery('SELECT seq,hash FROM job_chunks WHERE generation=?', [generation]))[0].results;
  for (const chunk of chunks) {
    const raw = JSON.stringify({generation, seq: chunk.seq, jobs: data.jobs.slice(chunk.seq * 10, chunk.seq * 10 + 10)});
    if (createHash('sha256').update(raw).digest('hex') !== chunk.hash) throw Error('Uploaded chunk differs from the current export; resume refused');
    received.set(chunk.seq, chunk.hash);
  }
  console.log('Verified uploaded chunks:', received.size);
}
async function send(action, value) {
  const raw = JSON.stringify(value), path = '/api/import/' + action;
  let lastFailure = 'connection';
  for (let attempt = 0; attempt < 3; attempt++) {
    const stamp = String(Date.now());
    const signature = createHmac('sha256', key).update('POST\n' + path + '\n' + stamp + '\n' + createHash('sha256').update(raw).digest('hex')).digest('hex');
    try {
      const response = await fetch(origin + path, {method: 'POST', headers: {'Content-Type': 'application/json', 'X-Job-Time': stamp, 'X-Job-Signature': signature}, body: raw, signal: AbortSignal.timeout(30000)});
      if (!response.ok) {
        lastFailure = 'HTTP ' + response.status;
        await response.body?.cancel();
        if (response.status < 500) throw Object.assign(Error('Import rejected: HTTP ' + response.status), {fatal: true});
        throw Error('Import service unavailable');
      }
      return await response.json();
    } catch (error) {
      if (lastFailure === 'connection') lastFailure = error.name || 'connection';
      if (error.fatal || attempt === 2) throw Error(error.fatal ? error.message : 'Import failed (' + lastFailure + '); partial snapshot remains unpublished');
      await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
    }
  }
}
if (!resume) await send('begin', {generation, total: data.jobs.length, chunks: Math.ceil(data.jobs.length / 10), exportedAt: data.exportedAt});
for (let start = 0; start < data.jobs.length; start += 10) {
  if (received.has(start / 10)) continue;
  await send('chunk', {generation, seq: start / 10, jobs: data.jobs.slice(start, start + 10)});
  if (start % 200 === 0) console.log('Uploaded public jobs:', Math.min(start + 10, data.jobs.length));
}
await send('commit', {generation});
const report = {published: true, generation, telegramPublications: data.jobs.length, newestPublication: data.jobs.map(j => j.publishedAt).sort().at(-1), exportedAt: data.exportedAt, publishedAt: new Date().toISOString()};
fs.writeFileSync(new URL('telegram-refresh-verification.json', folder), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
