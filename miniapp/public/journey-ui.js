(()=>{'use strict';
 const DAY=86400000;
 const timestamp=value=>{const n=typeof value==='number'?value:Date.parse(value);return Number.isFinite(n)&&n>0?n:null;};
 function freshness(job,now=Date.now()){
  const checked=timestamp(job.sourceCheck?.checkedAt),verified=timestamp(job.web?.verifiedAt);
  const time=job.web?verified:checked,validTime=time!==null&&time<=now+300000?time:null;
  if(job.web?.closed)return{kind:'warning',label:'Нет на сайте работодателя',checkedAt:validTime,note:'Объявление не найдено при проверке. Уточни у работодателя, продолжается ли набор.'};
  if(job.sourceCheck?.status==='unavailable')return{kind:'warning',label:'Оригинал недоступен',checkedAt:validTime,note:'Публикация удалена или источник не ответил. Это не подтверждает закрытие набора.'};
  if(job.sourceCheck?.status==='changed')return{kind:'warning',label:'Объявление изменилось',checkedAt:validTime,note:'Условия могли измениться после загрузки. Сверь их с оригиналом перед откликом.'};
  if(validTime&&now-validTime>7*DAY)return{kind:'neutral',label:'Проверка устарела',checkedAt:validTime,note:'Источник проверяли больше недели назад. Уточни актуальность перед откликом.'};
  if(validTime&&(job.web||job.sourceCheck?.status==='available'))return{kind:'checked',label:job.web?'Есть на сайте работодателя':'Оригинал доступен',checkedAt:validTime,note:'Проверена доступность объявления. Открытый набор и условия подтверждает работодатель.'};
  return{kind:'neutral',label:'Актуальность не подтверждена',checkedAt:null,note:'Дата публикации не подтверждает, что набор ещё открыт. Проверь оригинал и условия.'};
 }
 function safePhoto(value){try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&((/^cdn[0-9]*\.telesco\.pe$/.test(u.hostname)&&u.pathname.startsWith('/file/'))||(u.origin==='https://dubai-job-cloud-pilot.adel4ik1926.workers.dev'&&/^\/media\/[a-f0-9]{64}$/.test(u.pathname)&&!u.search&&!u.hash));}catch{return false;}}
 window.JobJourney={freshness,safePhoto};
 window.initJobJourney=function({get,node,api,app,toast,show,recommendations,applications,openUrl}){
  const t=text=>window.JobI18n.t(text),setupDialog=get('searchSetupDialog'),replyDialog=get('replyDialog');
  let setup=null,setupEpoch=0,step=0,saving=false,replyEpoch=0,replyJob=null,accountKey=null,interaction=0,pendingMode=null;
  function status(id,text='',error=false){get(id).textContent=text;get(id).hidden=!text;get(id).classList.toggle('error',error);}
  function backButton(){try{if(setupDialog.open||replyDialog.open||get('detailDialog').open)app?.BackButton?.show();else app?.BackButton?.hide();}catch{}}
  function closeSetup(){if(saving)return;setupEpoch++;setupDialog.close();backButton();}
  function closeReply(){replyEpoch++;replyJob=null;replyDialog.close();backButton();}
  function persistMode(){if(!accountKey||!pendingMode)return;try{localStorage.setItem('job-search-feed:'+accountKey,pendingMode);}catch{}}
  function savedMode(value){interaction++;pendingMode=value;persistMode();}
  function returningSearch(hasRole){get('jobsView').classList.toggle('returning-search',hasRole);get('returnSearchTitle').hidden=!hasRole;get('startSearch').textContent=t(hasRole?'Изменить мой поиск':'Подобрать мне вакансии');}
  function showPersonal(){savedMode('personal');show('jobs');if(!recommendations.isPersonal())recommendations.selectPersonal();}
  function renderStep(){
   for(const panel of setupDialog.querySelectorAll('[data-search-step]')){const active=Number(panel.dataset.searchStep)===step;panel.hidden=!active;for(const control of panel.querySelectorAll('input,select'))control.disabled=!active;}
   get('searchSetupProgress').textContent=t('Шаг ')+(step+1)+t(' из 3');get('searchSetupBack').hidden=step===0;
   get('searchSetupNext').textContent=t(step===2?'Показать подборку':'Дальше');
   get(step===0?'setupRole':step===1?'setupCity':'setupSalary').focus();
  }
  function fillSetup(value){setup=value;get('setupRole').value=value.role;get('setupCity').value=value.city;get('setupSalary').value=value.minimum||'';get('setupUnknownSalary').checked=value.includeUnknownSalary;}
  function setupError(error){return t(({auth:'Открой приложение через Telegram, чтобы сохранить свою подборку.',conflict:'Условия изменились на другом устройстве. Твой ввод сохранён в форме. Загрузи сохранённые условия перед повторной попыткой.',input:'Проверь должность, город и зарплату. Зарплата — целое число от 0 до 100 000 AED.'})[error.message]||'Не удалось сохранить подборку. Проверь интернет и попробуй ещё раз.');}
  async function readSetup(fill=true){
   const current=++setupEpoch;for(const e of setupDialog.querySelectorAll('input,select'))e.disabled=true;get('searchSetupNext').disabled=true;get('searchSetupReload').hidden=true;status('searchSetupStatus',t('Загружаем условия поиска…'));
   try{const value=await api('recommendations/setup');if(current!==setupEpoch)return;
    accountKey=value.accountKey;persistMode();if(fill)fillSetup(value.setup);else setup=value.setup;returningSearch(!!value.setup.role);
    status('searchSetupStatus');get('searchSetupNext').disabled=false;renderStep();
   }catch(e){if(current!==setupEpoch)return;status('searchSetupStatus',setupError(e),true);get('searchSetupReload').hidden=false;}
  }
  function openSetup(){interaction++;step=0;setup=null;if(!setupDialog.open)setupDialog.showModal();renderStep();backButton();readSetup();}
  get('startSearch').onclick=openSetup;get('searchSetupSkip').onclick=()=>{if(saving)return;closeSetup();recommendations.selectAll();};
  get('closeSearchSetup').onclick=closeSetup;setupDialog.addEventListener('cancel',event=>{event.preventDefault();closeSetup();});
  get('searchSetupBack').onclick=()=>{if(!saving){step=Math.max(0,step-1);renderStep();}};
  get('searchSetupReload').onclick=()=>{if(!saving)readSetup();};
  get('searchSetupForm').onsubmit=async event=>{
   event.preventDefault();if(!setup||saving)return;
   const role=get('setupRole').value.trim(),salary=get('setupSalary').value.trim();
   if(step===0&&!role){get('setupRole').reportValidity();return;}
   if(step<2){step++;status('searchSetupStatus');renderStep();return;}
   if(salary&&!/^\d{1,6}$/.test(salary)||Number(salary)>100000){status('searchSetupStatus',setupError({message:'input'}),true);return;}
   saving=true;for(const e of setupDialog.querySelectorAll('button,input,select'))e.disabled=true;
   try{const value=await api('recommendations/setup',{body:{role,city:get('setupCity').value,minimum:Number(salary||0),includeUnknownSalary:get('setupUnknownSalary').checked,profileRevision:setup.profileRevision,preferencesRevision:setup.preferencesRevision}});
    setup=value.setup;saving=false;closeSetup();returningSearch(!!setup.role);showPersonal();toast(t('Подборка готова. Профиль и CV можно заполнить позже.'));
   }catch(e){status('searchSetupStatus',setupError(e),true);if(e.message==='conflict')get('searchSetupReload').hidden=false;}
   finally{saving=false;for(const e of setupDialog.querySelectorAll('button,input,select'))e.disabled=false;if(setupDialog.open)renderStep();}
  };
  function freshnessNode(job,detail=false){
   const info=freshness(job),box=node(detail?'section':'div','job-freshness '+info.kind+(detail?' freshness-detail':''));
   box.append(node('strong','',t(info.label)));
   if(info.checkedAt){const time=new Date(info.checkedAt).toLocaleString(window.JobI18n.locale(),{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Dubai'});box.append(node('span','',t('Проверено: ')+time+t(' · Дубай')));}
   if(detail)box.append(node('p','field-help',t(info.note)));else box.title=t(info.note);
   return box;
  }
  function selectedRole(){return get('replyRole').value||replyJob?.title||'';}
  function contactHref(contact){
   const role=selectedRole();
   if(contact.kind==='email')return'mailto:'+encodeURIComponent(contact.value)+'?subject='+encodeURIComponent('Application for '+role);
   if(contact.kind==='phone'&&/^\+[1-9][0-9]{7,14}$/.test(contact.value))return'tel:'+contact.value;
   if(contact.kind==='whatsapp'&&/^https:\/\/wa\.me\/[1-9][0-9]{7,14}$/.test(contact.url||''))return contact.url+'?text='+encodeURIComponent('Hello, I would like to apply for '+role+'.');
   try{const url=new URL(contact.url);if(url.protocol==='https:'&&!url.username&&!url.password)return url.href;}catch{}
   return null;
  }
  function renderContacts(contacts){
   const list=get('replyContacts');list.replaceChildren();
   const labels={email:'Написать на email',telegram:'Написать в Telegram',whatsapp:'Открыть WhatsApp',phone:'Позвонить',link:replyJob?.web?'Перейти к работодателю':'Открыть ссылку для отклика'};
   for(const contact of contacts){
    const box=node('article','reply-contact'),value=node('p','contact-value',contact.kind==='telegram'?'@'+contact.value:contact.value),actions=node('div','contact-actions'),href=contactHref(contact);
    if(href){const a=node('a','secondary-button',t(labels[contact.kind]||'Открыть контакт'));a.href=href;a.rel='noopener noreferrer';
     if(href.startsWith('https:')){a.target='_blank';a.onclick=event=>{event.preventDefault();openUrl(href);};}
     actions.append(a);
    }
    const copy=node('button','text-button',t('Копировать'));copy.type='button';copy.onclick=async()=>{try{await navigator.clipboard.writeText(contact.value);toast(t('Контакт скопирован'));}catch{toast(t('Не удалось скопировать. Можно выделить текст вручную.'));}};actions.append(copy);
    const evidence=node('details','contact-evidence');evidence.append(node('summary','',t('Показать в тексте объявления')),node('blockquote','',contact.quote));box.append(value,actions,evidence);list.append(box);
   }
  }
  async function openReply(job){
   const current=++replyEpoch;replyJob=job;get('replyTitle').textContent=job.company||t('Отклик на вакансию');get('replyContacts').replaceChildren();get('replyFreshness').replaceChildren(freshnessNode(job,true));get('replyRetry').hidden=true;
   const roles=job.positions?.length?job.positions:[job.originalTitle||job.title];get('replyRole').replaceChildren(...roles.map(role=>{const option=node('option','',role);option.value=role;return option;}));get('replyRole').value=roles.includes(job.matchedRoles?.[0])?job.matchedRoles[0]:roles[0];get('replyRoleLabel').hidden=roles.length<2;
   get('replyRoleSummary').textContent=roles.length===1?roles[0]:t('Выбери должность — она попадёт в тему письма.');
   get('replyOriginal').hidden=!job.sourceUrl;get('replyOriginal').onclick=()=>openUrl(job.sourceUrl);
   get('replyPrepare').onclick=()=>{const selected={...job,matchedRoles:[selectedRole()]};closeReply();applications.openJob(selected);};
   if(!replyDialog.open)replyDialog.showModal();backButton();status('replyStatus',t('Ищем способы отклика…'));
   try{const value=await api('job/'+job.id+'/contacts');if(current!==replyEpoch||!replyDialog.open)return;
    status('replyStatus',value.contacts.length?t('Выбери способ отклика. Отправку подтверждаешь в открывшемся приложении.'):t('Контакты не найдены в тексте. Они могут быть на картинке — открой оригинал.'));
    renderContacts(value.contacts);get('replyRole').onchange=()=>renderContacts(value.contacts);
   }catch{if(current!==replyEpoch)return;status('replyStatus',t('Не удалось загрузить контакты. Оригинал объявления можно открыть ниже.'),true);get('replyRetry').hidden=false;get('replyRetry').onclick=()=>openReply(job);}
  }
  get('closeReply').onclick=closeReply;replyDialog.addEventListener('cancel',event=>{event.preventDefault();closeReply();});
  async function initialise(){
   if(!app?.initData)return;
   const initialSetupEpoch=setupEpoch;
   try{const value=await api('recommendations/setup',{signal:AbortSignal.timeout(3000)});accountKey=value.accountKey;persistMode();
    if(initialSetupEpoch!==setupEpoch||setupDialog.open||saving)return;setup=value.setup;returningSearch(!!setup.role);
    if(interaction)return;
    let mode;try{mode=localStorage.getItem('job-search-feed:'+accountKey);}catch{}
    if(setup.role&&mode!=='all')recommendations.selectPersonal();
   }catch{/* A slow or unavailable private setup falls back to the public feed. */}
  }
  return{openSetup,openReply,initialise,freshnessNode,rememberMode:savedMode,hasOpenDialog:()=>setupDialog.open||replyDialog.open,closeTop(){if(replyDialog.open)closeReply();else closeSetup();}};
 };
})();
