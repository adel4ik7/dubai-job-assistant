CREATE TABLE IF NOT EXISTS job_operational_settings (key TEXT PRIMARY KEY,value TEXT NOT NULL);
INSERT OR IGNORE INTO job_operational_settings VALUES('usage_started_at',CAST(unixepoch('now')*1000 AS TEXT));
CREATE TABLE IF NOT EXISTS job_usage_users(owner TEXT PRIMARY KEY,first_seen INTEGER NOT NULL,last_seen INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS job_usage_daily(owner TEXT NOT NULL,day TEXT NOT NULL,type TEXT NOT NULL,count INTEGER NOT NULL,last_at INTEGER NOT NULL,PRIMARY KEY(owner,day,type));
CREATE INDEX IF NOT EXISTS job_usage_day ON job_usage_daily(day,type);
CREATE TABLE IF NOT EXISTS job_usage_client_events(owner TEXT NOT NULL,event_id TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(owner,event_id));
CREATE INDEX IF NOT EXISTS job_usage_client_at ON job_usage_client_events(at);
CREATE INDEX IF NOT EXISTS job_usage_client_owner_at ON job_usage_client_events(owner,at);
CREATE TABLE IF NOT EXISTS job_notifications (
 owner TEXT PRIMARY KEY,chat_id TEXT NOT NULL,enabled INTEGER NOT NULL,minute_of_day INTEGER NOT NULL,utc_offset INTEGER NOT NULL,
 cursor_seq INTEGER NOT NULL,next_due INTEGER NOT NULL,version INTEGER NOT NULL,updated_at INTEGER NOT NULL,status TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS job_notifications_due ON job_notifications(enabled,next_due);
CREATE TABLE IF NOT EXISTS job_notification_deliveries (
 owner TEXT NOT NULL,day TEXT NOT NULL,state TEXT NOT NULL,attempts INTEGER NOT NULL,at INTEGER NOT NULL,upper_seq INTEGER NOT NULL,count INTEGER NOT NULL DEFAULT 0,error TEXT,
 PRIMARY KEY(owner,day)
);
CREATE TABLE IF NOT EXISTS job_notification_tests(owner TEXT NOT NULL,day TEXT NOT NULL,count INTEGER NOT NULL,last_at INTEGER NOT NULL,PRIMARY KEY(owner,day));
CREATE TABLE IF NOT EXISTS job_notification_global(day TEXT PRIMARY KEY,attempts INTEGER NOT NULL);
