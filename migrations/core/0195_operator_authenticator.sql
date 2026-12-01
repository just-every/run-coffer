CREATE TABLE oa_authenticators (
  operator_id TEXT PRIMARY KEY REFERENCES oa_operators(id) ON DELETE CASCADE,
  sealed_secret TEXT NOT NULL,
  pending_session_id TEXT REFERENCES oa_sessions(id) ON DELETE CASCADE,
  pending_expires_at INTEGER,
  last_used_step INTEGER,
  CHECK (
    (pending_session_id IS NOT NULL AND pending_expires_at IS NOT NULL AND last_used_step IS NULL)
    OR (pending_session_id IS NULL AND pending_expires_at IS NULL AND last_used_step IS NOT NULL)
  )
);
