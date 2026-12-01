-- Retain the review and decision. Contact details are rebuilt only while they
-- still match the reviewed audience.
CREATE TABLE cf_routed_appeals (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 call_before TEXT NOT NULL,
 content_hash TEXT NOT NULL,
 prepared_at TEXT NOT NULL,
 prepared_by_name TEXT NOT NULL,
 approved_at TEXT,
 approved_by_name TEXT,
 postal_pass_id TEXT
);
ALTER TABLE cf_ncoa_runs ADD COLUMN consumed_routed_appeal_id TEXT REFERENCES cf_routed_appeals(id);
