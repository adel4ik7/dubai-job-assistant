CREATE TABLE IF NOT EXISTS job_meta (key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS job_imports (id TEXT PRIMARY KEY,state TEXT NOT NULL,total INTEGER NOT NULL,chunks INTEGER NOT NULL,exported_at TEXT NOT NULL,created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS job_chunks (generation TEXT NOT NULL,seq INTEGER NOT NULL,hash TEXT NOT NULL,count INTEGER NOT NULL,PRIMARY KEY(generation,seq));
CREATE TABLE IF NOT EXISTS jobs (generation TEXT NOT NULL,id INTEGER NOT NULL,title TEXT NOT NULL,company TEXT NOT NULL,location TEXT NOT NULL,cities TEXT NOT NULL,uae INTEGER NOT NULL,salary_min REAL,salary_max REAL,currency TEXT NOT NULL,published_at TEXT NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(generation,id));
CREATE INDEX IF NOT EXISTS jobs_recent ON jobs(generation,uae,published_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS jobs_salary ON jobs(generation,currency,salary_min);
CREATE VIRTUAL TABLE IF NOT EXISTS jobs_search USING fts5(generation UNINDEXED,id UNINDEXED,title,company,body,tokenize='unicode61');
CREATE TABLE IF NOT EXISTS job_saved (owner TEXT NOT NULL,job_id INTEGER NOT NULL,created_at INTEGER NOT NULL,PRIMARY KEY(owner,job_id));
CREATE INDEX IF NOT EXISTS job_saved_owner ON job_saved(owner,created_at DESC);
CREATE TABLE IF NOT EXISTS job_webhooks (id INTEGER PRIMARY KEY,created_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS job_profiles (owner TEXT PRIMARY KEY,payload TEXT NOT NULL,version INTEGER NOT NULL,updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS job_cvs (owner TEXT NOT NULL,id TEXT NOT NULL,kind TEXT NOT NULL,state TEXT NOT NULL,name TEXT NOT NULL,draft TEXT,text TEXT NOT NULL DEFAULT '',file_id TEXT,mime TEXT,bytes INTEGER NOT NULL DEFAULT 0,version INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(owner,id));
CREATE INDEX IF NOT EXISTS job_cvs_owner ON job_cvs(owner,created_at DESC);
CREATE TABLE IF NOT EXISTS job_cv_active (owner TEXT PRIMARY KEY,cv_id TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS job_personal_limits (owner TEXT NOT NULL,day TEXT NOT NULL,uploads INTEGER NOT NULL,PRIMARY KEY(owner,day));

CREATE TABLE IF NOT EXISTS job_match_preparations (owner TEXT NOT NULL,token TEXT NOT NULL,cv_id TEXT NOT NULL,job_id INTEGER NOT NULL,role TEXT NOT NULL,fingerprint TEXT NOT NULL,expires_at INTEGER NOT NULL,PRIMARY KEY(owner,token));
CREATE TABLE IF NOT EXISTS job_match_results (owner TEXT NOT NULL,cache_key TEXT NOT NULL,cv_id TEXT NOT NULL,state TEXT NOT NULL,result TEXT,error TEXT,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(owner,cache_key));
CREATE INDEX IF NOT EXISTS job_match_cv ON job_match_results(owner,cv_id);
CREATE TABLE IF NOT EXISTS job_match_attempts (id TEXT PRIMARY KEY,owner TEXT NOT NULL,day TEXT NOT NULL,reserved_micros INTEGER NOT NULL,state TEXT NOT NULL,created_at INTEGER NOT NULL,consent_version TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS job_match_daily ON job_match_attempts(day,owner);

-- Additive, owner-private application records. Public vacancy imports never touch these.
CREATE TABLE IF NOT EXISTS job_applications (
  owner TEXT NOT NULL,
  id TEXT NOT NULL,
  job_id INTEGER NOT NULL,
  role TEXT NOT NULL,
  snapshot TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('planned','sent','interview','offer','rejected','closed')),
  notes TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  letter TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(owner,id),
  UNIQUE(owner,job_id,role)
);
CREATE INDEX IF NOT EXISTS job_applications_recent ON job_applications(owner,updated_at DESC);

CREATE TABLE IF NOT EXISTS job_recommendation_preferences (
  owner TEXT PRIMARY KEY,
  city TEXT NOT NULL,
  include_unknown_salary INTEGER NOT NULL,
  version INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS job_recommendation_hidden (
  owner TEXT NOT NULL,
  source_key TEXT NOT NULL,
  job_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(owner,source_key)
);
CREATE INDEX IF NOT EXISTS job_recommendation_hidden_recent ON job_recommendation_hidden(owner,created_at DESC);

CREATE TABLE IF NOT EXISTS job_catalog_identity (
 seq INTEGER PRIMARY KEY AUTOINCREMENT,
 group_key TEXT NOT NULL UNIQUE,
 first_seen_at INTEGER NOT NULL,
 last_seen_at INTEGER NOT NULL,
 first_published_at TEXT
);
CREATE TABLE IF NOT EXISTS job_catalog (
 generation TEXT NOT NULL,
 job_id INTEGER NOT NULL,
 group_key TEXT NOT NULL,
 source_key TEXT NOT NULL,
 published_at TEXT NOT NULL,
 PRIMARY KEY(generation,job_id)
);
CREATE INDEX IF NOT EXISTS job_catalog_group ON job_catalog(generation,group_key,published_at DESC,job_id DESC);
CREATE TABLE IF NOT EXISTS job_catalog_sources (
 group_key TEXT NOT NULL,
 source_key TEXT NOT NULL,
 job_id INTEGER NOT NULL,
 source_url TEXT NOT NULL,
 source_title TEXT NOT NULL,
 published_at TEXT NOT NULL,
 last_seen_at INTEGER NOT NULL,
 PRIMARY KEY(group_key,source_key)
);
CREATE VIEW IF NOT EXISTS job_public_catalog AS
 SELECT j.*,c.group_key,i.seq AS discovery_seq,i.first_seen_at,i.first_published_at,
 (SELECT COUNT(*) FROM job_catalog_sources s WHERE s.group_key=c.group_key) AS publication_count
 FROM jobs j JOIN job_catalog c ON c.generation=j.generation AND c.job_id=j.id
 JOIN job_catalog_identity i ON i.group_key=c.group_key
 WHERE c.job_id=(SELECT c2.job_id FROM job_catalog c2 WHERE c2.generation=c.generation AND c2.group_key=c.group_key ORDER BY c2.published_at DESC,c2.job_id DESC LIMIT 1);

CREATE TABLE IF NOT EXISTS job_operational_settings (key TEXT PRIMARY KEY,value TEXT NOT NULL);
INSERT OR IGNORE INTO job_operational_settings VALUES('usage_started_at',CAST(unixepoch('now')*1000 AS TEXT));
CREATE TABLE IF NOT EXISTS job_usage_users(owner TEXT PRIMARY KEY,first_seen INTEGER NOT NULL,last_seen INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS job_usage_daily(owner TEXT NOT NULL,day TEXT NOT NULL,type TEXT NOT NULL,count INTEGER NOT NULL,last_at INTEGER NOT NULL,PRIMARY KEY(owner,day,type));
CREATE INDEX IF NOT EXISTS job_usage_day ON job_usage_daily(day,type);
CREATE TABLE IF NOT EXISTS job_usage_client_events(owner TEXT NOT NULL,event_id TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(owner,event_id));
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

CREATE INDEX IF NOT EXISTS job_usage_client_at ON job_usage_client_events(at);
CREATE INDEX IF NOT EXISTS job_usage_client_owner_at ON job_usage_client_events(owner,at);

CREATE TABLE IF NOT EXISTS job_web_sources (
 key TEXT PRIMARY KEY, company TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
 next_check INTEGER NOT NULL DEFAULT 0, checked_at INTEGER, last_success INTEGER,
 failures INTEGER NOT NULL DEFAULT 0,last_error TEXT,eligible_count INTEGER NOT NULL DEFAULT 0,
 lease_token TEXT,lease_until INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS job_web_items (
 id INTEGER PRIMARY KEY,source_key TEXT NOT NULL,remote_id TEXT NOT NULL,
 listing TEXT NOT NULL,listing_version TEXT NOT NULL,rendered_version TEXT,
 first_seen INTEGER NOT NULL,verified_at INTEGER,next_detail INTEGER NOT NULL DEFAULT 0,
 missing_scans INTEGER NOT NULL DEFAULT 0,missing_since INTEGER,closed INTEGER NOT NULL DEFAULT 0,
 payload TEXT,search_title TEXT,search_company TEXT,search_body TEXT,
 failures INTEGER NOT NULL DEFAULT 0,last_error TEXT,
 lease_token TEXT,lease_until INTEGER NOT NULL DEFAULT 0,
 UNIQUE(source_key,remote_id)
);
CREATE INDEX IF NOT EXISTS job_web_due ON job_web_items(closed,next_detail,lease_until);
INSERT OR IGNORE INTO job_web_sources(key,company) VALUES('careem','Careem'),('deliveroo','Deliveroo');
CREATE VIEW IF NOT EXISTS job_feed_catalog AS
 SELECT j.*,c.group_key,i.seq AS discovery_seq,i.first_seen_at,
 CASE WHEN json_extract(j.payload,'$.web.closed')=1 THEN NULL ELSE i.first_published_at END AS first_published_at,
 (SELECT COUNT(*) FROM job_catalog_sources s WHERE s.group_key=c.group_key) AS publication_count
 FROM jobs j JOIN job_catalog c ON c.generation=j.generation AND c.job_id=j.id
 JOIN job_catalog_identity i ON i.group_key=c.group_key
 WHERE c.job_id=(SELECT c2.job_id FROM job_catalog c2 WHERE c2.generation=c.generation AND c2.group_key=c.group_key ORDER BY c2.published_at DESC,c2.job_id DESC LIMIT 1);

CREATE TABLE IF NOT EXISTS job_web_scans (
 source_key TEXT PRIMARY KEY,
 started_at INTEGER NOT NULL,
 total INTEGER NOT NULL,
 next_offset INTEGER NOT NULL,
 items TEXT NOT NULL
);
INSERT OR IGNORE INTO job_web_sources(key,company,enabled) VALUES
 ('tamara','Tamara',0),('binance','Binance',0),('okx','OKX',0),
 ('accorhotel','Accor Hotels',0),('accorcorpo','Accor',0),('aecom','AECOM',0),('egis','Egis Group',0),('radisson','Radisson Hotel Group',0),('marriott','Marriott International',0);

CREATE TABLE IF NOT EXISTS job_source_checks (
 source_url TEXT PRIMARY KEY,
 status TEXT NOT NULL CHECK(status IN ('available','unavailable','changed')),
 checked_at INTEGER NOT NULL
);
DROP VIEW IF EXISTS job_feed_catalog;
CREATE VIEW job_feed_catalog AS
 SELECT j.*,c.group_key,i.seq AS discovery_seq,i.first_seen_at,
 CASE WHEN json_extract(j.payload,'$.web.closed')=1 OR q.status='unavailable' THEN NULL ELSE i.first_published_at END AS first_published_at,
 i.first_published_at AS original_first_published_at,
 q.status AS source_status,q.checked_at AS source_checked_at,
 (SELECT COUNT(*) FROM job_catalog_sources s WHERE s.group_key=c.group_key) AS publication_count
 FROM jobs j JOIN job_catalog c ON c.generation=j.generation AND c.job_id=j.id
 JOIN job_catalog_identity i ON i.group_key=c.group_key
 LEFT JOIN job_source_checks q ON q.source_url=json_extract(j.payload,'$.sourceUrl')
 WHERE c.job_id=(SELECT c2.job_id FROM job_catalog c2 WHERE c2.generation=c.generation AND c2.group_key=c.group_key ORDER BY c2.published_at DESC,c2.job_id DESC LIMIT 1);

-- Additive, idempotent migration; never modifies profiles, CVs or source listings.
CREATE TABLE IF NOT EXISTS job_languages (
 owner TEXT PRIMARY KEY,
 language TEXT NOT NULL CHECK(language IN ('ru','en')),
 updated_at INTEGER NOT NULL
);


CREATE TABLE IF NOT EXISTS job_review_decisions (
 source TEXT NOT NULL,message_id INTEGER NOT NULL,fingerprint TEXT NOT NULL,
 action TEXT NOT NULL CHECK(action IN ('approve','skip')),revision INTEGER NOT NULL,
 request_id TEXT NOT NULL UNIQUE,payload_hash TEXT NOT NULL,fields TEXT,
 job_id INTEGER,decided_at INTEGER NOT NULL,
 PRIMARY KEY(source,message_id)
);
CREATE TABLE IF NOT EXISTS job_review_publications (
 source_url TEXT PRIMARY KEY,job_id INTEGER NOT NULL UNIQUE,source TEXT NOT NULL,
 message_id INTEGER NOT NULL,fingerprint TEXT NOT NULL,result_key TEXT,
 payload TEXT NOT NULL,group_key TEXT NOT NULL,search_title TEXT NOT NULL,
 search_company TEXT NOT NULL,search_body TEXT NOT NULL,approved_at INTEGER NOT NULL
);
-- Reviewed IDs may not be reassigned to a different source by a later snapshot.
CREATE TRIGGER IF NOT EXISTS job_review_protect_insert BEFORE INSERT ON jobs
WHEN EXISTS(SELECT 1 FROM job_review_publications p WHERE p.job_id=NEW.id AND p.source_url!=COALESCE(json_extract(NEW.payload,'$.sourceUrl'),''))
BEGIN SELECT RAISE(ABORT,'review_id_collision'); END;
CREATE TRIGGER IF NOT EXISTS job_review_protect_update BEFORE UPDATE OF id,payload ON jobs
WHEN EXISTS(SELECT 1 FROM job_review_publications p WHERE p.job_id=NEW.id AND p.source_url!=COALESCE(json_extract(NEW.payload,'$.sourceUrl'),''))
BEGIN SELECT RAISE(ABORT,'review_id_collision'); END;

CREATE TABLE IF NOT EXISTS job_cloud_pilot_media(hash TEXT PRIMARY KEY,data TEXT NOT NULL,bytes INTEGER NOT NULL CHECK(bytes BETWEEN 1 AND 900000),created_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS job_cloud_pilot_quality(
 source TEXT NOT NULL,message_id INTEGER NOT NULL,fingerprint TEXT NOT NULL,
 content_key TEXT NOT NULL,promotion INTEGER NOT NULL CHECK(promotion IN(0,1)),version INTEGER NOT NULL,
 PRIMARY KEY(source,message_id),
 FOREIGN KEY(source,message_id) REFERENCES job_cloud_pilot_posts(source,message_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS job_cloud_pilot_content_key ON job_cloud_pilot_quality(content_key);

CREATE TABLE IF NOT EXISTS job_auto_publications(source TEXT NOT NULL,message_id INTEGER NOT NULL,request_id TEXT NOT NULL UNIQUE,fingerprint TEXT NOT NULL,published_at INTEGER NOT NULL,policy TEXT NOT NULL,PRIMARY KEY(source,message_id));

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
