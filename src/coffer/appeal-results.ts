import { manager } from './auth'
import { all, fail, one, sql, type Context, type Row } from './db'

const attributedLedger = `FROM cf_fund_ledger l
 JOIN cf_gift_appeals ga ON ga.gift_id=l.gift_id
 JOIN cf_appeal_codes code ON code.code=ga.appeal`
const runBinding = '(ga.appeal=r.code COLLATE NOCASE OR code.mail_appeal_id=r.appeal_id)'

/** COMM-008: signed fund-ledger facts, never inferred tracking or delivery. */
export async function appealResults(c: { db: D1Database }, appealId: string) {
 const run = await one(c,'SELECT * FROM cf_appeal_runs WHERE appeal_id=?',appealId)
 if (!run) return { bound:false as const, code:null, note:'Historical run: no response code binding; results unknown.', comparison:[] }
 const summarize = async (r: Row) => {
  const entries = await all(c,`SELECT l.*,ga.appeal AS response_code ${attributedLedger}
   JOIN cf_appeal_runs r ON ${runBinding} WHERE r.appeal_id=?`,r.appeal_id)
  const gifts = new Map<string, { donor:string; cents:number; code:string }>()
  for (const e of entries) {
   const g = gifts.get(e.gift_id) ?? {donor:e.donor_id,cents:0,code:e.response_code}
   g.cents += Number(e.amount_cents); gifts.set(e.gift_id,g)
  }
  const positive = [...gifts.values()].filter(g=>g.cents>0)
  const recipients = await all(c,'SELECT donor_id FROM cf_appeal_recipients WHERE appeal_id=?',r.appeal_id)
  const responding = new Set(positive.map(g=>g.donor))
  const responded = recipients.filter(d=>responding.has(d.donor_id)).length
  const dollarsCents = entries.reduce((n,e)=>n+Number(e.amount_cents),0)
  const outcomes = await all(c,"SELECT remote_status FROM cf_communications WHERE source_kind='appeal' AND source_id=?",r.appeal_id)
  const pieces = r.channel==='mail' ? await all(c,'SELECT id,response_code,name FROM cf_appeal_pieces WHERE appeal_id=? AND response_code IS NOT NULL ORDER BY name,id',r.appeal_id) : []
  const pieceResults=pieces.map(p=>{
   const lines=entries.filter(e=>String(e.response_code).toLowerCase()===String(p.response_code).toLowerCase()),balances=new Map<string,number>()
   for(const e of lines)balances.set(e.gift_id,(balances.get(e.gift_id)??0)+Number(e.amount_cents))
   const gifts=[...balances.values()].filter(n=>n>0).length
   return {pieceId:p.id,name:p.name,code:p.response_code,responded:gifts>0,gifts,dollarsCents:lines.reduce((sum,e)=>sum+Number(e.amount_cents),0)}
  })
  const pieceCount=r.channel==='mail'?(JSON.parse(r.segment).pieceCount??pieces.length):null
  const pieceCodes=await all(c,'SELECT code FROM cf_appeal_codes WHERE mail_appeal_id=?',r.appeal_id)
  const respondingCodes=new Set(positive.map(g=>g.code.toLowerCase()))
  const respondedPieces=pieceCodes.filter(p=>respondingCodes.has(p.code.toLowerCase())).length
  const delivered = r.channel==='mail' ? null : outcomes.filter(o=>o.remote_status==='delivered').length
  return {pieceCount,respondedPieces:pieceCount===null?null:respondedPieces,pieceResponseRate:pieceCount?respondedPieces/pieceCount:null,pieces:pieceResults,id:r.appeal_id,name:r.name,channel:r.channel,code:r.code,recipients:recipients.length,
   delivered,deliveryUnknown:r.channel==='mail'?recipients.length:recipients.length-outcomes.filter(o=>['delivered','bounced','rejected','failed'].includes(o.remote_status)).length,
   opened:null,clicked:null,responded,responseRate:recipients.length?responded/recipients.length:0,
   gifts:positive.length,dollarsCents,averageGiftCents:positive.length?Math.round(dollarsCents/positive.length):null,
   costCents:r.cost_cents,returnCents:dollarsCents-r.cost_cents,returnRatio:r.cost_cents?(dollarsCents-r.cost_cents)/r.cost_cents:null}
 }
 const current = await one(c,'SELECT r.*,a.name,a.channel,a.segment,a.prepared_at FROM cf_appeal_runs r JOIN cf_appeals a ON a.id=r.appeal_id WHERE r.appeal_id=?',appealId)
 const earlier = await all(c,`SELECT r.*,a.name,a.channel,a.segment FROM cf_appeal_runs r JOIN cf_appeals a ON a.id=r.appeal_id
 WHERE a.prepared_at<? OR (a.prepared_at=? AND a.id<?) ORDER BY a.prepared_at DESC,a.id DESC`,current!.prepared_at,current!.prepared_at,appealId)
 return {bound:true as const,...await summarize(current!),comparison:await Promise.all(earlier.map(summarize))}
}

