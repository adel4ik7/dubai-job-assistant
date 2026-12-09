"""Apply source-reviewed fields only to the exact source snapshot they came from."""
import hashlib, json, re
from pathlib import Path

def fingerprint(source_url, raw, combined):
    return hashlib.sha256(json.dumps([source_url, raw, combined],ensure_ascii=False,separators=(',',':')).encode()).hexdigest()

def caption_positions(text):
    """Read an explicit list, preferring the first English list over its translation."""
    lines=text.splitlines()
    for index,line in enumerate(lines):
        if not re.fullmatch(r'\s*(?:positions?|open positions|вакансии|открытые вакансии|доступные вакансии)\s*[:：]?\s*',line,re.I):continue
        result=[]
        for following in lines[index+1:]:
            if not following.strip():
                if result:break
                continue
            item=re.match(r'^\s*(?:[-–—•*]|\d+[.)])\s*(\S.*)$',following)
            if not item:break
            title=item[1].strip()
            if not 2<=len(title)<=160 or re.search(r'https?://|@|^и другие|^other positions',title,re.I):continue
            if title.casefold() not in {v.casefold() for v in result}:result.append(title)
            if len(result)==20:break
        if result:return result
    return []

def load_reviews(folder=None):
    folder=folder or Path(__file__).resolve().parent
    try:
        data=json.loads((folder/'reviewed-enrichment.json').read_text(encoding='utf-8'))
        return {str(v['id']):v for v in data['items']}
    except FileNotFoundError:return {}

def reviewed_fields(row,reviews):
    record=reviews.get(str(row['id']))
    if not record:return {}
    raw=row['raw_text'] or '';combined=(row['combined_text'] or row['raw_text'] or row['ocr_text'] or '').strip()
    if record.get('fingerprint')!=fingerprint(row['source_url'],raw,combined):return {}
    result={}
    if record.get('discard') is True:return {'discard':True}
    company=record.get('company')
    if isinstance(company,str) and 2<=len(company)<=180:result['company']=company
    positions=record.get('positions')
    if isinstance(positions,list) and 1<=len(positions)<=20 and all(isinstance(v,str) and 2<=len(v)<=160 for v in positions):result['positions']=list(dict.fromkeys(positions))
    return result

def heading(positions):
    return (' · '.join(positions[:3])+(' · +'+str(len(positions)-3) if len(positions)>3 else ''))[:240]
