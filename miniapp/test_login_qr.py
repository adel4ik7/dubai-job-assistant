import asyncio
from datetime import datetime,timezone,timedelta
from types import SimpleNamespace
import unittest
from unittest.mock import AsyncMock,patch
from login_qr import authorize,make_qr_svg,page_html,main
from telethon import errors

class QRTests(unittest.IsolatedAsyncioTestCase):
    def client(self,authorized=False):
        qr=SimpleNamespace(url='tg://login?token=SYNTHETIC_TEST_ONLY',expires=datetime.now(timezone.utc)+timedelta(seconds=30),wait=AsyncMock(),recreate=AsyncMock())
        return SimpleNamespace(connect=AsyncMock(),is_user_authorized=AsyncMock(return_value=authorized),qr_login=AsyncMock(return_value=qr),get_me=AsyncMock(return_value=SimpleNamespace(bot=False,phone='1234567890')),sign_in=AsyncMock(),send_code_request=AsyncMock())
    async def test_existing_session_does_not_request_qr_or_sms(self):
        c=self.client(True);events=[];self.assertTrue(await authorize(c,'+1234567890',lambda s,v:events.append(s)));c.qr_login.assert_not_called();c.send_code_request.assert_not_called();self.assertEqual(events,['done'])
    async def test_qr_no_sms_and_expiry_refresh(self):
        c=self.client();c.qr_login.return_value.wait.side_effect=[asyncio.TimeoutError(),None];events=[];await authorize(c,'1234567890',lambda s,v:events.append(s));self.assertEqual(events,['waiting','waiting','done']);c.qr_login.return_value.recreate.assert_awaited_once();c.send_code_request.assert_not_called()
    async def test_two_factor_is_local_and_qr_hidden_before_password(self):
        c=self.client();c.qr_login.return_value.wait.side_effect=errors.SessionPasswordNeededError(request=None);events=[];await authorize(c,'1234567890',lambda s,v:events.append((s,v)),password=lambda _: 'synthetic-password');self.assertEqual(events[1],('password',''));c.sign_in.assert_awaited_once_with(password='synthetic-password');self.assertEqual(events[-1],('done',''))
    async def test_wrong_account_or_bot_never_reports_done(self):
        for user in [SimpleNamespace(bot=True,phone='1234567890'),SimpleNamespace(bot=False,phone='9999999999')]:
            c=self.client(True);c.get_me.return_value=user;events=[]
            with self.assertRaises(RuntimeError):await authorize(c,'1234567890',lambda s,v:events.append(s))
            self.assertNotIn('done',events)
    def test_qr_not_plaintext_and_not_persisted_to_html(self):
        svg=make_qr_svg('tg://login?token=SYNTHETIC_TEST_ONLY');self.assertIn('<svg',svg);self.assertNotIn('SYNTHETIC_TEST_ONLY',svg)
        html=page_html({'status':'waiting','svg':svg},'random-local-path').decode();self.assertNotIn('tg://login',html);self.assertNotIn('SYNTHETIC_TEST_ONLY',html);self.assertIn('/random-local-path/qr.svg',html);self.assertNotIn('<img',page_html({'status':'done','svg':svg},'nonce').decode())
class RecoveryTests(unittest.IsolatedAsyncioTestCase):
 client=QRTests.client
 async def test_pending_two_factor_before_qr_creation(self):
  c=self.client();c.qr_login.side_effect=errors.SessionPasswordNeededError(request=None);events=[]
  await authorize(c,'1234567890',lambda s,v:events.append(s),password=lambda _: 'synthetic')
  c.sign_in.assert_awaited_once_with(password='synthetic');self.assertEqual(events,['password','done'])
 async def test_wrong_password_then_success(self):
  c=self.client();c.qr_login.side_effect=errors.SessionPasswordNeededError(request=None);c.sign_in.side_effect=[errors.PasswordHashInvalidError(request=None),None]
  await authorize(c,'1234567890',lambda s,v:None,password=lambda _: 'synthetic');self.assertEqual(c.sign_in.await_count,2)
 async def test_three_wrong_passwords_stop_without_done(self):
  c=self.client();c.qr_login.side_effect=errors.SessionPasswordNeededError(request=None);c.sign_in.side_effect=errors.PasswordHashInvalidError(request=None);events=[]
  with self.assertRaises(RuntimeError):await authorize(c,'1234567890',lambda s,v:events.append(s),password=lambda _: 'synthetic')
  self.assertEqual(c.sign_in.await_count,3);self.assertNotIn('done',events)

class CLITests(unittest.TestCase):
    def test_update_runs_only_after_successful_login(self):
        with patch('sys.argv',['login_qr.py','--update']),patch('login_qr.run',AsyncMock()),patch('login_qr.subprocess.run',return_value=SimpleNamespace(returncode=0)) as collect:
            self.assertEqual(main(),0);self.assertEqual(collect.call_args.args[0][-1],'--collect')
    def test_cancel_never_starts_collection(self):
        with patch('sys.argv',['login_qr.py','--update']),patch('login_qr.run',AsyncMock(side_effect=KeyboardInterrupt())),patch('login_qr.subprocess.run') as collect:
            self.assertEqual(main(),130);collect.assert_not_called()
if __name__=='__main__':unittest.main()
