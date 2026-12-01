-- An earlier publication only authorized one enrollment per donor.
ALTER TABLE cf_journeys ADD COLUMN repeat_annually INTEGER NOT NULL DEFAULT 0 CHECK (repeat_annually IN (0,1));

-- Replace the lifetime uniqueness rule while retaining enrollment and step IDs.
CREATE TABLE cf_journey_enrollments_next (
 id TEXT PRIMARY KEY, journey_id TEXT NOT NULL REFERENCES cf_journeys(id),
 donor_id TEXT NOT NULL REFERENCES cf_donors(id), gift_id TEXT, gift_ids TEXT NOT NULL,
 enrolled_at TEXT NOT NULL, status TEXT NOT NULL, stopped_at TEXT,
 anniversary_on TEXT
);
CREATE TABLE cf_journey_steps_next (
 id TEXT PRIMARY KEY, enrollment_id TEXT NOT NULL REFERENCES cf_journey_enrollments_next(id) ON DELETE CASCADE,
 donor_id TEXT NOT NULL REFERENCES cf_donors(id), step TEXT NOT NULL,
 response_code TEXT NOT NULL REFERENCES cf_journey_step_publications(code),
 due_at TEXT NOT NULL, status TEXT NOT NULL, note TEXT, claimed_at TEXT,
 message_key TEXT NOT NULL UNIQUE, checked_at TEXT, merge_blanks TEXT NOT NULL DEFAULT '[]',
 UNIQUE(enrollment_id,step)
);
INSERT INTO cf_journey_enrollments_next(id,journey_id,donor_id,gift_id,gift_ids,enrolled_at,status,stopped_at)
 SELECT id,journey_id,donor_id,gift_id,gift_ids,enrolled_at,status,stopped_at FROM cf_journey_enrollments;
INSERT INTO cf_journey_steps_next SELECT * FROM cf_journey_steps;

DROP TRIGGER cf_journeys_erasure;
DROP TRIGGER cf_journeys_status;
DROP TABLE cf_journey_steps;
DROP TABLE cf_journey_enrollments;
ALTER TABLE cf_journey_enrollments_next RENAME TO cf_journey_enrollments;
ALTER TABLE cf_journey_steps_next RENAME TO cf_journey_steps;

CREATE UNIQUE INDEX cf_journey_enrollment_period ON cf_journey_enrollments(
 journey_id,donor_id,substr(COALESCE(anniversary_on,''),1,4)
);
CREATE INDEX cf_journey_due ON cf_journey_steps(status,due_at);

CREATE TRIGGER cf_journeys_erasure AFTER UPDATE OF erased_at ON cf_donors
WHEN OLD.erased_at IS NULL AND NEW.erased_at IS NOT NULL BEGIN
 DELETE FROM cf_journey_steps WHERE donor_id=NEW.id;
 DELETE FROM cf_journey_enrollments WHERE donor_id=NEW.id;
 DELETE FROM cf_journey_slots WHERE donor_id=NEW.id;
END;
CREATE TRIGGER cf_journeys_status AFTER UPDATE OF constituent_status ON cf_donors
WHEN NEW.constituent_status<>'active' BEGIN
 UPDATE cf_journey_enrollments SET status=NEW.constituent_status,stopped_at=NEW.status_changed_at WHERE donor_id=NEW.id AND status='active';
 UPDATE cf_journey_steps SET status='cancelled',note='Constituent status changed before submission.' WHERE donor_id=NEW.id AND status='pending';
END;
