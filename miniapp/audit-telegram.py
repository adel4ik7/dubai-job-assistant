"""Read-only source-post checks for the cloud snapshot; no authentication prompts."""
import asyncio
import hashlib
import json
import logging
import re
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from config import BASE_DIR
from collector_config import load_collector_settings
from services.collector_runtime import InstanceLock
from telethon import TelegramClient, types, errors


async def main():
    snapshot = json.loads((ROOT / 'runtime/job-audit/snapshot.json').read_text(encoding='utf-8'))
    jobs = [job for job in snapshot['jobs'] if not job.get('web')]
    with sqlite3.connect((ROOT / 'data/bot.sqlite3').as_uri() + '?mode=ro', uri=True) as db:
        allowed = {row[0].casefold() for row in db.execute('SELECT telegram_username FROM vacancy_sources WHERE enabled=1 AND removed_at IS NULL')}
    grouped = {}
    report_path = ROOT / 'miniapp/telegram-audit.json'
    results = []
    try:
        previous = json.loads(report_path.read_text(encoding='utf-8'))
        if previous.get('generation') == snapshot['generation']:
            results = [r for r in previous['results'] if r['status'] in {'available', 'deleted_or_unavailable', 'explicitly_closed'}]
    except FileNotFoundError:
        pass
    complete_ids = {r['id'] for r in results}
    for job in jobs:
        if job['id'] in complete_ids:
            continue
        match = re.fullmatch(r'https://t\.me/([A-Za-z0-9_]+)/(\d+)', job['sourceUrl'])
        if not match or match[1].casefold() not in allowed:
            results.append({'id': job['id'], 'status': 'source_not_configured'})
        else:
            grouped.setdefault(match[1], []).append((int(match[2]), job))
    settings = load_collector_settings()
    client = TelegramClient(str(settings.session_path), settings.api_id, settings.api_hash, receive_updates=False, flood_sleep_threshold=0, timeout=15, connection_retries=2)
    with InstanceLock(ROOT / 'runtime/collector.lock'):
        await client.connect()
        try:
            if not await client.is_user_authorized():
                raise RuntimeError('Existing Telegram session requires local login; audit did not prompt.')
            for username, rows in grouped.items():
                try:
                    entity = await client.get_entity(username)
                    names = [getattr(entity, 'username', None)] + [u.username for u in (getattr(entity, 'usernames', None) or []) if u.active]
                    if not isinstance(entity, types.Channel) or not (entity.broadcast or entity.megagroup) or username.casefold() not in [n.casefold() for n in names if n]:
                        raise RuntimeError('not_public')
                    for start in range(0, len(rows), 100):
                        batch = rows[start:start+100]
                        for attempt in range(4):
                            try:
                                messages = await client.get_messages(entity, ids=[mid for mid, _ in batch])
                                break
                            except errors.FloodWaitError as error:
                                if error.seconds > 60 or attempt == 3:
                                    raise
                                print('Telegram requested pause, seconds:', error.seconds, flush=True)
                                await asyncio.sleep(error.seconds + 1)
                        for (_, job), message in zip(batch, messages):
                            if message is None or isinstance(message, types.MessageEmpty):
                                results.append({'id': job['id'], 'status': 'deleted_or_unavailable'})
                                continue
                            caption = (getattr(message, 'message', None) or '').strip()
                            old = (job.get('originalText') or '').strip()
                            # Compare only the exported caption; OCR/media are not downloaded.
                            changed = caption[:8000] != old
                            closed = bool(re.search(r'(?im)^\s*(?:вакансия\s+закрыта|набор\s+закрыт|position\s+(?:is\s+)?closed|vacancy\s+(?:is\s+)?closed)\s*[.!]?\s*$', caption))
                            results.append({'id': job['id'], 'status': 'explicitly_closed' if closed else 'available', 'captionChanged': changed, 'publishedAt': message.date.isoformat(), 'hasMedia': bool(message.media)})
                        report_path.write_text(json.dumps({'generation': snapshot['generation'], 'results': results}), encoding='utf-8')
                        await asyncio.sleep(1)
                    print('Public source checked:', username, 'posts:', len(rows), flush=True)
                except errors.FloodWaitError as error:
                    results.extend({'id': job['id'], 'status': 'unconfirmed_flood_wait', 'retryAfterSeconds': error.seconds} for _, job in rows if not any(r['id'] == job['id'] for r in results))
                    break
                except Exception as error:
                    results.extend({'id': job['id'], 'status': 'unconfirmed_source', 'errorType': type(error).__name__} for _, job in rows if not any(r['id'] == job['id'] for r in results))
        finally:
            await client.disconnect()
    checked = {r['id'] for r in results}
    results.extend({'id': job['id'], 'status': 'not_checked'} for job in jobs if job['id'] not in checked)
    counts = {}
    for row in results:
        counts[row['status']] = counts.get(row['status'], 0) + 1
    report = {'checkedAt': datetime.now(timezone.utc).isoformat(), 'generation': snapshot['generation'], 'total': len(jobs), 'statuses': counts, 'changedCaptions': sum(r.get('captionChanged', False) for r in results), 'results': results, 'mediaRedownloaded': False, 'hiringStatusConfirmed': False}
    (ROOT / 'miniapp/telegram-audit.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'total': len(jobs), 'statuses': counts, 'changedCaptions': report['changedCaptions']}))


if __name__ == '__main__':
    logging.disable(logging.CRITICAL)
    try:
        asyncio.run(main())
    except Exception as error:
        print('Telegram audit stopped; error_type=' + type(error).__name__)
        sys.exit(1)
