// Translate authored UI only. Never inspect or replace dynamic vacancy/CV/user text.
(()=>{
  'use strict';
  let language='ru', catalog={}, started=false, dirty=false, pending=0;
  const t=text=>language==='en'?(catalog[text]??text):text;
  const locale=()=>language==='en'?'en-GB':'ru-RU';
  const get=id=>document.getElementById(id);
  const dialog=get('languageDialog'), status=get('languageStatus');
  const nativeFetch=window.fetch.bind(window);
  // A language switch must not interrupt uploads, saves or AI requests.
  window.fetch=async(...args)=>{
    const method=(args[1]?.method||args[0]?.method||'GET').toUpperCase();
    const write=!['GET','HEAD'].includes(method);
    if(write)pending++;
    try{return await nativeFetch(...args);}finally{if(write)pending--;}
  };
  document.addEventListener('input',event=>{if(!dialog.contains(event.target))dirty=true;});
  async function preferences(value){
    const init=window.Telegram?.WebApp?.initData;
    if(!init){
      if(value){sessionStorage.setItem('job-guest-language',value);return value;}
      const saved=sessionStorage.getItem('job-guest-language');
      return ['ru','en'].includes(saved)?saved:null;
    }
    const response=await nativeFetch('/api/language',{
      method:value?'POST':'GET',cache:'no-store',signal:AbortSignal.timeout(15000),
      headers:{Authorization:'tma '+init,...(value?{'Content-Type':'application/json'}:{})},
      ...(value?{body:JSON.stringify({language:value})}:{})
    });
    if(!response.ok)throw Error('preferences');
    const data=await response.json();
    if(data.language!==null&&!['ru','en'].includes(data.language))throw Error('preferences');
    return data.language;
  }
  function applyStatic(){
    document.documentElement.lang=language;
    // Capture only the original HTML before application modules start rendering.
    const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
    const nodes=[];while(walker.nextNode())nodes.push(walker.currentNode);
    for(const node of nodes){
      if(node.parentElement.closest('script,style,#languageDialog,#changeLanguage'))continue;
      const source=node.textContent.trim();
      if(Object.hasOwn(catalog,source)){
        // An option without a value must keep its original submitted value.
        if(node.parentElement.tagName==='OPTION'&&!node.parentElement.hasAttribute('value'))node.parentElement.value=source;
        node.textContent=node.textContent.replace(source,t(source));
      }
    }
    for(const element of document.querySelectorAll('[placeholder],[aria-label],[title],[alt]')){
      for(const attr of ['placeholder','aria-label','title','alt']){
        const source=element.getAttribute(attr);if(source&&Object.hasOwn(catalog,source))element.setAttribute(attr,t(source));
      }
    }
    get('languageCode').textContent=language.toUpperCase();
    const label=language==='en'?'Change language · English':'Сменить язык · Русский';
    get('changeLanguage').setAttribute('aria-label',label);
    get('changeLanguage').title=label;
  }
  function error(){
    status.textContent='Не удалось загрузить или сохранить язык. Проверьте соединение и повторите. При истёкшем входе откройте приложение заново через Telegram.\nCould not load or save your language. Check your connection and retry. If your session expired, reopen the app through Telegram.';
    get('languageRetry').hidden=false;
  }
  let resolveReady;
  const ready=new Promise(resolve=>resolveReady=resolve);
  function finish(value){language=value;dialog.close();applyStatic();started=true;resolveReady();}
  async function boot(){
    status.textContent='Загрузка / Loading…';
    get('languageRetry').hidden=true;
    try{
      const response=await nativeFetch('/i18n-en.json?v=reports-v1',{signal:AbortSignal.timeout(15000)});
      if(!response.ok)throw Error('catalog');catalog=await response.json();
      const saved=await preferences();
      if(saved)finish(saved);else{status.textContent='';if(!dialog.open)dialog.showModal();}
    }catch{if(!dialog.open)dialog.showModal();error();}
  }
  for(const button of dialog.querySelectorAll('[data-language]'))button.onclick=async()=>{
    if(pending){status.textContent=language==='en'?'Wait for the current action to finish.':'Дождитесь завершения текущего действия.';return;}
    const value=button.dataset.language;
    if(started&&value===language){dialog.close();return;}
    if(started&&dirty&&!confirm(t('Закрыть без сохранения изменений?')))return;
    for(const b of dialog.querySelectorAll('button'))b.disabled=true;
    status.textContent='Сохранение / Saving…';
    try{
      if(!Object.keys(catalog).length)throw Error('catalog');
      const saved=await preferences(value);if(saved!==value)throw Error('preferences');
      if(started)location.reload();else finish(saved);
    }catch{error();}finally{for(const b of dialog.querySelectorAll('button'))b.disabled=false;}
  };
  dialog.addEventListener('cancel',event=>{if(!started)event.preventDefault();});
  get('languageCancel').onclick=()=>dialog.close();
  get('languageRetry').onclick=()=>{if(started){status.textContent=language==='en'?'Choose a language to retry saving.':'Выберите язык, чтобы повторить сохранение.';get('languageRetry').hidden=true;}else boot();};
  get('changeLanguage').onclick=()=>{
    status.textContent=pending?(language==='en'?'Wait for the current action to finish.':'Дождитесь завершения текущего действия.'):'';
    get('languageRetry').hidden=true;get('languageCancel').hidden=false;dialog.showModal();
  };
  window.JobI18n={t,locale,language:()=>language,ready};
  boot();
})();
