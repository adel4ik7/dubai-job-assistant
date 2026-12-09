"""User-operated, separate login for the two-source cloud collector."""
import asyncio,sys,json,logging,webbrowser
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
sys.path[:0]=[str(ROOT),str(ROOT/'miniapp')]
from collector_config import load_collector_settings
from telethon import TelegramClient
from telethon.sessions import StringSession
import login_qr

def page_html(state,nonce):
 messages={'waiting':'В Telegram на телефоне: Настройки → Устройства → Подключить устройство. Отсканируй QR и подтверди вход.','password':'Telegram запросил пароль двухэтапной проверки. Вход приостановлен.','done':'Отдельный вход подтверждён. Можно закрыть страницу.','failed':'Вход не завершён. Вернись в чат.'}
 refresh='<meta http-equiv="refresh" content="2">' if state['status']=='waiting' else ''
 image='<img alt="QR для облачного сборщика" src="/'+nonce+'/qr.svg">' if state['status']=='waiting' and state['svg'] else ''
 return ('<!doctype html><meta charset="utf-8">'+refresh+'<title>Вход облачного сборщика</title><style>body{font:18px system-ui;max-width:560px;margin:40px auto;padding:20px;line-height:1.6}img{width:360px;max-width:100%}</style><h1>Облачный сборщик вакансий</h1><p>'+messages[state['status']]+'</p>'+image+'<p>Это отдельная сессия Telegram для чтения job_in_dubai и jobking_org на Cloudflare. Доступ Telegram технически привязан к твоему аккаунту; код сборщика ограничен этими двумя публичными каналами. Отключить сессию можно в Telegram → Устройства → Dubai Job Cloud Collector. Не пересылай QR.</p>').encode('utf-8')
login_qr.page_html=page_html

async def main():
 settings=load_collector_settings();state={'status':'waiting','svg':''};server=None
 client=TelegramClient(str(Path(__file__).parent/'cloud-only'),settings.api_id,settings.api_hash,device_model='Dubai Job Cloud Collector',app_version='1.0',receive_updates=False,connection_retries=1,request_retries=1,timeout=15,flood_sleep_threshold=0)
 def publish(status,svg):
  nonlocal server
  state.update(status=status,svg=svg)
  if server is None and status=='waiting':
   server,url=login_qr.local_server(state);webbrowser.open(url)
   print('QR browser opened on this computer.',flush=True)
 def password(_):raise RuntimeError('Telegram requests 2FA. Resume locally with a hidden password prompt; never send a password in chat.')
 try:
  await login_qr.authorize(client,settings.phone,publish,password=password)
  env=json.loads((Path(__file__).parent/'.env').read_text('utf-8'))
  env['TELEGRAM_SESSION']=StringSession.save(client.session)
  (Path(__file__).parent/'.env').write_text(json.dumps(env),encoding='utf-8')
  print('Separate cloud session authorised and saved locally; safe to upload after disconnection.',flush=True)
  await asyncio.sleep(3)
 finally:
  await client.disconnect()
  if server:server.shutdown();server.server_close()
logging.basicConfig(level=logging.CRITICAL)
try:asyncio.run(main())
except Exception as error:print('Cloud login stopped: '+type(error).__name__,flush=True);sys.exit(1)
