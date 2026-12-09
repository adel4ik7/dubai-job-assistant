CREATE TABLE IF NOT EXISTS job_cloud_pilot_posts (
 source TEXT NOT NULL, message_id INTEGER NOT NULL, fingerprint TEXT NOT NULL,
 published_at TEXT NOT NULL, caption TEXT NOT NULL, images TEXT NOT NULL,
 collected_at INTEGER NOT NULL, state TEXT NOT NULL DEFAULT 'pending', result_key TEXT,
 PRIMARY KEY(source,message_id)
);
CREATE INDEX IF NOT EXISTS job_cloud_pilot_pending ON job_cloud_pilot_posts(state,published_at);
CREATE TABLE IF NOT EXISTS job_cloud_pilot_ai (
 cache_key TEXT PRIMARY KEY, day TEXT NOT NULL, state TEXT NOT NULL,
 started_at INTEGER NOT NULL, finished_at INTEGER, image_hash TEXT NOT NULL,
 result TEXT, checks TEXT, usage TEXT, error TEXT
);
CREATE INDEX IF NOT EXISTS job_cloud_pilot_ai_day ON job_cloud_pilot_ai(day);
CREATE TABLE IF NOT EXISTS job_cloud_pilot_runs (
 day TEXT PRIMARY KEY, started_at INTEGER NOT NULL, finished_at INTEGER,
 state TEXT NOT NULL, result TEXT
);
CREATE TABLE IF NOT EXISTS job_cloud_pilot_sources (
 source TEXT PRIMARY KEY,last_message INTEGER NOT NULL DEFAULT 0,
 checked_at INTEGER NOT NULL,state TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS job_cloud_pilot_events(key TEXT PRIMARY KEY,value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS job_cloud_pilot_media(hash TEXT PRIMARY KEY,data TEXT NOT NULL,bytes INTEGER NOT NULL CHECK(bytes BETWEEN 1 AND 900000),created_at INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS job_cloud_pilot_quality(
 source TEXT NOT NULL,message_id INTEGER NOT NULL,fingerprint TEXT NOT NULL,
 content_key TEXT NOT NULL,promotion INTEGER NOT NULL CHECK(promotion IN(0,1)),version INTEGER NOT NULL,
 PRIMARY KEY(source,message_id),
 FOREIGN KEY(source,message_id) REFERENCES job_cloud_pilot_posts(source,message_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS job_cloud_pilot_content_key ON job_cloud_pilot_quality(content_key);

CREATE TABLE IF NOT EXISTS job_auto_publications(source TEXT NOT NULL,message_id INTEGER NOT NULL,request_id TEXT NOT NULL UNIQUE,fingerprint TEXT NOT NULL,published_at INTEGER NOT NULL,policy TEXT NOT NULL,PRIMARY KEY(source,message_id));
