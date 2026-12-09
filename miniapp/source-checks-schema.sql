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
