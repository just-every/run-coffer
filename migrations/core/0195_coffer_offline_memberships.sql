CREATE TABLE cf_offline_memberships (
 id TEXT PRIMARY KEY,
 donor_id TEXT NOT NULL REFERENCES cf_donors(id),
 level_id TEXT NOT NULL REFERENCES cf_membership_levels(id),
 created_at TEXT NOT NULL
);
CREATE INDEX cf_offline_memberships_donor_level ON cf_offline_memberships(donor_id,level_id);

CREATE TABLE cf_offline_membership_payments (
 gift_id TEXT PRIMARY KEY REFERENCES cf_gifts(id),
 membership_id TEXT NOT NULL REFERENCES cf_offline_memberships(id) ON DELETE CASCADE,
 sequence INTEGER NOT NULL CHECK(sequence>0),
 starts_on TEXT NOT NULL,
 expires_on TEXT NOT NULL CHECK(expires_on>starts_on),
 request_id TEXT NOT NULL UNIQUE,
 request_hash TEXT NOT NULL,
 UNIQUE(membership_id,sequence)
);
