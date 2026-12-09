CREATE TABLE IF NOT EXISTS job_match_preparations (owner TEXT NOT NULL,token TEXT NOT NULL,cv_id TEXT NOT NULL,job_id INTEGER NOT NULL,role TEXT NOT NULL,fingerprint TEXT NOT NULL,expires_at INTEGER NOT NULL,PRIMARY KEY(owner,token));
CREATE TABLE IF NOT EXISTS job_match_results (owner TEXT NOT NULL,cache_key TEXT NOT NULL,cv_id TEXT NOT NULL,state TEXT NOT NULL,result TEXT,error TEXT,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(owner,cache_key));
CREATE INDEX IF NOT EXISTS job_match_cv ON job_match_results(owner,cv_id);
CREATE TABLE IF NOT EXISTS job_match_attempts (id TEXT PRIMARY KEY,owner TEXT NOT NULL,day TEXT NOT NULL,reserved_micros INTEGER NOT NULL,state TEXT NOT NULL,created_at INTEGER NOT NULL,consent_version TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS job_match_daily ON job_match_attempts(day,owner);
