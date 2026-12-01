// A refunded or partially paid installment cannot extend a membership.
const paidTerms = `SELECT p.*,m.donor_id,q.level_id FROM cf_membership_payments p
 JOIN cf_memberships m ON m.id=p.membership_id JOIN cf_membership_intents q ON q.intent_id=m.intent_id
 JOIN cf_gift_balances b ON b.id=p.gift_id WHERE b.net_cents>=q.price_cents`

const members = `SELECT m.*,q.level_id,q.price_cents,q.term_months,q.benefit_cents,q.benefit_description,q.grace_days,l.name AS level_name,d.name AS donor_name,d.email AS donor_email,d.constituent_status,
 s.status AS subscription_status,s.cancel_at_period_end,COALESCE(p.collection_paused,0) AS collection_paused,
 (s.amount_cents<>q.price_cents OR (p.interval IS NOT NULL AND CASE p.interval WHEN 'year' THEN p.interval_count*12 WHEN 'month' THEN p.interval_count ELSE 0 END<>q.term_months)) AS terms_changed,
 EXISTS(SELECT 1 FROM cf_portal_changes ch WHERE ch.subscription_id=m.subscription_id AND ch.state IN ('pending','uncertain')) AS uncertain,
 (SELECT MAX(t.expires_on) FROM paid_terms t WHERE t.membership_id=m.id AND t.starts_on<=?) AS expires_on
 FROM cf_memberships m JOIN cf_membership_intents q ON q.intent_id=m.intent_id JOIN cf_membership_levels l ON l.id=q.level_id
 JOIN cf_donors d ON d.id=m.donor_id JOIN cf_subscriptions s ON s.id=m.subscription_id LEFT JOIN cf_portal_subscription_settings p ON p.subscription_id=s.id
 WHERE d.erased_at IS NULL AND NOT EXISTS(SELECT 1 FROM cf_donor_merges WHERE donor_id=d.id)`

export const membershipRows = `WITH paid_terms AS (${paidTerms}) ${members} ORDER BY lower(d.name),m.id`

// Used for both the review screen and the guard in the transaction claiming the send.
export const reminderRows = `WITH paid_terms AS (${paidTerms}), members AS (${members})
 SELECT r.*,m.donor_id,m.donor_name,m.donor_email,m.level_name,m.term_months,m.price_cents,m.benefit_description,m.benefit_cents,
 CASE WHEN r.status<>'held' THEN NULL
  WHEN m.uncertain OR m.terms_changed THEN 'The recurring plan needs review.'
  WHEN m.expires_on IS NOT r.expires_on OR EXISTS(SELECT 1 FROM paid_terms t
    WHERE t.donor_id=m.donor_id AND t.level_id=m.level_id AND t.expires_on>r.expires_on)
    THEN 'The paid term has changed.'
  WHEN date(r.expires_on,'-30 days')>? THEN 'The reminder is not due yet.'
  WHEN m.constituent_status<>'active' THEN 'The constituent is no longer active.'
  WHEN NOT EXISTS(SELECT 1 FROM cf_contact_points cp WHERE cp.donor_id=m.donor_id
    AND cp.kind='email' AND cp.is_primary=1 AND cp.active=1 AND cp.value=m.donor_email)
    THEN 'A current primary email address is required.'
  WHEN (SELECT k.status FROM cf_consents k WHERE k.donor_id=m.donor_id AND k.channel='email' ORDER BY k.id DESC LIMIT 1) IS NOT 'granted'
    THEN 'Current email consent is required.'
  WHEN EXISTS(SELECT 1 FROM cf_acks a WHERE a.donor_id=m.donor_id AND a.recipient_email=m.donor_email
    AND a.delivery_status IN ('bounced','complained')) THEN 'This email address has bounced or reported a complaint.'
 END AS hold_reason
 FROM cf_membership_reminders r JOIN members m ON m.id=r.membership_id`