const sendEvidence = "m.remote_status IN ('sent','delivered','bounced')"
// Each original send has a unique message key. The frozen recipient count still
// applies if current donor IDs change during a merge.
const completedByProvider = `EXISTS(SELECT COUNT(*) FROM cf_communications m
 WHERE m.source_kind='appeal' AND m.source_id=a.id
  AND m.message_key>='appeal:'||a.id||':' AND m.message_key<'appeal:'||a.id||';'
 HAVING COUNT(*)=a.recipients AND SUM(CASE WHEN ${sendEvidence} THEN 1 ELSE 0 END)>0
  AND SUM(CASE WHEN ${sendEvidence}
   OR m.remote_status IN ('not_sent','suppressed','unsubscribe','unsubscribed','complaint')
   OR m.status IN ('suppressed','rejected') THEN 1 ELSE 0 END)=a.recipients)`
const providerRun = "a.channel='email' AND a.status IN ('approved','exported')"
const savedCompletion = `EXISTS(SELECT 1 FROM cf_events e
 WHERE e.subject_kind='appeal' AND e.subject_id=a.id AND e.action='appeal.providerCompletionRetained')`
const completed = `(a.status='sent' OR (${providerRun} AND (${savedCompletion} OR ${completedByProvider})))`

/** Keep the run-level fact in the erasure transaction before its messages disappear. */
export function retainAppealCompletion(c: Context, donorId: string) {
 return sql(`INSERT INTO cf_events(at,actor_id,actor_name,actor_role,action,subject_kind,subject_id,detail)
  SELECT ?,?,?,?,'appeal.providerCompletionRetained','appeal',a.id,'{}'
  FROM cf_appeals a JOIN cf_appeal_runs r ON r.appeal_id=a.id
  WHERE a.id IN (SELECT source_id FROM cf_communications WHERE donor_id=? AND source_kind='appeal')
   AND ${providerRun} AND NOT ${savedCompletion} AND ${completedByProvider}`,
 c.now,c.actor.id,c.actor.name,c.actor.role,donorId)
}

export async function hasAppealCloseout(c: Context, appealId: string) {
 return manager(c.actor) && Boolean(await one(c,`SELECT 1 FROM cf_appeals a
  JOIN cf_appeal_runs r ON r.appeal_id=a.id WHERE a.id=? AND ${completed}`,appealId))
}

type CloseoutRun = { id: string; name: string; code: string; prepared_at: string; cost_cents: number }
type AccountingMatch = {
 provider: 'Pantry' | 'QuickBooks Online'; source: 'batch' | 'payout'; source_id: string
 external_id: string; adjustment_id: string | null
}
type CloseoutLine = {
 appeal_id: string; id: string; gift_id: string; donor_id: string; donor_name: string | null
 fund: string; received_on: string; amount_cents: string; postings: string
}

