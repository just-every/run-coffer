import { DUE } from '../acknowledgements'
import { CofferError, choice, commit, date, event, fail, guard, id, integer, newId, one, optional, sha256, sql, type Context, type Row } from '../db'
import { prepareGiftRecord } from '../gifts'
import { amount, usd } from '../money'
import { settings } from '../settings'
import { endOfTerm, membershipStaff } from './service'

const paidThrough = `SELECT MAX(p.expires_on) FROM cf_offline_membership_payments p
 JOIN cf_gift_balances b ON b.id=p.gift_id WHERE p.membership_id=? AND b.net_cents>=b.amount_cents`

export const offlineRenewal = (c: Context, membershipId: string) => one(c, `
 SELECT m.donor_id,m.level_id,p.gift_id,p.sequence,g.received_on,(${paidThrough}) AS paid_through
 FROM cf_offline_memberships m JOIN cf_offline_membership_payments p ON p.membership_id=m.id
 JOIN cf_gifts g ON g.id=p.gift_id WHERE m.id=? ORDER BY p.sequence DESC LIMIT 1`, membershipId, membershipId)

const result = (p: Row) => ({
 membershipId: p.membership_id, giftId: p.gift_id, amountCents: p.amount_cents, benefitCents: p.goods_cents,
 contributionCents: p.amount_cents - p.goods_cents, receivedOn: p.received_on, startsOn: p.starts_on, expiresOn: p.expires_on,
})

