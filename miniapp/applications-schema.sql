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
