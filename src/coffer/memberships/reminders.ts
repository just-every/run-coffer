import { commit, event, fail, guard, id, one, sql, today, type Context, type Row } from '../db'
import { usd } from '../money'
import { donorMailUnavailable, DonorMailError, sendDonorMail } from '../outbound-mail'
import { settings } from '../settings'
import { prepareSolicitationRun, solicitationAskStatements } from '../solicitation'
import { reminderRows } from './records'
import { membershipStaff } from './service'

export function reminderMessage(r: Row) {
 return {
  subject: `Membership renewal reminder for ${r.level_name}`,
  text: `The renewal date for your ${r.level_name} membership is ${r.expires_on}. To review renewal at ${usd(r.price_cents)} every ${r.term_months} months, contact our membership team. Benefits include ${r.benefit_description} (${usd(r.benefit_cents)} benefit value).`,
 }
}

export async function sendMembershipReminder(c: Context, p: Row) {
 membershipStaff(c)
 if (p.confirm !== 'SEND') fail('REVIEW_REQUIRED', 'Review the reminder and its recipient before approving it.', 400)
 const reminderId = id(p.id, 'Reminder')
 const calendar = await settings(c), day = today(calendar.timezone, new Date(c.now))
 const r = await one(c, reminderRows + ' WHERE r.id=?', day, day, reminderId)
 if (!r) fail('NOT_FOUND', 'This reminder is no longer available.', 404)
 if (r.status !== 'held') fail('REMINDER_ATTEMPTED', 'This reminder already has a submission attempt.')
 if (r.hold_reason) fail('REMINDER_HELD', r.hold_reason)
 if (r.donor_id !== p.donorId || r.donor_email !== p.recipientEmail)
  fail('RECIPIENT_CHANGED', 'The recipient changed. Review the current reminder.')
 const unavailable = donorMailUnavailable(c.env)
 if (unavailable) fail('MAIL_UNAVAILABLE', unavailable, 503)

 const kind = 'membership-reminder'
 const run = await prepareSolicitationRun(c, {kind, id: reminderId, channel: 'email', isAsk: true, donorIds: [r.donor_id]})
 if (run.excluded.length) fail('REMINDER_RESTRICTED', 'This renewal ask is held by the donor’s current contact preferences.', 409, run.excluded)
 const ask = await solicitationAskStatements(c, kind, reminderId, [r.donor_id], run)
 const message = reminderMessage(r)

 // Reserve the term and the ask slot together. If the worker loses the mail
 // response, a second approval must never send the same reminder again.
 await commit(c, [
  guard(`EXISTS(SELECT 1 FROM (${reminderRows}) WHERE id=? AND status='held' AND hold_reason IS NULL
   AND donor_id=? AND donor_email=?)`, 'REMINDER_CHANGED', 'The reminder, recipient or paid term changed. Review again.',
   day, day, reminderId, r.donor_id, r.donor_email),
  guard('EXISTS(SELECT 1 FROM cf_settings WHERE id=1 AND version=?)', 'SETTINGS_CHANGED', 'Organization settings changed. Review the reminder again.', calendar.version),
  ...run.statements, ...ask,
  sql("UPDATE cf_membership_reminders SET status='uncertain',attempted_at=? WHERE id=?", c.now, reminderId),
  event(c, 'membership.reminderApproved', 'membership', r.membership_id, r.donor_id, {reminderId}),
 ])

 let status = 'uncertain', messageId: string | null = null
 try {
  const result = await sendDonorMail(c.env!, {deliveryId: reminderId, from: c.env!.MAIL_FROM!, to: [r.donor_email], ...message})
  messageId = result.providerMessageId
  if (messageId) status = 'submitted'
 } catch (error) {
  if (error instanceof DonorMailError && ['rejected', 'rate_limited'].includes(error.outcome)) status = 'rejected'
 }
 // Finish the claimed attempt even if the operator signs out during handoff.
 const outcome = [sql("UPDATE cf_membership_reminders SET status=?,message_id=? WHERE id=? AND status='uncertain'", status, messageId, reminderId)]
 if (status === 'rejected') outcome.push(sql('DELETE FROM cf_solicitation_asks WHERE kind=? AND run_id=?', kind, reminderId))
 await c.db.batch(outcome.map(s => c.db.prepare(s.sql).bind(...s.params)))
 return {id: reminderId, status}
}
