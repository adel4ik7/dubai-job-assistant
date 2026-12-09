"""Local, user-operated QR login for the existing collector session. Never sends SMS."""
import asyncio
import argparse
from datetime import datetime, timezone
import getpass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import logging
from pathlib import Path
import secrets
import sys
import subprocess
import threading
import time
import webbrowser

ROOT=Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:sys.path.insert(0,str(ROOT))

def make_qr_svg(value):
    from reportlab.graphics.barcode.qr import QrCodeWidget
    from reportlab.graphics.shapes import Drawing
    from reportlab.graphics import renderSVG
    qr=QrCodeWidget(value,barLevel='M')
    x,y,x2,y2=qr.getBounds();size=360
    drawing=Drawing(size,size,transform=[size/(x2-x),0,0,size/(y2-y),-x*size/(x2-x),-y*size/(y2-y)])
    drawing.add(qr)
    return renderSVG.drawToString(drawing)

def page_html(state,nonce):
    status=state['status']
    messages={'waiting':'В Telegram на телефоне: Настройки → Устройства → Подключить устройство. Отсканируй QR и подтверди вход.','password':'QR подтверждён. Введи пароль двухэтапной проверки в терминале на компьютере.','done':'Вход выполнен. Вернись в терминал — теперь можно обновить вакансии.','failed':'Вход не завершён. Посмотри подсказку в терминале.'}
    refresh='<meta http-equiv="refresh" content="2">' if status in {'waiting','password'} else ''
    image='<img width="360" height="360" alt="QR для входа в собственный Telegram" src="/'+nonce+'/qr.svg">' if status=='waiting' and state['svg'] else ''
    return ('<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+refresh+'<title>Job Assistant — вход</title><style>body{font:17px system-ui;background:#f5f6f2;color:#183832;max-width:520px;margin:40px auto;padding:24px;line-height:1.7}h1{font-size:30px}img{display:block;width:100%;max-width:360px;height:auto;background:white;padding:15px;border-radius:20px}small{display:block;color:#66786a;margin-top:24px}</style><h1>Вход в Job Assistant</h1><p>'+messages[status]+'</p>'+image+'<small>Эта страница работает только на этом компьютере. QR автоматически обновляется. Не пересылай его и не загружай на другие сайты. Аккаунт подключается к твоему локальному сборщику вакансий, а не к Cloudflare.</small></html>').encode('utf-8')

def local_server(state):
    nonce=secrets.token_urlsafe(24)
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args):pass
        def do_GET(self):
            if self.headers.get('Host')!='127.0.0.1:'+str(self.server.server_port):self.send_error(403);return
            if self.path=='/'+nonce:
                data=page_html(state,nonce);kind='text/html; charset=utf-8'
            elif self.path=='/'+nonce+'/qr.svg' and state['status']=='waiting' and state['svg']:
                data=state['svg'].encode('utf-8');kind='image/svg+xml'
            else:self.send_error(404);return
            self.send_response(200);self.send_header('Content-Type',kind);self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','no-store');self.send_header('X-Content-Type-Options','nosniff');self.send_header('X-Frame-Options','DENY');self.send_header('Cross-Origin-Resource-Policy','same-origin');self.send_header('Content-Security-Policy',"default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");self.end_headers();self.wfile.write(data)
    server=ThreadingHTTPServer(('127.0.0.1',0),Handler)
    thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
    return server,'http://127.0.0.1:'+str(server.server_port)+'/'+nonce

async def authorize(client,phone,publish,password=getpass.getpass):
    from telethon import errors
    async def two_factor():
        publish('password','')
        for attempt in range(3):
            value=await asyncio.to_thread(password,'Telegram 2FA password (hidden): ')
            try:
                await client.sign_in(password=value)
                return
            except errors.PasswordHashInvalidError:
                if attempt==2:
                    raise RuntimeError('Telegram rejected the 2FA password three times. Login stopped; no update was started.') from None
                print('Telegram rejected this password. Check the keyboard language and Caps Lock, then try again. Do not paste the password into chat.')
            finally:
                value=None
    await client.connect()
    if not await client.is_user_authorized():
        try:
            qr=await client.qr_login()
            for attempt in range(10):
                publish('waiting',make_qr_svg(qr.url))
                try:
                    seconds=max(1,(qr.expires-datetime.now(timezone.utc)).total_seconds())
                    await qr.wait(timeout=seconds)
                    break
                except asyncio.TimeoutError:
                    if attempt==9:raise RuntimeError('QR expired. Run this login command again when your phone is ready.') from None
                    await qr.recreate()
        except errors.SessionPasswordNeededError:
            # A previously confirmed QR can require 2FA before qr_login returns.
            await two_factor()
    user=await client.get_me()
    if not user or user.bot:raise RuntimeError('The collector needs a personal Telegram account, not a bot.')
    expected=''.join(c for c in (phone or '') if c.isdigit());actual=''.join(c for c in (user.phone or '') if c.isdigit())
    if expected and actual!=expected:raise RuntimeError('A different Telegram account was connected. Collection was not started. Check the account in Telegram Devices before continuing.')
    publish('done','')
    return True

async def run():
    from collector_config import load_collector_settings
    from services.collector_runtime import InstanceLock,AlreadyRunning
    from telethon import TelegramClient
    settings=load_collector_settings();state={'status':'waiting','svg':''};server=None;client=None
    try:
        with InstanceLock(ROOT/'runtime'/'collector.lock'):
            settings.session_path.parent.mkdir(exist_ok=True,parents=True)
            client=TelegramClient(str(settings.session_path),settings.api_id,settings.api_hash,receive_updates=True,connection_retries=2,request_retries=2,timeout=15,flood_sleep_threshold=0)
            def publish(status,svg):
                nonlocal server
                state.update(status=status,svg=svg)
                if server is None and status=='waiting':
                    server,url=local_server(state)
                    print('Scan the QR using Telegram on your phone: Settings > Devices > Link Desktop Device.')
                    print('If the browser did not open, open this local address on this computer: '+url)
                    webbrowser.open(url)
            try:
                await authorize(client,settings.phone,publish)
                print('Telegram session saved locally. No cloud upload or collection was started.')
                print('Now run the vacancy update command again; it will reuse this session.')
                if server:await asyncio.sleep(3)
            finally:
                if client:await client.disconnect()
    except AlreadyRunning:raise RuntimeError('Another collector is waiting or running. Press Ctrl+C in its terminal, then run QR login again.') from None
    finally:
        state.update(status='failed' if state['status']!='done' else 'done',svg='')
        if server:server.shutdown();server.server_close()

def main():
    parser=argparse.ArgumentParser();parser.add_argument('--update',action='store_true',help='After successful local login, collect and sync vacancies');args=parser.parse_args()
    logging.basicConfig(level=logging.CRITICAL)
    try:asyncio.run(run())
    except KeyboardInterrupt:print('Login cancelled. Existing local data preserved.');return 130
    except RuntimeError as error:print(str(error));return 1
    except Exception as error:print('Login failed ('+type(error).__name__+'). Check the connection or Telegram request limits; no credentials are printed.');return 1
    if args.update:
        return subprocess.run([sys.executable,str(Path(__file__).resolve().parent/'sync.py'),'--root',str(ROOT),'--collect'],cwd=ROOT).returncode
    return 0
if __name__=='__main__':sys.exit(main())
