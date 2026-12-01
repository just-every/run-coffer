import type { Bindings } from '../auth.server'
import { letterHash } from './acknowledgements'
import { all, CofferError, commit, event, guard, newId, one, sql, today } from './db'
import { batchReceiptRecipientEligible } from './gift-batches'
import { tributeReceiptText } from './gift-depth'
import { receiptFundLabels } from './gift-splits'
import { giftTemplates, renderGiftLetter, templateRevision, templatesUnchanged } from './letter-templates'
import { letterRecipient } from './organizations'
import { mailSuppressed, submitClaimedReceipt } from './receipt-mail'
import { withReceiptBenefits } from './receipt-rules'
import { settings } from './settings'

const actor = { id:'batch-receipts', name:'Automatic batch receipts', role:'system' }
const currentGift = `FROM cf_gift_balances g JOIN cf_donors d ON d.id=g.donor_id
 WHERE ${batchReceiptRecipientEligible} AND g.goods<>'unknown' AND g.net_cents>g.goods_cents
 AND NOT EXISTS(SELECT 1 FROM cf_gifts r WHERE r.reverses=g.id)
 AND NOT EXISTS(SELECT 1 FROM cf_acks a WHERE a.gift_id=g.id AND a.live=1)
 AND NOT EXISTS(SELECT 1 FROM cf_gift_acknowledgments a WHERE a.gift_id=g.id AND (a.status<>'not acknowledged' OR a.outcome_unknown=1))`

/** Drain a bounded part of the closed-batch queue each minute. */
export async function runBatchReceipts(env: Bindings, tick: Date) {
 const c = { db:env.DB, env, now:tick.toISOString(), actor, authority:{sql:'1',params:[]} }
 const s = await settings(c)
 if (s.batch_receipts !== 'automatic' || !s.reviewed_at) return
 const entries = await all(c, 'SELECT id,gift_id FROM cf_batch_entries WHERE receipt_pending=1 ORDER BY created_at,id LIMIT 8')
 if (!entries.length) return
 const giftIds = JSON.stringify(entries.map(e => e.gift_id)), day = today(s.timezone,tick)
 const gifts = await all(c, `SELECT g.*,d.version AS donor_version ${currentGift} AND g.id IN (SELECT value FROM json_each(?))`, giftIds)
 const revision = await templateRevision(c)
 await withReceiptBenefits(c,gifts)
 await receiptFundLabels(c,gifts)
 const templates = await giftTemplates(c,gifts)
 const tributes = new Map((await all(c, 'SELECT * FROM cf_gift_tributes WHERE gift_id IN (SELECT value FROM json_each(?))',giftIds)).map(t => [t.gift_id,t]))
 const suppressed = mailSuppressed(env)

 for (const entry of entries) {
  const gift = gifts.find(g => g.id === entry.gift_id)
  if (!gift) {
   await c.db.prepare(`UPDATE cf_batch_entries AS e SET receipt_pending=0 WHERE id=? AND receipt_pending=1 AND NOT EXISTS(SELECT 1 ${currentGift} AND g.id=e.gift_id)`).bind(entry.id).run()
   continue
  }
  const donor = await one(c, 'SELECT * FROM cf_donors WHERE id=? AND version=?', gift.donor_id,gift.donor_version)
  if (!donor) continue
  const recipient = await letterRecipient(c,donor,{day})
  const rendered = renderGiftLetter(s,{...gift,amount_cents:gift.net_cents},recipient,day,templates.get(gift.id))
  const review = rendered.merge_blanks !== '[]', batchId = newId(), letterId = newId()
  const letter = { id:letterId, gift_id:gift.id, donor_id:gift.donor_id, recipient_name:recipient.letter_name, recipient_email:recipient.email,
   address:recipient.letter_address, subject:rendered.subject, body:[rendered.body,tributeReceiptText(tributes.get(gift.id))].filter(Boolean).join('\n\n'),
   amount_cents:gift.net_cents, received_on:gift.received_on, merge_blanks:rendered.merge_blanks }
  const hash = await letterHash(s.version,[letter])
  const attempt = review || suppressed ? null : newId()
  try {
   // The queue transition and the durable email claim commit together. A second
   // tick or a Worker interruption cannot start another attempt for this gift.
   await commit(c,[
    guard(`EXISTS(SELECT 1 FROM cf_batch_entries e WHERE e.id=? AND e.receipt_pending=1 AND EXISTS(SELECT 1 ${currentGift}
     AND g.id=e.gift_id AND g.version=? AND g.net_cents=? AND d.id=? AND d.version=? AND d.email=?))`, 'BATCH_RECEIPT_CHANGED', 'The queued gift or its recipient changed.',entry.id,gift.version,gift.net_cents,donor.id,donor.version,letter.recipient_email),
    guard('EXISTS(SELECT 1 FROM cf_settings WHERE id=1 AND version=?)','SETTINGS_CHANGED','Receipt settings changed.',s.version), templatesUnchanged(revision),
    sql('UPDATE cf_batch_entries SET receipt_pending=0 WHERE id=?',entry.id),
    sql('INSERT INTO cf_ack_batches(id,version,status,content_hash,letters,total_cents,settings_version,prepared_by_id,prepared_by_name,prepared_by_role,prepared_at) VALUES(?,1,?,?,1,?,?,?,?,?,?)',
     batchId,review?'prepared':'approved',hash,letter.amount_cents,s.version,actor.id,actor.name,actor.role,c.now),
    sql(`INSERT INTO cf_acks(id,batch_id,position,gift_id,donor_id,live,recipient_name,recipient_email,address,subject,body,amount_cents,received_on,template_kind,template_id,template_version,merge_blanks,route,delivery_status,attempt_id,delivery_note)
     VALUES(?,?,0,?,?,1,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,letterId,batchId,letter.gift_id,letter.donor_id,letter.recipient_name,letter.recipient_email,letter.address,
     letter.subject,letter.body,letter.amount_cents,letter.received_on,rendered.template_kind,rendered.template_id,rendered.template_version,letter.merge_blanks,
     review?'pending':suppressed?'print':'email',review?'pending':suppressed?'suppressed':'sending',attempt,suppressed&&!review?'Email is switched off in local or demo mode. This letter is available to print.':null),
    ...(review?[]:[sql("INSERT INTO cf_approvals VALUES(?,'acknowledgements',?,?,?,?,?,?,?,?,?)",newId(),batchId,hash,actor.id,actor.name,actor.role,actor.id,'Batch receipts setting','owner setting',c.now)]),
    event(c,'batchReceipt.prepare','acknowledgements',batchId,letter.donor_id,{giftId:letter.gift_id,review})])
  } catch (error) {
   if (error instanceof CofferError && ['BATCH_RECEIPT_CHANGED','SETTINGS_CHANGED','TEMPLATES_CHANGED','CONCURRENT_CHANGE'].includes(error.code)) continue
   throw error
  }
  if (!attempt) continue
  const claimed = await one(c,"SELECT * FROM cf_acks WHERE id=? AND attempt_id=? AND live=1 AND void_reason IS NULL AND delivery_status='sending'",letterId,attempt)
  if (claimed) await submitClaimedReceipt(c,claimed)
 }
}