async function closeoutLines(c: Context, earlierId: string, currentId: string) {
 return all<CloseoutLine>(c,`WITH entries AS (
  SELECT r.appeal_id,l.id,l.gift_id,l.donor_id,l.source,l.fund,l.received_on,l.amount_cents,l.position
  ${attributedLedger} JOIN cf_appeal_runs r ON ${runBinding} WHERE r.appeal_id IN (?,?)
 ), payments AS (
  SELECT p.id AS payment_id,s.id,x.payout_id,0 AS is_adjustment
  FROM (SELECT DISTINCT id FROM entries WHERE id=gift_id AND source<>'stripe-adjustment') s
  JOIN cf_payment_entries p ON p.gift_id=s.id AND p.kind='charge'
  JOIN cf_payout_entries x ON x.entry_id=p.id
  UNION ALL
  SELECT s.id,s.id,x.payout_id,1
  FROM (SELECT DISTINCT id FROM entries WHERE source='stripe-adjustment') s
  JOIN cf_payment_entries p ON p.id=s.id
  JOIN cf_payout_entries x ON x.entry_id=p.id
 ), batches AS (
  SELECT DISTINCT s.id,b.batch_id
  FROM entries s JOIN cf_batch_entries b ON b.gift_id=s.id WHERE s.id=s.gift_id
 ), matches AS (
  SELECT b.id,'Pantry' AS provider,'batch' AS source,b.batch_id AS source_id,o.external_id,NULL AS adjustment_id
  FROM batches b JOIN cf_batch_postings o ON o.batch_id=b.batch_id AND o.state='posted'
  UNION ALL
  SELECT b.id,'QuickBooks Online','batch',b.batch_id,o.external_id,NULL
  FROM batches b JOIN cf_qbo_postings o ON o.kind='batch' AND o.source_id=b.batch_id AND o.state='posted'
  UNION ALL
  SELECT p.id,'Pantry','payout',p.payout_id,o.external_id,NULL
  FROM payments p JOIN cf_payout_postings o ON o.payout_id=p.payout_id AND o.state='posted'
  UNION ALL
  SELECT p.id,'QuickBooks Online','payout',p.payout_id,o.external_id,CASE WHEN p.is_adjustment THEN p.payment_id END
  FROM payments p JOIN cf_qbo_postings o ON o.state='posted'
   AND ((NOT p.is_adjustment AND o.kind='payout' AND o.source_id=p.payout_id)
    OR (p.is_adjustment AND o.kind='adjustment' AND o.source_id=p.payment_id))
 )
 SELECT s.appeal_id,s.id,s.gift_id,s.donor_id,s.fund,s.received_on,CAST(s.amount_cents AS TEXT) AS amount_cents,d.name AS donor_name,
  (SELECT json_group_array(json_object('provider',provider,'source',source,'source_id',source_id,'external_id',external_id,'adjustment_id',adjustment_id))
   FROM (SELECT DISTINCT provider,source,source_id,external_id,adjustment_id FROM matches
    WHERE id=s.id AND external_id IS NOT NULL ORDER BY provider,source,source_id,external_id)) AS postings
 FROM entries s LEFT JOIN cf_donors d ON d.id=s.donor_id AND d.erased_at IS NULL
 ORDER BY s.fund,s.received_on,s.id,s.position`,earlierId,currentId)
}

export async function appealCloseout(c: Context, appealId: string, earlierId: string | null) {
 if (!manager(c.actor)) fail('manager_required','Only the owner or an admin reads appeal closeouts.',403)
 const runs = await all<CloseoutRun>(c,`SELECT a.id,a.name,a.prepared_at,r.code,r.cost_cents
  FROM cf_appeals a JOIN cf_appeal_runs r ON r.appeal_id=a.id
  JOIN cf_appeals current ON current.id=?
  WHERE (a.prepared_at,a.id)<=(current.prepared_at,current.id) AND ${completed}
  ORDER BY a.prepared_at DESC,a.id DESC`,appealId)
 const [current,...choices] = runs
 if (current?.id !== appealId) fail('NOT_FOUND','Choose an appeal with a response code and a completed send.',404)
 const earlier = earlierId === null ? choices[0] : choices.find(run => run.id === earlierId)
 if (!earlier && earlierId !== null) fail('INPUT','Choose an earlier completed appeal from the list.',400)
 if (!earlier) return { current, choices, comparison: null }

 const lines = await closeoutLines(c,earlier.id,current.id)
 const funds = new Map<string,{ earlier: bigint; current: bigint; entries: (Omit<CloseoutLine,'postings'> & { run: CloseoutRun; matches: AccountingMatch[] })[] }>()
 const donors = new Map<string,{ id: string; name: string; earlier: bigint; current: bigint }>()
 const totals = { earlier: 0n, current: 0n }
 for (const line of lines) {
  const { postings, ...entry } = line
  const period = line.appeal_id === earlier.id ? 'earlier' : 'current'
  const cents = BigInt(line.amount_cents)
  totals[period] += cents
  const fund = funds.get(line.fund) ?? { earlier: 0n, current: 0n, entries: [] }
  fund[period] += cents
  fund.entries.push({ ...entry, run: period === 'earlier' ? earlier : current, matches: JSON.parse(postings) })
  funds.set(line.fund,fund)
  if (line.donor_name !== null) {
   const donor = donors.get(line.donor_id) ?? { id: line.donor_id, name: line.donor_name, earlier: 0n, current: 0n }
   donor[period] += cents
   donors.set(line.donor_id,donor)
  }
 }
 const priorDonors = [...donors.values()].filter(donor => donor.earlier > 0n)
  .sort((a,b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
 const renewed = priorDonors.filter(donor => donor.current > 0n)
 const lapsed = priorDonors.filter(donor => donor.current <= 0n)
 return { current, choices, comparison: { earlier, totals, renewed, lapsed,
  funds: [...funds.entries()].sort(([a],[b]) => a.localeCompare(b)) } }
}
