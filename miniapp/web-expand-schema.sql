CREATE TABLE IF NOT EXISTS job_web_scans (
 source_key TEXT PRIMARY KEY,
 started_at INTEGER NOT NULL,
 total INTEGER NOT NULL,
 next_offset INTEGER NOT NULL,
 items TEXT NOT NULL
);
INSERT OR IGNORE INTO job_web_sources(key,company,enabled) VALUES
 ('tamara','Tamara',0),('binance','Binance',0),('okx','OKX',0),
 ('accorhotel','Accor Hotels',0),('accorcorpo','Accor',0),('aecom','AECOM',0),('egis','Egis Group',0),('radisson','Radisson Hotel Group',0),('marriott','Marriott International',0);
