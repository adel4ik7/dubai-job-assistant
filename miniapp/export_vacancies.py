"""Export only public, visible vacancy records. Never reads CVs, users or sessions."""
import argparse, hashlib, json, re, sqlite3, sys
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit
from employer import extract_employer, clean_name
from reviewed_fields import load_reviews, reviewed_fields, caption_positions, heading

ROOT=Path(__file__).resolve().parent.parent
def safe_url(value):
    try:
        p=urlsplit(value or '')
        return value if p.scheme=='https' and p.hostname and not p.username and not p.password else ''
    except ValueError:return ''
def export(root=ROOT):
    sys.path.insert(0,str(root))
    from services.vacancy_locations import location_evidence, UAE_LOCATIONS
    from services.vacancy_parser import salary
    uri=(root/'data'/'bot.sqlite3').resolve().as_uri()+'?mode=ro'
    with closing(sqlite3.connect(uri,uri=True)) as db:
        db.row_factory=sqlite3.Row
        rows=db.execute("""SELECT v.*,s.title source_title FROM visible_vacancies v JOIN vacancy_sources s ON s.id=v.source_id
        WHERE v.detection_status IN ('vacancy','probably_vacancy') AND v.duplicate_of IS NULL
        AND (s.enabled=1 AND s.removed_at IS NULL OR EXISTS(SELECT 1 FROM vacancies d JOIN vacancy_sources ds ON ds.id=d.source_id WHERE d.duplicate_of=v.id AND ds.enabled=1 AND ds.removed_at IS NULL)) ORDER BY v.id LIMIT 10000""").fetchall()
    reviews=load_reviews()
    result=[]
    for r in rows:
        text=(r['combined_text'] or r['raw_text'] or r['ocr_text'] or '').strip()
        if not text:continue
        compensation=salary(text)
        reviewed=reviewed_fields(r,reviews)
        if reviewed.get('discard'):continue
        positions=reviewed.get('positions') or caption_positions(r['raw_text'] or '')
        places=location_evidence(text,r['location'] or '')
        cities=sorted(p for p in places if p in UAE_LOCATIONS)
        uae=bool(cities) and not bool(places-set(UAE_LOCATIONS))
        title=(r['role'] or '').strip() or 'Вакансия из источника'
        try:skills=json.loads(r['skills_json'] or '[]')
        except ValueError:skills=[]
        published=r['published_at'] or ''
        try:
            parsed=datetime.fromisoformat(published.replace('Z','+00:00'))
            if parsed.tzinfo is None:parsed=parsed.replace(tzinfo=timezone.utc)
            if parsed.timestamp()>datetime.now(timezone.utc).timestamp()+300:continue
            published=parsed.astimezone(timezone.utc).isoformat()
        except ValueError:published=''
        result.append({'id':r['id'],'title':heading(positions) if positions else title[:240],'positions':positions,'company':(reviewed.get('company') or extract_employer(r['raw_text'] or '') or clean_name(r['company'] or '') or extract_employer(text))[:180],'location':(r['location'] or '')[:160],'cities':cities,'uae':uae,'salaryMin':compensation['salary_min'],'salaryMax':compensation['salary_max'],'currency':(compensation['salary_currency'] or '')[:8],'description':text[:12000],'originalText':(r['raw_text'] or '').strip()[:8000],'sourceTitle':r['source_title'][:160],'sourceUrl':safe_url(r['source_url']),'applyUrl':safe_url(r['application_url']),'publishedAt':published,'skills':[v[:70] for v in skills[:16] if isinstance(v,str)] if isinstance(skills,list) else []})
    return {'schema':1,'exportedAt':datetime.now(timezone.utc).isoformat(),'jobs':result}
if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--root',type=Path,default=ROOT);parser.add_argument('--out',type=Path,default=Path('vacancies-export.json'));args=parser.parse_args();payload=export(args.root);args.out.write_text(json.dumps(payload,ensure_ascii=False,separators=(',',':')),encoding='utf-8');print(json.dumps({'exported':len(payload['jobs']),'knownUAE':sum(j['uae'] for j in payload['jobs']),'latestPublication':max((j['publishedAt'] for j in payload['jobs']),default=''),'privateTablesRead':False}))
