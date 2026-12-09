import {cloudQuery} from './cloud-query.mjs';
const literal=value=>value===null?'NULL':typeof value==='number'&&Number.isFinite(value)?String(value):"'"+String(value).replaceAll("'","''")+"'";
export function expandedSQL(statements){return statements.map(s=>{let index=0;const sql=s.sql.replace(/'(?:''|[^'])*'|\?/g,match=>match==='?'?literal(s.params[index++]):match);if(index!==s.params.length)throw Error('SQL parameter mismatch');return sql;}).join(';');}
const statement=(sql,params=[])=>({sql,params,bind(...values){return statement(sql,values);},async all(){return(await cloudQuery(sql,params))[0];},async first(){return(await this.all()).results[0]??null;},async run(){return(await cloudQuery(sql,params))[0];}});
export const cloudDB={prepare:statement,async batch(statements){
 // The REST API cannot bind parameters to multiple statements and limits SQL
 // text to 100 KB. Large manual operations use individually bound statements;
 // production Worker D1.batch remains transactional. All manual writes are
 // idempotent public-source operations and may safely be repeated after a fault.
 if(statements.some(s=>new TextEncoder().encode(expandedSQL([s])).length>90000)){
  const results=[];for(const s of statements)results.push(...await cloudQuery(s.sql,s.params));return results;
 }
 return cloudQuery(expandedSQL(statements));
}};
