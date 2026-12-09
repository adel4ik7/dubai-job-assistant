CREATE TABLE IF NOT EXISTS job_reports (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 group_key TEXT NOT NULL,
 owner TEXT NOT NULL,
 reason TEXT NOT NULL CHECK(reason IN ('closed','contact','suspicious')),
 job_id INTEGER NOT NULL,
 title TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 UNIQUE(group_key,owner,reason)
);
CREATE INDEX IF NOT EXISTS job_reports_group ON job_reports(group_key,id);
CREATE INDEX IF NOT EXISTS job_reports_owner_day ON job_reports(owner,created_at);
CREATE TABLE IF NOT EXISTS job_report_decisions (
 group_key TEXT PRIMARY KEY,
 handled_through INTEGER NOT NULL,
 archived INTEGER NOT NULL CHECK(archived IN (0,1)),
 updated_at INTEGER NOT NULL,
 revision INTEGER NOT NULL
);
