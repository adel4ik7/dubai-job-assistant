"""Manual laptop -> cloud public vacancy sync. No user/CV/session data uploaded."""
import argparse, hashlib, hmac, json, subprocess, sys, time, urllib.request, urllib.error, uuid
from pathlib import Path
from export_vacancies import export

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--root',type=Path,default=Path(__file__).resolve().parent.parent);parser.add_argument('--collect',action='store_true',help='Read up to 50 latest public posts per configured source before export');parser.add_argument('--export-only',action='store_true');args=parser.parse_args();root=args.root.resolve();folder=Path(__file__).resolve().parent
    if not (root/'collector.py').is_file():raise RuntimeError('Project folder not found. Use --root with Dubai Job Assistant folder.')
    if args.collect:
        result=subprocess.run([sys.executable,str(root/'collector.py'),'--backfill','50'],cwd=root)
        if result.returncode:raise RuntimeError('Collector did not complete. Cloud data was not replaced.')
    data=export(root);output=folder/'vacancies-export.json';output.write_text(json.dumps(data,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
    if args.export_only:print('Exported public vacancies:',len(data['jobs']));return
    if not data['jobs']:raise RuntimeError('Empty export: cloud data was not replaced.')
    settings={}
    for line in (folder/'.env').read_text(encoding='utf-8-sig').splitlines():
        name,sep,value=line.partition('=')
        if sep and name.strip()=='IMPORT_KEY':settings['IMPORT_KEY']=value.strip().strip('"').strip("'")
    if not settings.get('IMPORT_KEY'):raise RuntimeError('Private import credential missing in miniapp/.env.')
    origin='https://dubai-job-assistant.adel4ik1926.workers.dev';generation=str(uuid.uuid4())
    def send(action,value):
        raw=json.dumps(value,ensure_ascii=False,separators=(',',':')).encode('utf-8');path='/api/import/'+action;stamp=str(int(time.time()*1000));signed='POST\n'+path+'\n'+stamp+'\n'+hashlib.sha256(raw).hexdigest();signature=hmac.new(settings['IMPORT_KEY'].encode(),signed.encode(),hashlib.sha256).hexdigest()
        for attempt in range(3):
            request=urllib.request.Request(origin+path,data=raw,headers={'Content-Type':'application/json','User-Agent':'DubaiJobAssistantSync/1.0','X-Job-Time':stamp,'X-Job-Signature':signature})
            try:
                with urllib.request.urlopen(request,timeout=30) as response:return json.load(response)
            except urllib.error.HTTPError as error:
                if error.code<500 or attempt==2:raise RuntimeError('Cloud import returned HTTP '+str(error.code)+'. No partial snapshot is shown.') from None
            except (TimeoutError, ConnectionError):
                if attempt==2:raise RuntimeError('Cloud connection timed out or disconnected. No partial snapshot is shown.') from None
            except urllib.error.URLError as error:
                if attempt==2:raise RuntimeError('Cloud connection failed ('+type(error.reason).__name__+'). No partial snapshot is shown.') from None
    send('begin',{'generation':generation,'total':len(data['jobs']),'chunks':(len(data['jobs'])+9)//10,'exportedAt':data['exportedAt']})
    for start in range(0,len(data['jobs']),10):send('chunk',{'generation':generation,'seq':start//10,'jobs':data['jobs'][start:start+10]})
    result=send('commit',{'generation':generation});print('Cloud vacancies updated:',result.get('total',len(data['jobs'])));print('Newest publication:',max(j['publishedAt'] for j in data['jobs']));print('Profiles, saved jobs and CVs were not replaced.')
if __name__=='__main__':
    try:main()
    except KeyboardInterrupt:print('Interrupted; previously published cloud data remains available.');sys.exit(130)
    except Exception as error:print(str(error) if isinstance(error,RuntimeError) else 'Update failed; original data preserved.');sys.exit(1)
