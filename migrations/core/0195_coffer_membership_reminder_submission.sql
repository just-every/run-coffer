-- Preserve reviewed drafts and their once-per-term identity from migration 0175.
CREATE TABLE cf_membership_reminders_next (
 id TEXT PRIMARY KEY, membership_id TEXT NOT NULL REFERENCES cf_memberships(id) ON DELETE CASCADE,
 expires_on TEXT NOT NULL, prepared_at TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'held' CHECK(status IN ('held','uncertain','submitted','rejected')),
 attempted_at TEXT, message_id TEXT,
 UNIQUE(membership_id,expires_on)
);
INSERT INTO cf_membership_reminders_next(id,membership_id,expires_on,prepared_at,status)
 SELECT id,membership_id,expires_on,prepared_at,status FROM cf_membership_reminders;
DROP TABLE cf_membership_reminders;
ALTER TABLE cf_membership_reminders_next RENAME TO cf_membership_reminders;
