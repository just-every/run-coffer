import type { FirstRunContent } from '@runeditrun/rer/modules/first-run'
import firstRun from '../first-run.json'
import { optional } from './db'
import { givingProfileInput } from './giving/profile'

export const companyContent = (firstRun as { content?: FirstRunContent }).content

export async function completeCompanySetup(db: D1Database, owner: { id: string; version: number }) {
 // Record completion through the same durable setup state as a manual claim.
 await db.prepare(`INSERT INTO oa_first_run(singleton,completed_by,completed_at)
  SELECT 1,o.id,? FROM oa_operators o JOIN oa_bootstrap b ON b.claim_id=o.id
  WHERE o.id=? AND o.version=? AND o.role='owner' AND o.status='active'
   AND EXISTS(SELECT 1 FROM cf_settings WHERE id=1 AND giving_profile IS NOT NULL)
  ON CONFLICT(singleton) DO NOTHING`).bind(Date.now(), owner.id, owner.version).run()
}

export async function applyFirstRun({ DB: db }: { DB: D1Database }, content: FirstRunContent) {
 const organisation = optional(content.name, 'Organization name', 200)
 const timezone = optional(content.timeZone, 'Time zone', 60)
 if (timezone) new Intl.DateTimeFormat('en-US', { timeZone: timezone })
 const profile = givingProfileInput(content, true)
 // Keep an existing profile and never pair a different nonprofit's details with this workspace.
 // Update and audit in one transaction, even if two isolates start together.
 await db.batch([
  db.prepare(`UPDATE cf_settings SET
    organisation=COALESCE(NULLIF(organisation,''),?,organisation),
    timezone=CASE WHEN reviewed_at IS NULL AND timezone='America/New_York' THEN COALESCE(?,timezone) ELSE timezone END,
    giving_profile=?,version=version+1
   WHERE id=1 AND giving_profile IS NULL AND (organisation='' OR organisation=?)`).bind(organisation, timezone, JSON.stringify(profile), organisation),
  db.prepare(`INSERT INTO cf_access_events(at,actor_id,actor_name,actor_role,action,subject_kind,subject_id,detail)
   SELECT ?,'installer','Installer','system','first_run.applied','settings','1','{"source":"setup"}' WHERE changes()=1`).bind(new Date().toISOString()),
 ])
}
