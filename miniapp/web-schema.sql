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
