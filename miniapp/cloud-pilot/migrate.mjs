import fs from 'node:fs';
import {cloudQuery} from '../cloud-query.mjs';
const r=await cloudQuery(fs.readFileSync(new URL('./schema.sql',import.meta.url),'utf8'));
console.log(JSON.stringify({ok:r.every(x=>x.success),tables:'job_cloud_pilot_*',publicJobTablesChanged:false}));
