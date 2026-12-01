ALTER TABLE cf_settings ADD COLUMN batch_receipts TEXT NOT NULL DEFAULT 'off' CHECK(batch_receipts IN ('off','automatic'));
ALTER TABLE cf_batch_entries ADD COLUMN receipt_pending INTEGER NOT NULL DEFAULT 0 CHECK(receipt_pending IN (0,1));
CREATE INDEX cf_batch_receipts_pending ON cf_batch_entries(created_at,id) WHERE receipt_pending=1;
