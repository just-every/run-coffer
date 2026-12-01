import { all, fail, guard, one, sql, type Context, type Stmt } from '../db'
import { peerVisible } from './service'

type ReadContext = Pick<Context, 'db'>
const publishedPages = `FROM cf_peer_pages p JOIN cf_campaigns c ON c.id=p.campaign_id WHERE ${peerVisible('p')}`
const unavailable = 'That fundraising page is no longer available.'

export function giftPageChoices(c: ReadContext) {
 return all<{ id: string; title: string; campaign: string; fund: string }>(c,
  `SELECT p.id,p.title,c.name AS campaign,c.fund ${publishedPages} ORDER BY c.name,p.title,p.id`)
}

export async function prepareManualPeerCredit(c: Context, pageId: string) {
 const page = await one<{ campaign_id: string; fund: string }>(c,
  `SELECT p.campaign_id,c.fund ${publishedPages} AND p.id=?`, pageId)
 if (!page) fail('PEER_UNAVAILABLE', unavailable, 409)
 return {
  campaignId: page.campaign_id,
  fund: page.fund,
  statements(giftId: string): Stmt[] {
   const source = `FROM cf_gifts g JOIN cf_campaign_gifts cg ON cg.gift_id=g.id
    JOIN cf_peer_pages p ON p.id=? AND p.campaign_id=cg.campaign_id
    WHERE g.id=? AND g.kind='gift' AND g.source='manual' AND g.method IN ('cash','check')`
   return [
    guard(`EXISTS(SELECT 1 ${publishedPages} AND p.id=?)`, 'PEER_UNAVAILABLE', unavailable, pageId),
    ...attributionStatements(source, [pageId, giftId], c.now),
   ]
  },
 }
}

/** Run in recordGift's transaction, after the original gift and campaign link.
 * The attribution row is a durable replay marker: removing a soft credit must
 * never cause a later Stripe delivery to recreate it. Saved native intentions,
 * rather than provider metadata, select the fundraiser. */
export function peerCreditStatements(giftId: string, intentId: string, now: string): Stmt[] {
 const source = `FROM cf_gifts g JOIN cf_campaign_gifts cg ON cg.gift_id=g.id
  JOIN cf_giving_intents i ON i.id=? AND i.campaign_id=cg.campaign_id
  JOIN cf_peer_intents pi ON pi.intent_id=i.id
  JOIN cf_peer_pages p ON p.id=pi.page_id AND p.campaign_id=i.campaign_id
  WHERE g.id=? AND g.kind='gift' AND g.source='stripe' AND g.donor_id=i.donor_id
   AND NOT EXISTS(SELECT 1 FROM cf_peer_gifts WHERE gift_id=g.id)`
 return attributionStatements(source, [intentId, giftId], now)
}

function attributionStatements(source: string, params: string[], now: string): Stmt[] {
 return [
  sql(`INSERT OR IGNORE INTO cf_soft_credits(id,gift_id,donor_id,amount_cents,created_at,created_by)
   SELECT 'peer-credit:'||g.id,g.id,p.donor_id,g.amount_cents,?,'Peer fundraiser' ${source}
   AND p.donor_id<>g.donor_id
   AND EXISTS(SELECT 1 FROM cf_donors d WHERE d.id=p.donor_id AND d.erased_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM cf_donor_merges WHERE donor_id=d.id))
   AND EXISTS(SELECT 1 FROM cf_donors d WHERE d.id=g.donor_id AND d.erased_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM cf_donor_merges WHERE donor_id=d.id))`, now, ...params),
  sql(`INSERT OR IGNORE INTO cf_peer_gifts(gift_id,page_id) SELECT g.id,p.id ${source}`, ...params),
 ]
}
