-- Standalone giving has its own identity, publication and fund. A campaign
-- checkout keeps its original ID and the two sources use separate public URLs.
CREATE TABLE cf_standalone_forms (
 id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
 fund TEXT NOT NULL REFERENCES cf_funds(name), active INTEGER NOT NULL DEFAULT 0 CHECK(active IN (0,1)),
 version INTEGER NOT NULL CHECK(version>=0), configuration TEXT NOT NULL CHECK(json_valid(configuration)),
 fee_cover_enabled INTEGER NOT NULL DEFAULT 0 CHECK(fee_cover_enabled IN (0,1)),
 fee_cover_rate_bps INTEGER, fee_cover_fixed_cents INTEGER,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE cf_standalone_form_images (
 form_id TEXT PRIMARY KEY REFERENCES cf_standalone_forms(id),
 media_type TEXT NOT NULL, description TEXT NOT NULL, content_base64 TEXT NOT NULL
);
CREATE VIEW cf_giving_form_sources AS
 SELECT id,name FROM cf_campaigns UNION ALL SELECT id,name FROM cf_standalone_forms;

-- Preserve the old column order for archived rows. Save the child tables
-- with cascading deletes before rebuilding the intent, then restore them.
PRAGMA defer_foreign_keys=ON;
CREATE TABLE cf_giving_form_intents_saved AS SELECT * FROM cf_giving_form_intents;
CREATE TABLE cf_giving_tributes_saved AS SELECT * FROM cf_giving_tributes;
CREATE TABLE cf_peer_intents_saved AS SELECT * FROM cf_peer_intents;
DROP TABLE cf_giving_form_intents;
CREATE TABLE cf_giving_intents_saved AS SELECT * FROM cf_giving_intents;
DROP TABLE cf_giving_intents;
CREATE TABLE cf_giving_intents (
 id TEXT PRIMARY KEY, campaign_id TEXT REFERENCES cf_campaigns(id),
 name TEXT NOT NULL, email TEXT NOT NULL, amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
 frequency TEXT NOT NULL CHECK(frequency IN ('once','monthly')), customer_id TEXT,
 session_id TEXT UNIQUE, donor_id TEXT REFERENCES cf_donors(id), created_at TEXT NOT NULL,
 email_consent INTEGER NOT NULL DEFAULT 0 CHECK(email_consent IN (0,1)),
 anonymous INTEGER NOT NULL DEFAULT 0 CHECK(anonymous IN (0,1)), wall_opt_in INTEGER NOT NULL DEFAULT 0 CHECK(wall_opt_in IN (0,1)), recognition_name TEXT, appeal TEXT, requested_amount_cents INTEGER, fee_cover_cents INTEGER NOT NULL DEFAULT 0, fee_cover_rate_bps INTEGER, fee_cover_fixed_cents INTEGER,
 giving_channel TEXT NOT NULL DEFAULT 'form' CHECK(giving_channel IN ('form','text')), billing_frequency TEXT NOT NULL DEFAULT 'monthly'
 CHECK(billing_frequency IN ('once','monthly','quarterly','annually')),
 staff_actor_id TEXT, staff_actor_name TEXT, staff_channel TEXT CHECK(staff_channel IN ('phone','mail')),
 payment_method TEXT NOT NULL DEFAULT 'card' CHECK(payment_method IN ('card','us_bank_account')),
 bank_submission_state TEXT NOT NULL DEFAULT 'unsubmitted' CHECK(bank_submission_state IN ('unsubmitted','uncertain','created')),
 email_source_id TEXT REFERENCES cf_appeal_email_sources(id),
 standalone_form_id TEXT REFERENCES cf_standalone_forms(id),
 CHECK((campaign_id IS NULL) <> (standalone_form_id IS NULL)),
 CHECK(standalone_form_id IS NULL OR (frequency='once' AND billing_frequency='once' AND staff_channel IS NULL AND email_source_id IS NULL))
);
INSERT INTO cf_giving_intents SELECT *,NULL FROM cf_giving_intents_saved;
DROP TABLE cf_giving_intents_saved;
CREATE TRIGGER cf_checkout_method_frozen BEFORE UPDATE OF payment_method ON cf_giving_intents
WHEN NEW.payment_method<>OLD.payment_method BEGIN SELECT RAISE(ABORT,'COFFER_CHECKOUT_METHOD_FROZEN'); END;
CREATE TRIGGER cf_giving_amount_frozen BEFORE UPDATE OF amount_cents,requested_amount_cents,fee_cover_cents,fee_cover_rate_bps,fee_cover_fixed_cents ON cf_giving_intents
WHEN OLD.amount_cents IS NOT NEW.amount_cents OR OLD.requested_amount_cents IS NOT NEW.requested_amount_cents OR OLD.fee_cover_cents IS NOT NEW.fee_cover_cents
 OR OLD.fee_cover_rate_bps IS NOT NEW.fee_cover_rate_bps OR OLD.fee_cover_fixed_cents IS NOT NEW.fee_cover_fixed_cents
BEGIN SELECT RAISE(ABORT,'COFFER_CHECKOUT_AMOUNT_FROZEN'); END;
CREATE TRIGGER cf_giving_form_intent_erasure AFTER UPDATE OF donor_id ON cf_giving_intents
WHEN EXISTS(SELECT 1 FROM cf_donors WHERE id=NEW.donor_id AND erased_at IS NOT NULL)
BEGIN
 INSERT OR IGNORE INTO cf_giving_form_redactions VALUES(NEW.id);
 DELETE FROM cf_giving_form_gifts WHERE intent_id=NEW.id;
 DELETE FROM cf_giving_form_intents WHERE intent_id=NEW.id;
END;
CREATE TRIGGER cf_intent_email_source_frozen BEFORE UPDATE OF email_source_id ON cf_giving_intents
WHEN NEW.email_source_id IS NOT OLD.email_source_id
BEGIN SELECT RAISE(ABORT,'checkout email source is immutable'); END;
CREATE TRIGGER cf_intent_recognition_erasure AFTER UPDATE OF donor_id ON cf_giving_intents
WHEN NEW.donor_id IS NOT OLD.donor_id
 AND EXISTS(SELECT 1 FROM cf_donors WHERE id=NEW.donor_id AND erased_at IS NOT NULL)
BEGIN
 UPDATE cf_giving_intents SET anonymous=1,wall_opt_in=0,recognition_name=NULL WHERE id=NEW.id;
END;
CREATE TRIGGER cf_webhook_form AFTER UPDATE OF session_id ON cf_giving_intents
WHEN (OLD.session_id IS NULL AND NEW.session_id IS NOT NULL) AND EXISTS(SELECT 1 FROM cf_webhook_subscriptions WHERE enabled=1)
BEGIN INSERT INTO cf_webhook_events(id,event_type,subject_id,occurred_at) VALUES(lower(hex(randomblob(16))),'form.submitted',NEW.id,strftime('%Y-%m-%dT%H:%M:%fZ','now')); END;
CREATE TRIGGER cf_giving_intent_source_frozen BEFORE UPDATE OF campaign_id,standalone_form_id ON cf_giving_intents
WHEN NEW.campaign_id IS NOT OLD.campaign_id OR NEW.standalone_form_id IS NOT OLD.standalone_form_id
BEGIN SELECT RAISE(ABORT,'COFFER_CHECKOUT_SOURCE_FROZEN'); END;
CREATE TABLE cf_giving_form_intents (
 intent_id TEXT PRIMARY KEY REFERENCES cf_giving_intents(id) ON DELETE CASCADE,
 campaign_id TEXT REFERENCES cf_campaigns(id), form_version INTEGER NOT NULL CHECK(form_version>=0),
 fund TEXT NOT NULL, snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
 standalone_form_id TEXT REFERENCES cf_standalone_forms(id),
 CHECK((campaign_id IS NULL) <> (standalone_form_id IS NULL))
);
INSERT INTO cf_giving_form_intents SELECT *,NULL FROM cf_giving_form_intents_saved;
DROP TABLE cf_giving_form_intents_saved;
INSERT INTO cf_giving_tributes SELECT * FROM cf_giving_tributes_saved;
DROP TABLE cf_giving_tributes_saved;
INSERT INTO cf_peer_intents SELECT * FROM cf_peer_intents_saved;
DROP TABLE cf_peer_intents_saved;
CREATE TRIGGER cf_giving_form_capture_frozen BEFORE UPDATE ON cf_giving_form_intents
BEGIN SELECT RAISE(ABORT,'COFFER_FORM_CAPTURE_FROZEN'); END;
CREATE TRIGGER cf_giving_form_capture_redacted BEFORE INSERT ON cf_giving_form_intents
WHEN EXISTS(SELECT 1 FROM cf_giving_form_redactions WHERE intent_id=NEW.intent_id)
BEGIN SELECT RAISE(ABORT,'COFFER_FORM_CAPTURE_ERASED'); END;

CREATE TABLE cf_dashboard_gift_forms_saved AS SELECT * FROM cf_dashboard_gift_forms;
DROP TABLE cf_dashboard_gift_forms;
CREATE TABLE cf_dashboard_gift_forms (
 gift_id TEXT PRIMARY KEY REFERENCES cf_gifts(id) ON DELETE CASCADE,
 form_id TEXT REFERENCES cf_campaigns(id),
 standalone_form_id TEXT REFERENCES cf_standalone_forms(id),
 CHECK((form_id IS NULL) <> (standalone_form_id IS NULL))
);
INSERT INTO cf_dashboard_gift_forms SELECT *,NULL FROM cf_dashboard_gift_forms_saved;
DROP TABLE cf_dashboard_gift_forms_saved;

-- Review history continues to use the same letter template IDs.
CREATE TABLE cf_letter_template_versions_saved AS SELECT * FROM cf_letter_template_versions;
DROP TABLE cf_letter_template_versions;
CREATE TABLE cf_letter_templates_saved AS SELECT * FROM cf_letter_templates;
DROP TABLE cf_letter_templates;
CREATE TABLE "cf_letter_templates" (
 id TEXT PRIMARY KEY,
 kind TEXT NOT NULL CHECK(kind IN ('campaign','tribute','major_gift','first_gift','recurring_start','in_kind','year_end','stock','daf','qcd','form')),
 campaign_id TEXT REFERENCES cf_campaigns(id),
 min_cents INTEGER CHECK(min_cents IS NULL OR min_cents>0),
 name TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0), active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 reviewed_at TEXT NOT NULL, reviewed_by TEXT NOT NULL,
 form_id TEXT REFERENCES cf_standalone_forms(id),
 CHECK((kind='campaign')=(campaign_id IS NOT NULL)),
 CHECK((kind='form')=(form_id IS NOT NULL)),
 CHECK((kind='major_gift')=(min_cents IS NOT NULL))
);
INSERT INTO cf_letter_templates SELECT *,NULL FROM cf_letter_templates_saved;
DROP TABLE cf_letter_templates_saved;
CREATE TABLE "cf_letter_template_versions" (
 template_id TEXT NOT NULL REFERENCES "cf_letter_templates"(id),
 version INTEGER NOT NULL, active INTEGER NOT NULL, min_cents INTEGER,
 name TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
 saved_at TEXT NOT NULL, saved_by TEXT NOT NULL,
 PRIMARY KEY(template_id,version)
);
INSERT INTO cf_letter_template_versions SELECT * FROM cf_letter_template_versions_saved;
DROP TABLE cf_letter_template_versions_saved;
CREATE UNIQUE INDEX cf_letter_template_active ON cf_letter_templates(kind,COALESCE(campaign_id,form_id,'')) WHERE active=1;

