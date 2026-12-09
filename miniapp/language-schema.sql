-- Additive, idempotent migration; never modifies profiles, CVs or source listings.
CREATE TABLE IF NOT EXISTS job_languages (
 owner TEXT PRIMARY KEY,
 language TEXT NOT NULL CHECK(language IN ('ru','en')),
 updated_at INTEGER NOT NULL
);
