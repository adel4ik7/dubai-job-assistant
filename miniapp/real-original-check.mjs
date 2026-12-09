import {readOriginal} from './original.mjs';import {writeFile} from 'node:fs/promises';import assert from 'node:assert/strict';
const fresh=await readOriginal('https://t.me/jobs_in_dubai/33814');assert.equal(fresh.status,'photos');assert.ok(fresh.images.length);
const image=await fetch(fresh.images[0],{signal:AbortSignal.timeout(15000)});assert.equal(image.status,200);assert.match(image.headers.get('content-type'),/^image\//);const bytes=new Uint8Array(await image.arrayBuffer());assert.ok(bytes.length>1000);await writeFile('real-original-photo.jpg',bytes);
const removed=await readOriginal('https://t.me/jobs_in_dubai/33538');assert.equal(removed.status,'unavailable');
const report={passed:true,freshPublicPost:true,photoCount:fresh.images.length,imageDownloaded:true,imageBytes:bytes.length,deletedPostFallback:true,noTelegramSessionUsed:true};await writeFile('real-original-verification.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
