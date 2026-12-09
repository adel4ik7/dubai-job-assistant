import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fixture,job,origin} from './fixture.mjs';
import {matchPayload,validateMatch} from './match-core.mjs';
import {recommendJob,roleCriteria} from './recommendations-core.mjs';

test('language is persistent per verified owner and does not modify profile or listings',async()=>{
 const f=fixture();await f.upload([job(1,{title:'Повар',description:'Зарплата не указана'})]);
 assert.deepEqual(await (await f.api('language')).json(),{language:null});
 assert.equal((await f.api('language',{language:'en'})).status,200);
 assert.deepEqual(await (await f.api('language')).json(),{language:'en'});
 assert.deepEqual(await (await f.api('language',null,20002)).json(),{language:null});
 await f.api('language',{language:'ru'},20002);
 assert.deepEqual(await (await f.api('language')).json(),{language:'en'});
 assert.equal((await (await f.api('job/1')).json()).description,'Зарплата не указана');
 assert.equal((await f.api('language',{language:'ru'})).status,200);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM job_languages').get().n,2);
 f.db.exec(readFileSync('language-schema.sql','utf8'));
 assert.equal((await (await f.api('language')).json()).language,'ru');
 assert.equal(f.calls.length,0);
});
test('language endpoint rejects forged identity, unsupported values and cross-origin writes',async()=>{
 const f=fixture();
 for(const value of [{language:'de'},{language:'EN'},{language:null},{language:'en',owner:'other'},[],{}])assert.equal((await f.api('language',value)).status,400);
 assert.equal((await f.worker.fetch(new Request(origin+'/api/language'),f.env)).status,401);
 const request=f.req('/api/language',{language:'en'});request.headers.set('Origin','https://other.invalid');
 assert.equal((await f.worker.fetch(request,f.env)).status,403);
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM job_languages').get().n,0);
});
test('English AI instructions retain exact quotations; gap text is localized',()=>{
 const input={language:'en',role:'Chef',cvText:'I cook food safely.',jobText:'Food safety required.'};
 assert.match(matchPayload(input).messages[0].content,/Respond in English, except exact quotes/);
 const result=validateMatch({matches:[],gaps:[{requirement:'Food safety',jobQuote:input.jobText,cvQuote:null,explanation:'Not reflected.'}],questions:[]},input);
 assert.equal(result.gaps[0].jobQuote,input.jobText);
 assert.match(result.gaps[0].explanation,/supplied CV excerpt/);
 assert.match(matchPayload({...input,language:'ru'}).messages[0].content,/Respond in Russian/);
});
test('recommendation language changes reasons but preserves source, matching and salary',()=>{
 const source=job(1,{title:'Повар',description:'Оригинал без изменений',positions:['Повар'],salaryMin:5000,salaryMax:6000});
 const criteria={...roleCriteria('chef'),city:'UAE',minimum:5500,includeUnknownSalary:true};
 const en=recommendJob(source,{...criteria,language:'en'}),ru=recommendJob(source,criteria);
 assert.equal(en.description,source.description);assert.equal(en.title,ru.title);assert.equal(en.salaryMin,ru.salaryMin);
 assert.match(en.recommendationReasons[0],/^In the position title: Повар$/);
 assert.ok(en.recommendationReasons.some(v=>v.includes('5,500 AED')));
 assert.match(ru.recommendationReasons[0],/^В названии/);
});
test('all English catalog entries are nonempty and contain no Russian UI text',()=>{
 const catalog=JSON.parse(readFileSync('public/i18n-en.json','utf8'));
 assert.ok(Object.keys(catalog).length>=626);assert.ok(Object.hasOwn(catalog,'Подтвердить и опубликовать'));
 for(const [key,value] of Object.entries(catalog)){assert.ok(value.trim(),key);assert.doesNotMatch(value,/[А-Яа-яЁё]/,key);}
});
test('AI consent and cached comparison cannot cross interface languages',async()=>{
 const f=fixture(),id=crypto.randomUUID();await f.upload([job()]);
 await f.api('cvs',{id,draft:{name:'Synthetic Person',role:'Chef de partie',email:'',phone:'',location:'Dubai',summary:'Experienced chef preparing hot dishes and following food safety procedures.',experience:'Kitchen work and food preparation.',education:'',skills:'Food safety',languages:'English'}});
 const request=(path,value,lang)=>{const r=f.req('/api/'+path,value);r.headers.set('X-Job-Language',lang);return f.worker.fetch(r,f.env);};
 const ru=await (await request('match/prepare',{jobId:1,role:'Chef de partie'},'ru')).json();
 const en=await (await request('match/prepare',{jobId:1,role:'Chef de partie'},'en')).json();
 const rows=f.db.prepare('SELECT token,fingerprint FROM job_match_preparations').all();
 assert.notEqual(rows.find(r=>r.token===ru.token).fingerprint,rows.find(r=>r.token===en.token).fingerprint);
 const stale=await request('match/run',{token:ru.token,consent:true,consentVersion:ru.consentVersion},'en');
 assert.equal(stale.status,409);assert.equal((await stale.json()).error,'stale');
 assert.equal(f.db.prepare('SELECT COUNT(*) n FROM job_match_attempts').get().n,0);
});
