import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,job} from './fixture.mjs';

test('unavailable Telegram originals leave fresh recommendations but retain archive, dates and saved records across imports',async()=>{
 const f=fixture(),value=job(1);await f.upload([value]);await f.api('saved',{id:1,saved:true});
 f.db.prepare('INSERT INTO job_source_checks VALUES(?,?,?)').run(value.sourceUrl,'unavailable',Date.now());
 assert.equal((await(await f.api('jobs')).json()).total,0);
 const archive=await(await f.api('jobs?scope=archive')).json();assert.equal(archive.total,1);assert.equal(archive.items[0].sourceCheck.status,'unavailable');assert.ok(archive.items[0].catalog.firstPublishedAt);
 const detail=await(await f.api('job/1')).json();assert.equal(detail.catalog.archived,true);assert.equal(detail.sourceCheck.status,'unavailable');assert.equal(detail.publishedAt,value.publishedAt);
 assert.equal((await(await f.api('saved')).json()).items[0].id,1);
 await f.upload([value]);assert.equal((await(await f.api('jobs')).json()).total,0);
 f.db.prepare("UPDATE job_source_checks SET status='available' WHERE source_url=?").run(value.sourceUrl);
 assert.equal((await(await f.api('jobs')).json()).total,1);
});

test('changed sources are disclosed without asserting closure',async()=>{
 const f=fixture(),value=job(1);await f.upload([value]);f.db.prepare('INSERT INTO job_source_checks VALUES(?,?,?)').run(value.sourceUrl,'changed',Date.now());
 const list=await(await f.api('jobs')).json();assert.equal(list.total,1);assert.equal(list.items[0].sourceCheck.status,'changed');assert.equal(list.items[0].catalog.archived,false);
});
