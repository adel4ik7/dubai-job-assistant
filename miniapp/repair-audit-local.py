"""Repair public salary fields only, guarded by the audited source snapshot."""
import json
import sqlite3
import sys
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
sys.path.insert(0,str(ROOT))
from services.vacancy_parser import salary
snapshot=json.loads((ROOT/'runtime/job-audit/snapshot.json').read_text(encoding='utf-8'))
report_path=ROOT/'miniapp/salary-audit-repairs.json'
changes=json.loads(report_path.read_text(encoding='utf-8')) if report_path.exists() else []
with sqlite3.connect(ROOT/'data/bot.sqlite3') as db:
    db.row_factory=sqlite3.Row
    for job in snapshot['jobs']:
        if job.get('web'):
            continue
        row=db.execute('SELECT id,source_url,combined_text,raw_text,ocr_text,salary_min,salary_max,salary_currency FROM vacancies WHERE id=?',(job['id'],)).fetchone()
        if not row or row['source_url']!=job['sourceUrl']:
            raise RuntimeError('Audited public source identity changed')
        text=(row['combined_text'] or row['raw_text'] or row['ocr_text'] or '').strip()
        if text[:12000]!=job['description']:
            raise RuntimeError('Audited public text changed; repeat audit before repair')
        parsed=salary(text)
        before=[row['salary_min'],row['salary_max'],row['salary_currency'] or '']
        after=[parsed['salary_min'],parsed['salary_max'],parsed['salary_currency'] or '']
        if before!=after:
            db.execute('UPDATE vacancies SET salary_min=?,salary_max=?,salary_currency=? WHERE id=?',(*after,job['id']))
            prior=next((change for change in changes if change['id']==job['id']),None)
            if prior:
                prior['after']=after
            else:
                changes.append({'id':job['id'],'before':before,'after':after})
report_path.write_text(json.dumps(changes,indent=2),encoding='utf-8')
print('Public salary records corrected:',len(changes))
