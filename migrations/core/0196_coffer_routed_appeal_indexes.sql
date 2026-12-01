-- Routed reviews check every active contact and the remaining balance of the
-- latest gift. Index those lookups for a full constituent roster.
CREATE INDEX cf_contact_active_donor ON cf_contact_points(donor_id,id) WHERE active=1;
CREATE INDEX cf_payment_gift ON cf_payment_entries(gift_id) WHERE gift_id IS NOT NULL;
