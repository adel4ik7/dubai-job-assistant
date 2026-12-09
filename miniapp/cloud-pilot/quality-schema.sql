CREATE TABLE IF NOT EXISTS job_cloud_pilot_quality(
 source TEXT NOT NULL,message_id INTEGER NOT NULL,fingerprint TEXT NOT NULL,
 content_key TEXT NOT NULL,promotion INTEGER NOT NULL CHECK(promotion IN(0,1)),version INTEGER NOT NULL,
 PRIMARY KEY(source,message_id),
 FOREIGN KEY(source,message_id) REFERENCES job_cloud_pilot_posts(source,message_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS job_cloud_pilot_content_key ON job_cloud_pilot_quality(content_key);
