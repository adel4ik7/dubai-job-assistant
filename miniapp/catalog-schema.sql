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
