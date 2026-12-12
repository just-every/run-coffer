// Keep these invocation fields aligned with 0201_coffer_archive_approvals.sql.
function approvalEvidence(row) {
 const saved = JSON.parse(row.saved);
 const result = JSON.parse(row.result);
 for (const key of ['args','digest','key','claimKey','expected_revision']) delete saved[key];
 for (const key of ['nativeProof','operationId','idempotencyKey','continuationItemId']) {
  if (saved.principal) delete saved.principal[key];
 }
 if (saved.result) delete saved.result.requestState;
 if (result) delete result.requestState;
 return {...row,saved:JSON.stringify(saved),result:row.result === null ? null : JSON.stringify(result)};
}

// Donor records, gifts, consent history, letters, appeals, approvals and exact
// import originals are portable. Identity and credential material are excluded;
// a fresh installation claims its own owner.
export default {
 product:'nonprofit/coffer',
 // Signed shop observations remain private portable evidence, with installation-bound approvals.
 // Uploaded disbursement files and donor reviews remain portable private evidence.
 // Their installation binding and current approver versions prevent approval reuse after restore.
 // Calendar authorization and donor booking links must be re-approved after restore.
 excludeTables:[
  'agent_door_installer_grants',
  'bs_settings','bs_overrides','bs_logo','bs_team','bs_audit','bs_assert','bs_retired',
  'agent_door_state','agent_door_agents','agent_door_calls',
  'agent_door_reviews','agent_door_events','agent_door_usage','agent_door_relay','agent_door_replay_aliases',
  'rer_first_run','cf_mcp_request_capacity','cf_mcp_preparations','cf_team_access','cf_qbo_connection','cf_qbo_oauth','cf_sms_registration','cf_calendar_oauth','cf_meeting_links','cf_api_keys','cf_api_rate_windows','cf_api_idempotency','cf_development_report_schedule','cf_development_report_clock','cf_webhook_subscriptions','cf_webhook_events','cf_webhook_deliveries','cf_webhook_attempts','cf_giving_connections','cf_recovery_notice_policy','cf_identity_ingest','cf_score_clock','cf_contact_edit','cf_address_processing','cf_person_name_clock','cf_research_connection','cf_access_events','cf_stewardship_setup','cf_agent_keys','cf_agent_grants','cf_agent_grant_control','cf_agent_grant_usage','cf_agent_grant_dispatches','cf_agent_preparation_grants','cf_agent_preparation_usage','cf_automation_grants','cf_automation_usage','cf_assert','cf_donor_tokens','cf_giving_limits','cf_email_connection','cf_move_in_parts','cf_move_in_issues','cf_campaign_video_uploads','cf_document_purges','cf_document_uploads'],
 // Keep historical approval summaries and evidence without resumable input.
 exportRow(table,row) { return table === 'agent_door_approvals' ? approvalEvidence(row) : row; },
 // Expire in-flight approvals in staging before restore publishes their rows.
 importSafety:{agent_door_approvals:{state:['expired']}},
 importRow(_table,row) {
  return ['pending','executing'].includes(row.state) ? {...row,state:'expired'} : row;
 },
 // A destination still awaiting its migration must refuse publication.
 async validateStaged({db}) {
  return Boolean(await db.prepare(`SELECT 1 FROM sqlite_schema WHERE type='trigger'
   AND name='cf_archive_approval_evidence' AND tbl_name='rer_portability_state'`).first());
 },
 buckets:{FILES:{objectReferences:{table:'cf_file_objects',keyColumn:'object_key'}}},
 replaceableTables:['cf_journey_policy','cf_pledge_template','cf_household_defaults','cf_tax_report_settings','cf_settings','cf_agent_recovery_settings','cf_receipt_autonomy'],
 requiredConfiguration:['OWNER_EMAIL','SESSION_SECRET','SETUP_TOKEN','AUTH_ORIGIN','MAIL_PROVIDER','MAIL_FROM'],
};
