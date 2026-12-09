export const SOURCES=Object.freeze(['job_in_dubai','jobking_org']);
export function validateInput(value){
 if(!value||!SOURCES.includes(value.source))throw Error('source_not_allowed');
 for(const key of ['before','minId','checkId'])if(value[key]!==undefined&&(!Number.isSafeInteger(value[key])||value[key]<0||value[key]>2147483647))throw Error('invalid_cursor');
 return{source:value.source,before:value.before||0,minId:value.minId||0,checkId:value.checkId||0};
}
export function normaliseMessages(source,messages,time=Date.now()){
 if(!SOURCES.includes(source))throw Error('source_not_allowed');
 return messages.filter(m=>m.className==='Message'&&Number.isSafeInteger(m.id)&&m.id>0&&Number.isFinite(m.date)&&m.date*1000<=time+300000).map(m=>({source,id:m.id,text:typeof m.message==='string'?m.message.slice(0,12000):'',publishedAt:new Date(m.date*1000).toISOString(),hasPhoto:m.media?.className==='MessageMediaPhoto',groupedId:m.groupedId?.toString()||null}));
}
