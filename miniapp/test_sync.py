import io
import json
import unittest
from contextlib import redirect_stdout
from unittest.mock import patch

import sync


class SyncTimeoutTests(unittest.TestCase):
    def run_sync(self, opener):
        data = {'exportedAt': '2026-11-02T09:00:00Z', 'jobs': [
            {'id': 1, 'publishedAt': '2026-11-02T08:00:00Z'}]}
        with patch('sys.argv', ['sync.py']), patch.object(sync, 'export', return_value=data), \
             patch.object(sync.Path, 'read_text', return_value='IMPORT_KEY=synthetic-test-key'), \
             patch.object(sync.Path, 'write_text'), patch.object(sync.urllib.request, 'urlopen', side_effect=opener), \
             redirect_stdout(io.StringIO()):
            sync.main()

    def test_timeout_retries_same_chunk_before_commit(self):
        calls = []

        def opener(request, timeout):
            calls.append((request.full_url.rsplit('/', 1)[-1], request.data))
            if len(calls) == 2:
                raise TimeoutError()
            return io.BytesIO(json.dumps({'total': 1}).encode())

        self.run_sync(opener)
        self.assertEqual([action for action, _ in calls], ['begin', 'chunk', 'chunk', 'commit'])
        self.assertEqual(calls[1], calls[2])

    def test_repeated_timeout_never_commits(self):
        actions = []

        def opener(request, timeout):
            action = request.full_url.rsplit('/', 1)[-1]
            actions.append(action)
            if action == 'chunk':
                raise TimeoutError()
            return io.BytesIO(b'{}')

        with self.assertRaisesRegex(RuntimeError, 'No partial snapshot'):
            self.run_sync(opener)
        self.assertEqual(actions, ['begin', 'chunk', 'chunk', 'chunk'])


if __name__ == '__main__':
    unittest.main()
