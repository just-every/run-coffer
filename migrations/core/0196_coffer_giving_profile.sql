ALTER TABLE cf_settings ADD COLUMN giving_profile TEXT
 CHECK(giving_profile IS NULL OR json_type(giving_profile) = 'object');