export async function recordOfflineMembership(c: Context, p: Row, action: 'join' | 'renew') {
 membershipStaff(c)
 const requestId = id(p.requestId, 'Payment request')
 const membershipId = action === 'renew' ? id(p.membershipId, 'Membership') : newId()
 const previousGiftId = action === 'renew' ? id(p.previousGiftId, 'Previous membership payment') : null
 const quotedEnd = action === 'renew' && p.paidThrough !== undefined
  ? (p.paidThrough === '' || p.paidThrough === null ? null : date(p.paidThrough, 'Reviewed paid term end'))
  : undefined
 const joinDonorId = action === 'join' ? id(p.donorId, 'Constituent') : null
 const joinLevelId = action === 'join' ? id(p.levelId, 'Level') : null
 const version = integer(Number(p.levelVersion), 'Level version', 1)
 const receivedOn = date(p.receivedOn, 'Received on'), cents = amount(p, 'amount', 'Dues received')
 const method = choice(p.method, ['cash','check'] as const, 'cash or check')
 const reference = optional(p.reference, 'Payment reference', 100)
 const hash = await sha256(JSON.stringify([
  action, action === 'join' ? [joinDonorId, joinLevelId] : [membershipId, previousGiftId],
  version, receivedOn, cents, method, reference,
 ]))
 const replay = async () => {
  const prior = await one(c, `SELECT p.*,g.amount_cents,g.goods_cents,g.received_on FROM cf_offline_membership_payments p
   JOIN cf_gifts g ON g.id=p.gift_id WHERE p.request_id=?`, requestId)
  if (!prior) return null
  await commit(c, [])
  if (prior.request_hash !== hash) fail('PAYMENT_CHANGED', 'This payment request already recorded different details. Open a new payment form.')
  return result(prior)
 }
 const prior = await replay()
 if (prior) return prior

 const previous = action === 'renew' ? await offlineRenewal(c, membershipId) : null
 if (action === 'renew' && !previous) fail('NOT_FOUND', 'Choose an offline membership to renew.', 404)
 if (previous && (previous.gift_id !== previousGiftId || (quotedEnd !== undefined && previous.paid_through !== quotedEnd))) {
  const recorded = await replay()
  if (recorded) return recorded
  fail('TERM_CHANGED', 'The membership or its paid terms changed. Review it before recording another payment.')
 }
 if (previous && receivedOn < previous.received_on) fail('INPUT', 'A renewal cannot be received before the previous membership payment.', 400)
 const donorId = previous?.donor_id ?? joinDonorId, levelId = previous?.level_id ?? joinLevelId
 const level = await one(c, `SELECT l.*,cp.fund FROM cf_membership_levels l JOIN cf_campaigns cp ON cp.id=l.campaign_id
  WHERE l.id=? AND l.active=1 AND l.version=? AND cp.active=1`, levelId, version)
 if (!level) fail('LEVEL_CHANGED', 'Choose a current published level and review its dues.')
 if (cents !== level.price_cents) fail('INPUT', `This level requires a payment of ${usd(level.price_cents)}.`, 400)
 const ends = previous?.paid_through
 const starts = ends && ends > receivedOn ? ends : receivedOn
 const expires = endOfTerm(starts, level.term_months)
 const giftId = newId()
 const gift = await prepareGiftRecord(c, {
  donorId, amountCents: cents, receivedOn, method, reference, fund: level.fund, campaignId: level.campaign_id,
 }, giftId, { cents: level.benefit_cents, description: level.benefit_description })

 // The replay check, ledger gift and paid term share one D1 transaction.
 try {
  await commit(c, [
   guard('NOT EXISTS(SELECT 1 FROM cf_offline_membership_payments WHERE request_id=?)', 'PAYMENT_RECORDED', 'This payment request was already recorded.', requestId),
   guard(`EXISTS(SELECT 1 FROM cf_membership_levels l JOIN cf_campaigns cp ON cp.id=l.campaign_id
    WHERE l.id=? AND l.active=1 AND l.version=? AND cp.active=1)`, 'LEVEL_CHANGED', 'The level changed. Reload the payment form.', levelId, version),
   ...(previous ? [
    guard(`EXISTS(SELECT 1 FROM cf_offline_memberships WHERE id=? AND donor_id=?)
     AND (SELECT gift_id FROM cf_offline_membership_payments WHERE membership_id=? ORDER BY sequence DESC LIMIT 1)=?
     AND (${paidThrough}) IS ?`, 'TERM_CHANGED', 'The membership or its paid terms changed. Review it before recording another payment.',
     membershipId, donorId, membershipId, previousGiftId, membershipId, previous.paid_through),
   ] : [
    guard('NOT EXISTS(SELECT 1 FROM cf_offline_memberships WHERE donor_id=? AND level_id=?)',
     'ALREADY_JOINED', 'This constituent already has an offline membership at this level. Record a renewal instead.', donorId, levelId),
   ]),
   ...gift.statements,
   ...(previous ? [] : [sql('INSERT INTO cf_offline_memberships(id,donor_id,level_id,created_at) VALUES(?,?,?,?)', membershipId, donorId, levelId, c.now)]),
   sql(`INSERT INTO cf_offline_membership_payments(gift_id,membership_id,sequence,starts_on,expires_on,request_id,request_hash)
    VALUES(?,?,?,?,?,?,?)`, giftId, membershipId, (previous?.sequence ?? 0) + 1, starts, expires, requestId, hash),
   event(c, 'membership.'+action, 'membership', membershipId, donorId, { giftId, levelId, startsOn: starts, expiresOn: expires }),
  ])
 } catch (error) {
  if (error instanceof CofferError && error.code === 'PAYMENT_RECORDED') {
   const recorded = await replay()
   if (recorded) return recorded
  }
  throw error
 }
 return result({ membership_id: membershipId, gift_id: giftId, amount_cents: cents, goods_cents: level.benefit_cents, received_on: receivedOn, starts_on: starts, expires_on: expires })
}

export async function offlinePayment(c: Context, giftId: string) {
 membershipStaff(c)
 const s = await settings(c)
 const payment = await one(c, `
  SELECT p.starts_on,p.expires_on,g.id,g.donor_id,g.amount_cents,g.goods_cents,g.goods_description,g.received_on,g.method,g.reference,
   d.name AS donor_name,l.name AS level_name,b.net_cents,
   (SELECT a.batch_id FROM cf_acks a WHERE a.gift_id=g.id AND a.live=1) AS receipt_batch_id, (${DUE}) AS receipt_due
  FROM cf_offline_membership_payments p JOIN cf_offline_memberships m ON m.id=p.membership_id
  JOIN cf_membership_levels l ON l.id=m.level_id JOIN cf_gift_balances b ON b.id=p.gift_id JOIN cf_gifts g ON g.id=p.gift_id
  JOIN cf_donors d ON d.id=m.donor_id
  WHERE p.gift_id=? AND d.erased_at IS NULL AND NOT EXISTS(SELECT 1 FROM cf_donor_merges WHERE donor_id=d.id)`,
  s.threshold_cents, id(giftId, 'Membership payment'))
 if (!payment) fail('NOT_FOUND', 'That membership payment is unavailable.', 404)
 await commit(c, [])
 return { ...payment, receipt_settings_reviewed: Boolean(s.reviewed_at) }
}
