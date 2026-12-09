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
