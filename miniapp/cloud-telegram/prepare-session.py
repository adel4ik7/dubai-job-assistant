"""Create a NEW, initially unauthorised Telegram key. Never copy the collector key."""
import asyncio,sys,json,logging
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
sys.path.insert(0,str(ROOT))
from collector_config import load_collector_settings
from telethon import TelegramClient
from telethon.sessions import StringSession
async def main():
 settings=load_collector_settings()
 session=Path(__file__).parent/'cloud-only'
 client=TelegramClient(str(session),settings.api_id,settings.api_hash,device_model='Dubai Job Cloud Collector',app_version='1.0',receive_updates=False,connection_retries=1,request_retries=1,timeout=15)
 try:
  await client.connect()
  authorised=await client.is_user_authorized()
  pilot=(ROOT/'miniapp/cloud-pilot/.env').read_text('utf-8').split('PILOT_KEY=',1)[1].splitlines()[0].strip().strip('\"\'')
  (Path(__file__).parent/'.env').write_text(json.dumps(dict(PROBE_KEY=pilot,TELEGRAM_API_ID=str(settings.api_id),TELEGRAM_API_HASH=settings.api_hash,TELEGRAM_SESSION=StringSession.save(client.session))),encoding='utf-8')
  print(json.dumps(dict(separateSession=True,authorised=authorised,existingCollectorUnchanged=True)))
 finally:await client.disconnect()
logging.basicConfig(level=logging.CRITICAL)
asyncio.run(main())
