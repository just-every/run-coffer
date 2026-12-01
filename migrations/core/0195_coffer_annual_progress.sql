-- A pre-upgrade preparation row still denotes a finished January run.
ALTER TABLE cf_annual_preparations ADD COLUMN complete INTEGER NOT NULL DEFAULT 1 CHECK(complete IN (0,1));
ALTER TABLE cf_annual_preparations ADD COLUMN last_tick TEXT;
ALTER TABLE cf_annual_preparations ADD COLUMN after_recipient TEXT;
