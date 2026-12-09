(()=>{'use strict';
 const labels={experience:'Опыт',english:'Английский',visa:'Виза',housing:'Проживание',meals:'Питание',transport:'Транспорт',schedule:'График'};
 const flags={older_than_30_days:'Старше 30 дней',date_uncertain:'Проверь дату',not_a_vacancy:'Реклама или не вакансия',outside_uae:'Локация вне ОАЭ',company_unknown:'Проверь компанию',location_unknown:'Проверь локацию',duplicate_content:'Есть похожая публикация',incomplete_images:'Не все изображения доступны',source_unavailable:'Оригинал недоступен'};
 window.VacancyQuality={
  flags(node,quality){const box=node('div','quality-flags');for(const key of quality?.flags||[]){if(!flags[key])continue;const badge=node('span','quality-flag',window.JobI18n.t(flags[key]));badge.dataset.qualityFlag=key;box.append(badge);}return box;},
  preview(node,rows){
   const list=node('ul','condition-preview');
   for(const row of rows||[]){if(labels[row.key]&&row.quote)list.append(node('li','',row.quote));}
   return list;
  },
  why(node,job,compact=false){
   if(!job.recommendationReasons?.length)return null;
   const t=s=>window.JobI18n.t(s),box=node(compact?'div':'section','match-explanation');
   if(compact){
    const salary=(job.positions?.length>1?null:{minimum:'Минимум по зарплате совпал',range:'Бюджет подходит по верхней границе',unknown:'Зарплата требует уточнения'}[job.recommendationSalary]);
    box.append(node('p','',t('Совпала должность')+(salary?' · '+t(salary):'')));
   }else{
    const list=node('ul');
    for(const reason of job.recommendationReasons)list.append(node('li','',reason));
    box.append(node('h3','section-title',t('Почему в подборке')),list);
   }
   return box;
  },
  conditions(node,conditions,multiple=false){
   const t=s=>window.JobI18n.t(s),section=node('section','vacancy-conditions');section.append(node('h3','section-title',t('Условия из объявления')));
   const rows=Array.isArray(conditions)?conditions.filter(r=>labels[r.key]):[],known=rows.filter(r=>typeof r.quote==='string'&&r.quote.trim());
   if(!known.length){section.append(node('p','field-help',t('Условия не выделены в тексте. Они могут быть на картинке — проверь оригинал.')));return section;}
   const list=node('dl','condition-grid');for(const row of rows){if(!['experience','english','visa','housing'].includes(row.key)&&!row.quote)continue;const pair=node('div','condition-pair');pair.append(node('dt','',t(labels[row.key])),node('dd',row.quote?'':'unknown',row.quote?(row.truncated?'… ':'')+row.quote+(row.truncated?' …':''):t('Уточни в оригинале')));list.append(pair);}section.append(list,node('p','field-help',t(multiple?'Это условия объявления в целом. Для выбранной должности уточни их у работодателя.':'Показаны цитаты из текста, без догадок. Условия уточняй у работодателя.')));return section;
  }
 };
})();
