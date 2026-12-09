(()=>{
 'use strict';
 const labels={closed:'Вакансия закрыта',contact:'Контакт не работает',suspicious:'Подозрительное объявление'};
 const t=value=>window.JobI18n.t(value);
 window.JobReports={
  button({node,api,job}){
   const section=node('section','job-report'),toggle=node('button','text-button',t('Пожаловаться на вакансию'));
   const form=node('form','job-report-form'),status=node('p','field-help');
   form.hidden=true;toggle.type='button';toggle.setAttribute('aria-expanded','false');status.setAttribute('role','status');
   const choices=node('fieldset','job-report-choices');
   choices.append(node('legend','',t('Что не так с объявлением?')));
   for(const [reason,label] of Object.entries(labels)){
    const radio=node('input');radio.type='radio';radio.name='jobReportReason';radio.value=reason;radio.required=true;
    const row=node('label');row.append(radio,node('span','',t(label)));choices.append(row);
   }
   const submit=node('button','secondary-button',t('Отправить жалобу'));submit.type='submit';
   form.append(choices,submit);section.append(toggle,form,status);
   toggle.onclick=()=>{form.hidden=!form.hidden;toggle.setAttribute('aria-expanded',String(!form.hidden));};
   form.onsubmit=async event=>{
    event.preventDefault();if(submit.disabled)return;
    const reason=new FormData(form).get('jobReportReason');if(!reason)return;
    submit.disabled=true;status.textContent='';
    try{
     const result=await api('reports',{body:{jobId:job.id,reason}});
     status.textContent=t(result.duplicate?'Ты уже отправлял жалобу с этой причиной.':'Жалоба отправлена на проверку.');
     form.hidden=true;toggle.setAttribute('aria-expanded','false');form.reset();
    }catch(error){
     status.textContent=t(({auth:'Чтобы отправить жалобу, открой бота в Telegram.',report_limit:'Лимит жалоб на сегодня исчерпан.',missing:'Карточка уже недоступна.'})[error.message]||'Не удалось отправить жалобу. Попробуй ещё раз.');
    }finally{submit.disabled=false;}
   };
   return section;
  },
  admin({get,node,api,detail,onFeedChange}){
   const block=get('jobReportPanel'),open=get('openJobReports'),list=get('jobReportList'),status=get('jobReportStatus'),kind=get('jobReportKind'),more=get('jobReportMore');
   let serial=0,page=0,busy=false;
   async function load(append=false,notice=''){
    const current=++serial;
    if(!append){list.replaceChildren();page=0;}
    more.hidden=true;status.textContent=t('Загружаем жалобы…');
    try{
     const result=await api('admin/reports?'+new URLSearchParams({kind:kind.value,page}));
     if(current!==serial)return;
     status.textContent=notice||(!result.items.length&&!append?t('Жалоб в этом разделе пока нет.'):'');
     for(const item of result.items){
      const row=node('article','job-report-row');
      row.append(node('h3','',item.title));
      const counts=Object.entries(labels).filter(([key])=>item[key]).map(([key,label])=>t(label)+' · '+item[key]);
      row.append(node('p','field-help',counts.join('  /  ')),node('p','detail-date',t('Пользователей пожаловалось')+' · '+item.reporters));
      if(item.jobId){const link=node('button','text-button',t('Открыть карточку вакансии'));link.type='button';link.onclick=()=>detail(item.jobId);row.append(link);}
      const actions=node('div','review-actions');
      for(const [action,label] of kind.value==='archived'?[['restore','Вернуть в свежие по дате']]:[['archive','Убрать из свежих'],['dismiss','Оставить в ленте']]){
       const button=node('button',action==='archive'?'secondary-button':'text-button',t(label));button.type='button';
       button.onclick=async()=>{
        if(busy)return;busy=true;kind.disabled=true;button.disabled=true;
        try{
         await api('admin/reports',{body:{action,group:item.group_key,version:item.version}});
         if(action!=='dismiss')onFeedChange();
         await load(false,t(({archive:'Карточка убрана из свежих.',dismiss:'Жалоба проверена. Карточка оставлена в ленте.',restore:'Ограничение снято. Карточка показывается по дате публикации.'})[action]));
        }catch(error){
         if(error.message==='report_conflict')await load(false,t('Жалобы изменились. Проверь обновлённый список.'));
         else status.textContent=t('Не удалось сохранить решение. Попробуй ещё раз.');
        }finally{kind.disabled=false;button.disabled=false;busy=false;}
       };
       actions.append(button);
      }
      row.append(actions);list.append(row);
     }
     more.hidden=!result.hasMore;page++;
    }catch{if(current===serial){status.textContent=t('Не удалось загрузить жалобы. Попробуй ещё раз.');more.hidden=!append;}}
   }
   open.onclick=()=>{if(busy)return;block.hidden=!block.hidden;open.setAttribute('aria-expanded',String(!block.hidden));if(block.hidden)serial++;else load();};
   kind.onchange=()=>load();get('reloadJobReports').onclick=()=>{if(!busy)load();};more.onclick=()=>{if(!busy)load(true);};
  }
 };
})();
