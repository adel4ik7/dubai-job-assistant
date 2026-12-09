"""Extract explicit employer names, never guess a company from email/channel names."""
import re

def clean_name(value):
    value=re.sub(r'^[^\w]+|[^\w.)]+$', '', value.strip(), flags=re.UNICODE)
    value=re.sub(r'\s+', ' ', value).strip(' .!|:-')
    if not 3<=len(value)<=120 or len(value.split())>12 or re.search(r'https?://|@|\d{4,}',value):return ''
    if any(char in value for char in '|:!') or re.search(r'\b(?:we|our|us|you|your|everyone|teacher|assistant|associate|looking|join|team|rooftop|hiring|vacanc\w*|positions?|salary|benefits|provided|experience|required|confidential|undisclosed|not disclosed|sponsored|visa|компания не указана|chef|commis|waiter|waitress|attendant|auditor|coordinator|cashier|hostess|bell boy|manager|supervisors?|instructor|professional|servers?)\b',value,re.I):return ''
    if value.lower() in {'dubai','uae','abu dhabi','sharjah','ajman'} or re.search(r'\b(?:al|and)$',value,re.I):return ''
    if re.match(r'^(?:we|our|a|an|the company|leading|reputed|reputable|join|grow|job openings|catering company|hospitality company|construction company|recruitment agency|restaurant in|hotel in)\b',value,re.I):return ''
    return value

def extract_employer(text):
    lines=[re.sub(r'^[\s*•📌🏢💼✅🔹\-–—]+','',line).strip() for line in text[:24000].splitlines()]
    for line in lines:
        match=re.match(r'^(?:company(?: name)?|employer|компания|работодатель)\s*[:–-]\s*(.+)$',line,re.I)
        if match and (name:=clean_name(match[1])):return name
    for line in lines:
        for pattern in [r'^(.{3,120}?)(?:,\s*(?:Dubai|UAE|Abu Dhabi))?\s+(?:is|are)\s+(?:(?:now\s+)?hiring\b|looking for\b|seeking\b)',r'^we\s+are\s+hiring\s*[!|:–—-]+\s*(.{3,120}?)(?:,\s*(?:Dubai|UAE|Abu Dhabi))?[!.]*$']:
            match=re.match(pattern,line,re.I)
            if match and (name:=clean_name(match[1])):return name
    for line in lines:
        match=re.fullmatch(r"([A-Z][A-Za-z0-9&'’., -]{1,100}\s(?:L\.?L\.?C\.?|FZ-LLC|Hotels?|Resorts?|Restaurants?|Group|Services Company))(?:\s+a)?[.!]*",line)
        if match and (name:=clean_name(match[1])):
            generic={'technical','service','services','works','landscaping','for','aluminium','aluminum','and','glass','industries','industry','shipping','furniture','consultancy','it','security','solutions','llc','l','c','cad','group','company','hotel','hotels','restaurant','resort','georgian'}
            if any(word.lower() not in generic for word in re.findall(r'[A-Za-z]+',name)):return name
    return ''
