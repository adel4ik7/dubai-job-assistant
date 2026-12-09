"""Offline exporter regressions; all records and credentials are synthetic."""
import sqlite3
from contextlib import closing
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import export_vacancies


class ExportTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        (self.root / 'data').mkdir()
        self.path = self.root / 'data' / 'bot.sqlite3'
        with closing(sqlite3.connect(self.path)) as db, db:
            db.executescript('''
                CREATE TABLE vacancy_sources(id INTEGER, title TEXT, enabled INTEGER, removed_at TEXT);
                INSERT INTO vacancy_sources VALUES(1, 'Synthetic source', 1, NULL), (2, 'Disabled source', 0, NULL);
                CREATE TABLE vacancies(id INTEGER, source_id INTEGER, duplicate_of INTEGER);
                CREATE TABLE visible_vacancies(
                    id INTEGER, source_id INTEGER, detection_status TEXT, duplicate_of INTEGER,
                    combined_text TEXT, raw_text TEXT, ocr_text TEXT, location TEXT, role TEXT,
                    skills_json TEXT, published_at TEXT, company TEXT, source_url TEXT, application_url TEXT);
                CREATE TABLE users(private_text TEXT);
                CREATE TABLE resumes(private_text TEXT);
                INSERT INTO users VALUES('SYNTHETIC_PRIVATE_USER');
                INSERT INTO resumes VALUES('SYNTHETIC_PRIVATE_CV');
            ''')

    def insert(self, id=1, source=1, status='vacancy', duplicate=None, date='2026-11-17T08:00:00Z'):
        text = 'Hiring Chef in Dubai. Salary AED 5000. Apply via public source.'
        with closing(sqlite3.connect(self.path)) as db, db:
            db.execute('INSERT INTO visible_vacancies VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', (
                id, source, status, duplicate, text, text, '', 'Dubai', 'Chef', '["Cooking"]',
                date, 'Example Hotel', 'https://t.me/example/1', 'https://user:password@example.test/apply'))

    def test_public_only_read_only_export_with_recomputed_salary(self):
        self.insert()
        read_tables = set()
        connect = sqlite3.connect

        def guarded_connect(*args, **kwargs):
            self.assertTrue(kwargs.get('uri'))
            self.assertIn('?mode=ro', args[0])
            db = connect(*args, **kwargs)

            def authorizer(action, table, column, database, trigger):
                if action == sqlite3.SQLITE_READ:
                    read_tables.add(table)
                    if table in {'users', 'resumes'}:
                        return sqlite3.SQLITE_DENY
                return sqlite3.SQLITE_OK

            db.set_authorizer(authorizer)
            return db

        before = self.path.read_bytes()
        with patch.object(export_vacancies.sqlite3, 'connect', side_effect=guarded_connect), \
             patch.object(export_vacancies, 'load_reviews', return_value={}):
            payload = export_vacancies.export(self.root)
        self.assertEqual(self.path.read_bytes(), before)
        self.assertFalse(read_tables & {'users', 'resumes'})
        self.assertEqual(len(payload['jobs']), 1)
        job = payload['jobs'][0]
        self.assertEqual(job['salaryMin'], 5000)
        self.assertEqual(job['currency'], 'AED')
        self.assertEqual(job['applyUrl'], '')
        self.assertEqual(job['publishedAt'], '2026-11-17T08:00:00+00:00')
        self.assertNotIn('SYNTHETIC_PRIVATE', str(payload))

    def test_disabled_nonvacancy_duplicate_and_future_rows_are_excluded(self):
        self.insert(1)
        self.insert(2, source=2)
        self.insert(3, status='not_vacancy')
        self.insert(4, duplicate=1)
        self.insert(5, date='2999-01-01T00:00:00Z')
        with patch.object(export_vacancies, 'load_reviews', return_value={}):
            self.assertEqual([job['id'] for job in export_vacancies.export(self.root)['jobs']], [1])

    def test_missing_database_fails_without_creating_one(self):
        missing = self.root / 'missing'
        with self.assertRaises(sqlite3.OperationalError):
            export_vacancies.export(missing)
        self.assertFalse(missing.exists())


if __name__ == '__main__':
    unittest.main()
