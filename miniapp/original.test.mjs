import test from 'node:test';import assert from 'node:assert/strict';
import {publicPost,postImages,readOriginal} from './original.mjs';
import {fixture,job} from './fixture.mjs';
test('public originals restrict host, path, credentials, redirects and response size',async()=>{
 for(const value of ['http://t.me/jobs/1','https://evil.test/jobs/1','https://t.me.evil.test/jobs/1','https://t.me/c/123/1','https://user@t.me/jobs/1','https://t.me:444/jobs/1','https://t.me/jobs/1/extra'])assert.equal(publicPost(value),null);
 assert.equal(publicPost('https://t.me/jobs_in_dubai/33814?x=ignored'),'https://t.me/jobs_in_dubai/33814?embed=1&mode=tme&single=1');
 let calls=0;assert.equal((await readOriginal('https://evil.test/',()=>{calls++;})).status,'unsupported');assert.equal(calls,0);
 assert.equal((await readOriginal('https://t.me/jobs/1',async(url,options)=>{assert.equal(options.redirect,'manual');return new Response('x'.repeat(600001));})).status,'unavailable');
 assert.equal((await readOriginal('https://t.me/jobs/1',async()=>new Response(null,{status:302,headers:{Location:'https://evil.test/'}}))).status,'unavailable');
 assert.equal((await readOriginal('https://t.me/jobs/1',async()=>{throw Error('timeout');})).status,'unavailable');
});
test('only photo CDN links are returned, not upstream HTML, avatar or arbitrary URLs',async()=>{
 const photo=url=>`<a class="tgme_widget_message_photo_wrap" style="background-image:url('${url}')">`;
 const html=photo('https://cdn4.telesco.pe/file/photo.jpg')+photo('https://evil.test/file/x')+photo('https://cdn4.telesco.pe.evil.test/file/x')+photo('https://cdn4.telesco.pe/file/photo.jpg')+'<script>alert(1)</script>';
 assert.deepEqual(postImages(html),['https://cdn4.telesco.pe/file/photo.jpg']);
 assert.deepEqual(await readOriginal('https://t.me/jobs/1',async()=>new Response('<div data-post="jobs/1">'+html+'</div>')),{status:'photos',images:['https://cdn4.telesco.pe/file/photo.jpg']});
 assert.equal((await readOriginal('https://t.me/jobs/1',async()=>new Response('<div class="tgme_widget_message_error">Post not found</div>'))).status,'unavailable');
 assert.deepEqual(await readOriginal('https://t.me/jobs/1',async()=>new Response('<div data-post="jobs/1">Text only</div>')),{status:'text',images:[]});
});
test('originals resolve only published jobs and optional caption imports remain backwards compatible',async()=>{
 const calls=[],f=fixture({loadOriginal:async source=>{calls.push(source);return{status:'photos',images:['https://cdn4.telesco.pe/file/photo.jpg']};}});
 await f.upload([job(),job(2,{originalText:'Clean caption'})]);
 assert.equal((await(await f.api('job/2')).json()).originalText,'Clean caption');
 assert.equal((await(await f.api('jobs')).json()).items.some(j=>'originalText' in j),false);
 assert.equal((await f.api('job/999/original')).status,404);assert.equal(calls.length,0);
 assert.equal((await(await f.api('job/2/original')).json()).status,'photos');assert.deepEqual(calls,[job(2).sourceUrl]);
 await f.upload([job(3)]);assert.equal((await f.api('job/2/original')).status,404);
});