-- The protection counters are keyed by the public checkout source.
-- Retain the historical column name for portable archives.
CREATE TABLE cf_giving_attempt_windows_saved AS SELECT * FROM cf_giving_attempt_windows;
DROP TABLE cf_giving_attempt_windows;
CREATE TABLE cf_giving_attempt_windows (campaign_id TEXT PRIMARY KEY, minute INTEGER NOT NULL, attempts INTEGER NOT NULL, failures INTEGER NOT NULL, paused INTEGER NOT NULL DEFAULT 0, alerted_at TEXT);
INSERT INTO cf_giving_attempt_windows SELECT * FROM cf_giving_attempt_windows_saved;
DROP TABLE cf_giving_attempt_windows_saved;
CREATE TABLE cf_giving_fraud_events_saved AS SELECT * FROM cf_giving_fraud_events;
DROP TABLE cf_giving_fraud_events;
CREATE TABLE cf_giving_fraud_events (event_id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL, created_at TEXT NOT NULL);
INSERT INTO cf_giving_fraud_events SELECT * FROM cf_giving_fraud_events_saved;
DROP TABLE cf_giving_fraud_events_saved;

-- Check the rebuilt graph before clearing the deferred DROP counter.
INSERT INTO cf_assert(ok) SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM pragma_foreign_key_check) THEN 1 ELSE 0 END;
DELETE FROM cf_assert;
PRAGMA defer_foreign_keys=OFF;
