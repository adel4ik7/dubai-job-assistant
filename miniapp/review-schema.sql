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
