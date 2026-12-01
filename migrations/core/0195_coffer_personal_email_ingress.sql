-- Opaque message receipts outlive interaction erasure without retaining mail
-- content, an address or a donor reference.
CREATE TABLE cf_personal_email_ingress (
 id TEXT PRIMARY KEY NOT NULL
);
