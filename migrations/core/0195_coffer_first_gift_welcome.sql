-- Expand the gift rule action constraint while preserving reviewed rule
-- versions, prior firings and donor tags.
CREATE TABLE cf_gift_rules_next (
 id TEXT PRIMARY KEY, version INTEGER NOT NULL, name TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('amount_call','first_tag','fund_notify','first_call')),
 minimum_cents INTEGER, owner_id TEXT, tag TEXT, fund TEXT, provider TEXT CHECK(provider IS NULL OR provider='slack'),
 published_at TEXT, published_by TEXT, created_at TEXT NOT NULL,
 CHECK((kind='fund_notify' AND provider='slack') OR (kind<>'fund_notify' AND provider IS NULL))
);
INSERT INTO cf_gift_rules_next SELECT * FROM cf_gift_rules;

CREATE TABLE cf_gift_rule_versions_next (
 rule_id TEXT NOT NULL REFERENCES cf_gift_rules_next(id), version INTEGER NOT NULL,
 snapshot TEXT NOT NULL, recorded_at TEXT NOT NULL, recorded_by TEXT NOT NULL,
 PRIMARY KEY(rule_id,version)
);
INSERT INTO cf_gift_rule_versions_next SELECT * FROM cf_gift_rule_versions;

CREATE TABLE cf_gift_rule_firings_next (
 rule_id TEXT NOT NULL REFERENCES cf_gift_rules_next(id), gift_id TEXT NOT NULL,
 rule_version INTEGER NOT NULL, action TEXT NOT NULL, status TEXT NOT NULL,
 task_id TEXT, due_at TEXT, created_at TEXT NOT NULL, completed_at TEXT,
 PRIMARY KEY(rule_id,gift_id)
);
INSERT INTO cf_gift_rule_firings_next SELECT * FROM cf_gift_rule_firings;

CREATE TABLE cf_donor_rule_tags_next (
 donor_id TEXT NOT NULL REFERENCES cf_donors(id) ON DELETE CASCADE, tag TEXT NOT NULL,
 rule_id TEXT NOT NULL REFERENCES cf_gift_rules_next(id), gift_id TEXT NOT NULL, created_at TEXT NOT NULL,
 PRIMARY KEY(donor_id,tag)
);
INSERT INTO cf_donor_rule_tags_next SELECT * FROM cf_donor_rule_tags;

DROP TRIGGER cf_gift_rule_tag_erasure;
DROP TABLE cf_donor_rule_tags;
DROP TABLE cf_gift_rule_firings;
DROP TABLE cf_gift_rule_versions;
DROP TABLE cf_gift_rules;
ALTER TABLE cf_gift_rules_next RENAME TO cf_gift_rules;
ALTER TABLE cf_gift_rule_versions_next RENAME TO cf_gift_rule_versions;
ALTER TABLE cf_gift_rule_firings_next RENAME TO cf_gift_rule_firings;
ALTER TABLE cf_donor_rule_tags_next RENAME TO cf_donor_rule_tags;

CREATE UNIQUE INDEX cf_gift_rules_one_welcome ON cf_gift_rules(kind)
 WHERE kind='first_call' AND published_at IS NOT NULL;
CREATE TRIGGER cf_gift_rule_tag_erasure AFTER UPDATE OF erased_at ON cf_donors
WHEN OLD.erased_at IS NULL AND NEW.erased_at IS NOT NULL
BEGIN DELETE FROM cf_donor_rule_tags WHERE donor_id=NEW.id; END;
