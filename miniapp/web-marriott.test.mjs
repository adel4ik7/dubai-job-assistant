import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceByKey,fetchWebBoardPage,fetchWebDetail,normalizeWebJob,parseManifest} from './web-sources.mjs';
import {extractContacts} from './contacts.mjs';
const source=sourceByKey('marriott');
const id='P1-7715014-0',url='https://careers.marriott.com/pastry-chef/job/'+id;
const row={reference:id,originalURL:'pastry-chef/job/'+id,title:'Pastry Chef',isInternal:'false',locations:[{countryAbbr:'AE'}]};
const page=(overrides={},rows=[row])=>new Response('<script>window.__PRELOAD_STATE__ = '+JSON.stringify({jobSearch:{params:{location_name:'Dubai - United Arab Emirates',location_type:2,page_number:1,filter:{cf_jobfield:['Culinary']},...overrides},totalJob:rows.length,isLoading:false,jobs:rows}})+';</script>');
test('Marriott verifies the requested page and excludes jobs outside the UAE or internal',async()=>{
 const rows=[row,{...row,reference:'P1-7715015-0',originalURL:'outside/job/P1-7715015-0',locations:[{countryAbbr:'US'}]}];
 const result=await fetchWebBoardPage(source,0,async()=>page({},rows));
 assert.deepEqual(parseManifest(result,source).map(v=>v.id),[id]);
 await assert.rejects(fetchWebBoardPage(source,10,async()=>page()),/invalid/);
 await assert.rejects(fetchWebBoardPage(source,0,async()=>page({filter:{}})),/invalid/);
 await assert.rejects(fetchWebBoardPage(source,0,async()=>page({},[{...row,isInternal:undefined}])),/invalid/);
 await assert.rejects(fetchWebBoardPage(source,0,async()=>page({},[{...row,locations:[{}]}])),/invalid/);
 assert.throws(()=>parseManifest({totalFound:2,content:[result.content[0],result.content[0]]},source),/invalid/);
});
test('Marriott detail requires a matching public listing and uses the official apply URL',async()=>{
 const data={'@type':'JobPosting',url,title:'Pastry Chef',identifier:{value:id},hiringOrganization:{name:'Marriott'},datePosted:'2026-11-17T12:00:00Z',description:'<p>Prepare pastries</p>',jobLocation:[{address:{addressCountry:'AE',addressLocality:'Dubai'}}]};
 const detail=await fetchWebDetail(source,id,{url},{fetcher:async(requestUrl)=>{
  assert.equal(requestUrl,url);
  return new Response('<script type="application/ld+json">'+JSON.stringify(data)+'</script>');
 }});
 const job=normalizeWebJob(detail,source,Date.parse('2026-11-19T08:00:00Z'));
 assert.equal(extractContacts(job)[0].url,url);
 assert.deepEqual(job.cities,['Dubai']);
 assert.throws(()=>normalizeWebJob({...detail,url:'https://example.test/job/'+id},source),/invalid/);
 await assert.rejects(fetchWebDetail(source,id,{url:'https://example.test'},{fetcher:async()=>assert.fail('unexpected fetch')}),/invalid/);
});
