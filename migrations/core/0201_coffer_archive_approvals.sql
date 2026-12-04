-- Base leaves triggers on its excluded state table in place while it restores.
-- Scrub historical archives in the same transaction that publishes the rows.
-- Keep these invocation fields aligned with src/coffer/archive-policy.mjs.
CREATE TRIGGER cf_archive_approval_evidence
AFTER UPDATE OF applying ON rer_portability_state
WHEN OLD.applying = 1 AND NEW.applying = 0 AND NEW.import_job IS NULL
 AND EXISTS (SELECT 1 FROM rer_portability_jobs WHERE id = OLD.import_job AND kind = 'import' AND phase = 'complete')
BEGIN
  UPDATE agent_door_approvals
  SET saved = json_remove(saved, '$.args', '$.digest', '$.key', '$.claimKey', '$.expected_revision',
    '$.result.requestState', '$.principal.nativeProof', '$.principal.operationId',
    '$.principal.idempotencyKey', '$.principal.continuationItemId'),
    result = json_remove(result, '$.requestState');
  -- Keep the part checksums for retry receipts and discard the verified raw bytes.
  DELETE FROM rer_portability_segments WHERE job = OLD.import_job;
END;
