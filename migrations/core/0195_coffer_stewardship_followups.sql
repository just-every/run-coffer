-- Keep existing draft IDs, snapshots and reviewed versions while adding offline follow-ups.
DROP TRIGGER cf_stewardship_erasure;
ALTER TABLE cf_stewardship_versions RENAME TO cf_stewardship_versions_previous;
ALTER TABLE cf_stewardship_drafts RENAME TO cf_stewardship_drafts_previous;
DROP INDEX cf_stewardship_donor;

CREATE TABLE cf_stewardship_drafts (
 id TEXT PRIMARY KEY,
 donor_id TEXT NOT NULL REFERENCES cf_donors(id) ON DELETE CASCADE,
 version INTEGER NOT NULL CHECK(version>0),
 kind TEXT NOT NULL CHECK(kind IN ('thank_you','impact','call_script','handwritten_card')),
 status TEXT NOT NULL CHECK(status IN ('draft','discarded','sending','submitted','uncertain','rejected','scheduled')),
 subject TEXT NOT NULL,
 body TEXT NOT NULL,
 sources TEXT NOT NULL CHECK(json_valid(sources)),
 source_snapshot TEXT NOT NULL CHECK(json_valid(source_snapshot)),
 citations TEXT NOT NULL CHECK(json_valid(citations)),
 reviewed_version INTEGER,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 created_by TEXT NOT NULL,
 attempt_id TEXT,
 recipient_email TEXT,
 message_id TEXT,
 submitted_at TEXT
);
CREATE INDEX cf_stewardship_donor ON cf_stewardship_drafts(donor_id,created_at);

CREATE TABLE cf_stewardship_versions (
 draft_id TEXT NOT NULL REFERENCES cf_stewardship_drafts(id) ON DELETE CASCADE,
 version INTEGER NOT NULL,
 subject TEXT NOT NULL,
 body TEXT NOT NULL,
 edited_at TEXT NOT NULL,
 edited_by TEXT NOT NULL,
 PRIMARY KEY(draft_id,version)
);

INSERT INTO cf_stewardship_drafts SELECT * FROM cf_stewardship_drafts_previous;
INSERT INTO cf_stewardship_versions SELECT * FROM cf_stewardship_versions_previous;
DROP TABLE cf_stewardship_versions_previous;
DROP TABLE cf_stewardship_drafts_previous;

CREATE TRIGGER cf_stewardship_erasure BEFORE UPDATE OF erased_at ON cf_donors
WHEN OLD.erased_at IS NULL AND NEW.erased_at IS NOT NULL
BEGIN
 DELETE FROM cf_stewardship_drafts WHERE donor_id=NEW.id OR EXISTS(
  SELECT 1 FROM json_each(cf_stewardship_drafts.sources) s
  JOIN cf_gift_tributes t ON json_extract(s.value,'$.id')='tribute:'||t.gift_id
  WHERE t.donor_id=NEW.id
 );
END;
