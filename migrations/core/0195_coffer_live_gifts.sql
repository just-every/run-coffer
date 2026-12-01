-- Bound the live feed's reads to the recent monetary ledger.
CREATE INDEX cf_gift_recorded ON cf_gifts(created_at DESC, id) WHERE kind='gift';
