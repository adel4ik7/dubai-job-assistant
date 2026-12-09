const norm=s=>s.normalize('NFKC').replace(/\s+/g,' ').trim().toLowerCase();
export function validate(value,text,hasImage=false){
 const issues=[];if(!value||typeof value!=='object'||Array.isArray(value))return{ok:false,issues:['invalid_object']};
 const keys=['company','location','positions','emails','phones','warnings'];if(Object.keys(value).sort().join()!==keys.sort().join())issues.push('unexpected_fields');
 const source=norm(text),seen=new Set();
 function supported(value,label){if(typeof value!=='string'||!value.trim()||value.length>500){issues.push(label+':invalid');return false;}if(!hasImage&&!source.includes(norm(value))){issues.push(label+':not_in_source');return false;}return true;}
 for(const field of ['company','location']){const v=value[field];if(!v||typeof v!=='object'||!('name'in v)||!('evidence'in v)){issues.push(field+':invalid');continue;}if(v.name===null){if(v.evidence!==null)issues.push(field+':orphan_evidence');continue;}supported(v.name,field);supported(v.evidence,field+'_evidence');if(typeof v.evidence==='string'&&typeof v.name==='string'&&!norm(v.evidence).includes(norm(v.name)))issues.push(field+':name_not_in_evidence');}
 if(!Array.isArray(value.positions)||value.positions.length>20)issues.push('positions:invalid');else for(const [i,v]of value.positions.entries()){
  if(!v||typeof v!=='object'){issues.push('position:invalid');continue;}supported(v.title,'title_'+i);supported(v.evidence,'title_evidence_'+i);if(typeof v.title==='string'){if(seen.has(norm(v.title)))issues.push('duplicate_title');seen.add(norm(v.title));if(typeof v.evidence!=='string'||!norm(v.evidence).includes(norm(v.title)))issues.push('title:not_in_evidence');}
  if(v.salaryText!==null)supported(v.salaryText,'salary_'+i);
  if(!Array.isArray(v.requirements)||v.requirements.length>5)issues.push('requirements:invalid');else for(const requirement of v.requirements)supported(requirement,'requirement_'+i);
 }
 for(const field of ['emails','phones']){if(!Array.isArray(value[field])||value[field].length>8){issues.push(field+':invalid');continue;}for(const contact of value[field]){supported(contact,field);if(field==='emails'&&(typeof contact!=='string'||!/^\S+@\S+\.\S+$/.test(contact)))issues.push('email:invalid');}}
 if(!Array.isArray(value.warnings)||value.warnings.length>5||value.warnings.some(v=>typeof v!=='string'||v.length>500))issues.push('warnings:invalid');
 if(Array.isArray(value.positions)){
  const titles=value.positions.map(v=>typeof v?.title==='string'?v.title:'');
  if(titles.some(v=>/^(?:Vacancies Middle East|Вакансии в странах Ближнего Востока)$/i.test(v.trim())))issues.push('title:source_footer');
  if(titles.filter(v=>/[a-z]/i.test(v)&&!/[а-яё]/i.test(v)).length>=2&&titles.filter(v=>/[а-яё]/i.test(v)).length>=2)issues.push('bilingual_positions_need_dedup_review');
  const salaries=value.positions.map(v=>v?.salaryText).filter(v=>typeof v==='string'&&v.trim());if(salaries.length>1&&new Set(salaries.map(norm)).size<salaries.length)issues.push('salary_scope_needs_review');
  if(value.positions.length===20)issues.push('position_limit_reached');
 }
 if(/в этой подборке собраны каналы|подборка каналов про вакансии/i.test(text))issues.push('document:channel_directory_not_vacancy');
 return{ok:issues.length===0,issues,requiresVisualReview:hasImage};
}
