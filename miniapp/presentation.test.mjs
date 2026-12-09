import test from 'node:test';import assert from 'node:assert/strict';import {presentJob} from './presentation.mjs';import {fixture,job} from './fixture.mjs';
const text='Dubai\nPositions:\n-Barista / Juicer\n-Waiter / Waitress\n-Cashier\n-Kitchen Helper\n-Commis Chef\n-Demi Chef de Partie (DCDP)\n-Chef de Partie (CDP)\nSend your CV to careers@example.ae';

test('official employer titles survive profession searches mentioning other roles',()=>{
 const input=job(1000000000001,{title:'Kitchen Steward',description:'Assist the Executive Chef and report to the Sous Chef. Work alongside waiters.',web:{provider:'smartrecruiters'}});
 for(const query of ['повар','официант','chef','manager'])assert.equal(presentJob(input,query).title,'Kitchen Steward');
 assert.equal(presentJob(input,'повар').id,input.id);
});
test('cook searches show matching roles in a mixed vacancy without changing its identity',()=>{
 const input=job(1,{title:'Barista',description:text,originalText:text}),result=presentJob(input,'Повар');assert.equal(result.id,1);assert.equal(input.title,'Barista');assert.equal(result.originalTitle,'Barista');assert.equal(result.title,'Commis Chef · Demi Chef de Partie · Chef de Partie');assert.ok(!result.title.includes('Waiter'));assert.equal(presentJob(input,'официант').title,'Waiter · Waitress');assert.equal(presentJob(input,'бариста').title,'Barista');assert.equal(presentJob(input,'').title,'Barista');assert.equal(presentJob(input,'unmatched query').title,'Barista');
});
test('Cyrillic titles, short forms, deduplication and longer chef titles are retained',()=>{
 assert.match(presentJob(job(1,{description:'Требуется повар-универсал и су-шеф'}),'повар').title,/Повар-универсал/);
 assert.equal(presentJob(job(1,{description:'Demi Chef de Partie (DCDP)\nChef de Partie (CDP)\nCommis Chef III'}),'повар').title,'Demi Chef de Partie · Chef de Partie · Commis Chef III');
 assert.equal(presentJob(job(1,{title:'Barista',description:'Email chef@example.ae or https://example.com/chef'}),'повар').title,'Barista');
});
test('search feed and detail use the same matching title; saved job retains canonical record',async()=>{
 const f=fixture();await f.upload([job(1,{title:'Barista',description:text})]);const q='?q='+encodeURIComponent('повар'),list=await(await f.api('jobs'+q)).json(),detail=await(await f.api('job/1'+q)).json();assert.equal(list.items[0].title,detail.title);assert.match(detail.title,/Commis Chef/);assert.ok(!('description' in list.items[0]));assert.equal((await(await f.api('job/1')).json()).title,'Barista');assert.equal((await f.api('job/1?q='+'x'.repeat(81))).status,400);await f.api('saved',{id:1,saved:true});assert.equal((await(await f.api('saved')).json()).items[0].title,'Barista');
});
