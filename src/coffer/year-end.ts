import { receiptNumber } from './receipt-format'
import { recipientMergeFields, renderTemplate } from './template-fields'
import { letterRecipient } from './organizations'
import { withReceiptBenefits } from './receipt-rules'
import { receiptFundLabels } from './gift-splits'
import { all, choice, commit, event, fail, guard, id, integer, newId, one, sql, today, type Context, type Row, type Stmt } from './db'
import { letterHash } from './acknowledgements'
import { tributeReceiptText } from './gift-depth'
import { amount } from './money'
import { usd } from './money'
import { goodsStatement, longDate, settings, type Settings } from './settings'
import { settingsUse, templateFor, templateRevision, templatesUnchanged, templateUse } from './letter-templates'

const BATCH_RECIPIENTS = 32
// Household rendering reads and checks the whole household ledger.
const BATCH_HOUSEHOLDS = 8
const STATEMENT_EXISTS = 'A selected recipient already has a statement for this year. Open its batch, or discard it before preparing again.'
const annualProgressGuard = (year: number, lastTick: string | null) => guard(
 `COALESCE((SELECT last_tick FROM cf_annual_preparations WHERE year=? AND complete=0),'')=?
 AND NOT EXISTS(SELECT 1 FROM cf_annual_preparations WHERE year=? AND complete=1)`,
 'ANNUAL_ADVANCED', 'Another January statement batch already advanced this run.', year, lastTick??'', year,
)
const GIFTS = `g.net_cents>0 AND g.kind='gift' AND NOT EXISTS(SELECT 1 FROM cf_contribution_types t WHERE t.gift_id=g.id AND t.kind='daf') AND g.received_on>=? AND g.received_on<=?
 AND d.erased_at IS NULL AND (? IS NULL OR d.id=?)
 AND NOT EXISTS(SELECT 1 FROM cf_gifts r WHERE r.reverses=g.id)`
const ELIGIBLE = `${GIFTS} AND d.constituent_status='active'`

/** One letter per donor: each gift listed once, the totals, and the charity's goods wording. */
export function annualLetter(s: Settings, donor: Row, gifts: Row[], year: number, day: string, template: Row | null) {
 const total = gifts.reduce((n, g) => n + g.amount_cents, 0)
 const goods = gifts.reduce((n, g) => n + g.goods_cents, 0)
 const deductibleTotal=gifts.reduce((n,g)=>n+(g.contribution_type==='qcd'?0:g.amount_cents-g.goods_cents),0)
 const provided = gifts.filter(g => g.goods === 'provided' || g.receipt_statement)
 const items = gifts.map((g, i) => [
  `${i + 1}. ${longDate(g.received_on)} · ${g.donor_name ? `${g.donor_name} · ` : ''}${g.receipt_fund ?? g.fund} · ${usd(g.amount_cents)} · goods or services: ${g.receipt_statement ? g.receipt_statement : g.goods === 'provided' ? `${g.goods_description} (${usd(g.goods_cents)})` : 'none'}${g.contribution_type==='qcd'?` · IRA distribution via ${g.qcd_custodian}; excluded from deductible portion`:` · deductible ${usd(g.amount_cents - g.goods_cents)}`}`,
  ...(g.tribute ? [`   ${tributeReceiptText(g.tribute)}`] : []),
 ].join('\n'))
 // A mixed year states each gift's own wording; it never inherits the no-goods sentence.
 const wording = provided.length
  ? [...provided.map(g => `For your gift of ${usd(g.amount_cents)} on ${longDate(g.received_on)}: ${goodsStatement(s, g)}`), ...(provided.length < gifts.length ? [`For each other gift listed: ${s.none_statement}`] : [])]
  : [s.none_statement]
 if (template) {
  // RCPT-007: a reviewed year-end template places the same itemized facts in the charity's own words.
  const fields = { ...recipientMergeFields(donor), date: longDate(day), donor_name: donor.letter_salutation??donor.name, year: String(year), gift_list: items.join('\n'), total: usd(total), goods_total: usd(goods), deductible_total: usd(deductibleTotal), goods_statement: wording.join('\n'), organization: s.organisation, ein: s.ein }
  return { ...renderTemplate(template as { subject: string; body: string }, fields), amount_cents: total, ...templateUse(template, s) }
 }
 return {
  ...settingsUse(s), merge_blanks: '[]',
  subject: `${year} annual giving statement — ${s.organisation}`,
  body: [
   longDate(day), '', `Dear ${donor.letter_salutation??donor.name},`, '',
   `Thank you for supporting ${s.organisation} in ${year}. For your tax records, this statement lists each gift you made from January 1 through December 31, ${year}.`, '',
   ...items, '',
   `Total gifts: ${usd(total)}`,
   `Total non-exempt goods or services value: ${usd(goods)}`,
   `Total deductible portion: ${usd(deductibleTotal)}`, '',
   ...wording, '',
   'With thanks,', s.organisation, ...(s.ein ? [`EIN ${s.ein}`] : []),
  ].join('\n'),
  amount_cents: total,
 }
}

/** Freeze one annual letter per donor in the normal human approval workflow. */
export async function prepareStatements(c: Context, p: Row, internal: { original?: Row; scheduled?: { lastTick: string | null; start: Stmt[] } } = {}): Promise<Row> {
 const { original, scheduled } = internal
 const s = await settings(c), day = today(s.timezone, new Date(c.now))
 const year = integer(typeof p.year === 'string' ? Number(p.year) : p.year, 'Statement year', 1900, Number(day.slice(0, 4)))
 const donorId = p.donorId === undefined || p.donorId === null || p.donorId === '' ? null : id(p.donorId, 'Donor')
 const householdId = p.householdId === undefined || p.householdId === null || p.householdId === '' ? null : id(p.householdId, 'Household')
 if (householdId) {
  if (donorId) fail('INPUT', 'Choose a donor or a household for this statement, not both.', 400)
  return (await import('./household-statements')).prepareHouseholdStatement(c, year, householdId,undefined,{emailType:p.emailType||undefined,addressType:p.addressType||undefined,interactionId:p.interactionId||undefined})
 }
 if (!s.reviewed_at || !s.organisation || !s.ein) fail('SETTINGS_UNREVIEWED', 'A person must review and save the organization name and letter wording in Settings before letters are prepared.')
 const basis=choice(p.onePiecePer??(donorId?'constituent':'household'),['household','constituent','gift'] as const,'one piece per')
 // A household can have giving history solely under a deceased member. The
 // household naming review and delivery checks still apply before freezing it.
 const survivorRecipient = basis==='household' ? `d.constituent_status='deceased' AND EXISTS(
  SELECT 1 FROM cf_donors survivor WHERE survivor.household_id=d.household_id
  AND survivor.erased_at IS NULL AND survivor.constituent_status='active'
  AND NOT EXISTS(SELECT 1 FROM cf_donor_merges WHERE donor_id=survivor.id))` : '0'
 // January can prepare the reviewed subjects while another donor or
 // household waits for benefit facts. A held subject's statement is never
 // truncated: every eligible gift is included when a person resolves the hold.
 const benefitsReviewed=`NOT EXISTS(SELECT 1 FROM cf_gift_balances held JOIN cf_donors person ON person.id=held.donor_id
  WHERE (person.id=d.id OR (d.household_id IS NOT NULL AND person.household_id=d.household_id)) AND person.erased_at IS NULL
  AND held.kind='gift' AND held.net_cents>0 AND substr(held.received_on,1,4)='${year}'
  AND (held.goods='unknown' OR held.goods_cents>held.net_cents)
  AND NOT EXISTS(SELECT 1 FROM cf_contribution_types typed WHERE typed.gift_id=held.id AND typed.kind='daf')
  AND NOT EXISTS(SELECT 1 FROM cf_gifts reversed WHERE reversed.reverses=held.id))`
 const postage=p.postagePerPiece?amount(p,'postagePerPiece','Postage per piece',{allowZero:true}):null
 const delivery = {emailType:p.emailType||undefined,addressType:p.addressType||undefined,interactionId:p.interactionId||undefined}
 const scope = [`${year}-01-01`, `${year}-12-31`, donorId, donorId]
 const group = basis==='household' ? 'd.household_id' : 'NULL'
 const recipient = basis==='household' ? 'COALESCE(d.household_id,d.id)' : 'd.id'
 const eligible = `(d.constituent_status='active' OR (${survivorRecipient}))
  AND EXISTS(SELECT 1 FROM cf_gift_balances g WHERE g.donor_id=d.id AND ${GIFTS})`
 const namesReviewed = 'NOT EXISTS(SELECT 1 FROM cf_households h WHERE h.id=d.household_id AND h.survivor_review=1)'
 const reviewed = scheduled ? `AND ${benefitsReviewed} AND ${namesReviewed}` : ''
 // A discarded scheduled copy stays handled for automation. Staff may deliberately
 // prepare a replacement. The existing document history makes the queue resumable.
 // Match the hard-credit donors frozen in each household piece even after they move.
 const coversDonor = (donor: string) => `(a.donor_id=${donor} OR (a.household_id IS NOT NULL
  AND EXISTS(SELECT 1 FROM json_each(a.statement_gifts) gift WHERE json_extract(gift.value,'$.donor_id')=${donor})))`
 const pending = `NOT EXISTS(SELECT 1 FROM cf_acks a JOIN cf_ack_batches b ON b.id=a.batch_id
  WHERE b.kind='statement' AND b.statement_year=${year} AND (b.status<>'discarded'${scheduled?" OR b.prepared_by_id='coffer-automation:statements'":''})
  AND (${coversDonor('d.id')}
   ${basis==='household'?`OR a.household_id=d.household_id
    OR EXISTS(SELECT 1 FROM cf_donors member WHERE member.household_id=d.household_id AND ${coversDonor('member.id')})`:''}))`
 const queue = `FROM cf_donors d WHERE ${eligible} ${reviewed} ${donorId?'':`AND ${pending}`}`
 const noMoreRecipients = (ids: string[]) => guard(`NOT EXISTS(SELECT 1 ${queue}
  AND ${recipient} NOT IN (SELECT value FROM json_each(?)))`,
  'GIFTS_CHANGED','Statement eligibility changed while preparing. Prepare again.',...scope,JSON.stringify(ids))

 const recipients = await all<{id:string;household_id:string|null}>(c, `SELECT ${recipient} AS id,${group} AS household_id
  ${queue} GROUP BY ${recipient} ORDER BY ${recipient} LIMIT ${BATCH_RECIPIENTS + 1}`, ...scope)
 let householdsInPage = 0
 const nextHousehold = recipients.findIndex(r => r.household_id && ++householdsInPage > BATCH_HOUSEHOLDS)
 const page = recipients.slice(0, nextHousehold < 0 ? BATCH_RECIPIENTS : nextHousehold)
 const hasMore = page.length < recipients.length
 // Inactive and deceased constituents get no statement; they are counted under that reason.
 const held = await all(c, `SELECT d.constituent_status AS status,count(DISTINCT d.id) AS n FROM cf_gift_balances g JOIN cf_donors d ON d.id=g.donor_id
  WHERE ${GIFTS} AND d.constituent_status<>'active' AND NOT (${survivorRecipient}) GROUP BY d.constituent_status`, ...scope)
 const excluded = Object.fromEntries(held.map(r => [r.status, r.n]))
 if(scheduled){
  const holds=await one(c,`SELECT
   count(DISTINCT CASE WHEN NOT (${benefitsReviewed}) THEN ${recipient} END) AS goods,
   count(DISTINCT CASE WHEN NOT (${namesReviewed}) THEN ${recipient} END) AS names
   FROM cf_donors d WHERE ${eligible}`,...scope)
  if(holds?.goods)excluded['goods review statements']=holds.goods
  if(holds?.names)excluded['household name review statements']=holds.names
 }
 if (!page.length) {
  if (scheduled?.lastTick) {
   await commit(c, [
    annualProgressGuard(year, scheduled.lastTick), noMoreRecipients([]),
    sql('UPDATE cf_annual_preparations SET complete=1,last_tick=? WHERE year=?',c.now,year),
   ])
   return {excluded,hasMore:false}
  }
  if (!scheduled && !donorId && await one(c, `SELECT 1 FROM cf_donors d WHERE ${eligible} LIMIT 1`, ...scope))
   fail('STATEMENT_EXISTS', STATEMENT_EXISTS)
  fail('NOTHING_DUE', 'No unreversed gifts from active constituents were found for this calendar year and donor selection.', 409, { excluded })
 }
 const householdIds = page.flatMap(r => r.household_id ? [r.household_id] : [])
 const donorIds = JSON.stringify(page.filter(r => !r.household_id).map(r => r.id))
 const donors = await all(c, 'SELECT * FROM cf_donors WHERE id IN (SELECT value FROM json_each(?)) ORDER BY lower(name),id', donorIds)
 const gifts = await all(c, `SELECT g.id,g.version,g.donor_id,g.received_on,g.net_cents AS amount_cents,g.fund,g.goods,g.goods_cents,g.goods_description
  FROM cf_gift_balances g JOIN cf_donors d ON d.id=g.donor_id
  WHERE ${ELIGIBLE} AND d.id IN (SELECT value FROM json_each(?)) ORDER BY g.received_on,g.id`, ...scope, donorIds)
 if (gifts.some(g => g.goods_cents > g.amount_cents)) fail('GOODS_REVIEW', 'A benefit value exceeds the remaining contribution. Review the financial correction before preparing a statement.')
 if (gifts.some(g => g.goods === 'unknown')) fail('GOODS_UNKNOWN', 'A gift in this year still needs its goods or services answer. Open the donor’s gift history, record that answer, then prepare the statement again.')
 const tributes = new Map((await all(c, 'SELECT * FROM cf_gift_tributes WHERE gift_id IN (SELECT value FROM json_each(?))', JSON.stringify(gifts.map(g=>g.id)))).map(t=>[t.gift_id,t]))
 await withReceiptBenefits(c, gifts)
 await receiptFundLabels(c,gifts)
 for (const gift of gifts) gift.tribute = tributes.get(gift.id) ?? null
 const batchId = newId(), template = await templateFor(c, 'year_end'), revision = await templateRevision(c)
 for(let i=0;i<donors.length;i++)donors[i]=await letterRecipient(c,donors[i],delivery)
 let letters:Row[] = donors.map((d, position) => {
  const selected = gifts.filter(g => g.donor_id === d.id)
  if (!selected.length) fail('GIFTS_CHANGED', 'Gifts changed while preparing the statements. Prepare again.')
  return {
   id: newId(), batch_id: batchId, position, gift_id: selected[0].id, donor_id: d.id,
   recipient_name: d.letter_name, recipient_email: d.email, address: d.letter_address,
   ...annualLetter(s, d, selected, year, day, template), received_on: `${year}-12-31`,
   statement_gifts: JSON.stringify(selected),
  }
 })
 const householdChecks:Stmt[]=[]
 if(basis==='gift')letters=gifts.map((gift,position)=>{
  const donor=donors.find(d=>d.id===gift.donor_id)!,rendered=annualLetter(s,donor,[gift],year,day,template)
  return {id:newId(),batch_id:batchId,position,gift_id:gift.id,donor_id:donor.id,recipient_name:donor.letter_name,recipient_email:donor.email,address:donor.letter_address,...rendered,body:'Gift statement — one piece per gift. This piece covers only the gift listed below.\n\n'+rendered.body,received_on:`${year}-12-31`,statement_gifts:JSON.stringify([gift])}
 })
 if(householdIds.length){
  const {householdStatementPlan}=await import('./household-statements')
  for(const householdId of householdIds){
   const plan=await householdStatementPlan(c,year,householdId,undefined,{...delivery,batchId,position:letters.length})
   letters.push(plan.letter);householdChecks.push(...plan.checks)
  }
 }
 letters=letters.map((l,position)=>({...l,position,...(original?{replaces_id:original.id,body:`Corrected statement replacing ${receiptNumber(original)}.\nWhat changed: ${original.void_reason}. Original total ${usd(original.amount_cents)}; current total ${usd(l.amount_cents)}. Use this corrected statement in place of the original.\n\n${l.body}`}:{})}))
 const total = letters.reduce((n, l) => n + l.amount_cents, 0), hash = await letterHash(s.version, letters)
 const snapshots = JSON.stringify(gifts.map(g => ({ ...g, donor_version: donors.find(d => d.id === g.donor_id)!.version })))
 const continuation = !scheduled && hasMore ? {year, onePiecePer:basis, postagePerPiece:p.postagePerPiece, ...delivery} : undefined
 await commit(c, [
  ...(scheduled ? [
   annualProgressGuard(year, scheduled.lastTick),
   ...scheduled.start,
   ...(!hasMore ? [noMoreRecipients(page.map(r=>r.id))] : []),
   sql(`INSERT INTO cf_annual_preparations(year,batch_id,prepared_at,last_tick,complete) VALUES(?,?,?,?,?)
    ON CONFLICT(year) DO UPDATE SET last_tick=excluded.last_tick,complete=excluded.complete`,
    year,batchId,c.now,c.now,hasMore?0:1),
  ] : []),
  ...householdChecks,
  ...(basis==='household' ? [guard(`NOT EXISTS(SELECT 1 FROM cf_donors WHERE household_id IS NOT NULL
   AND id IN (SELECT value FROM json_each(?)))`, 'HOUSEHOLD_CHANGED', 'A recipient joined a household while preparing. Prepare again.',donorIds)] : []),
  ...(!donorId ? [guard(`NOT EXISTS(SELECT 1 FROM cf_donors d WHERE
   ${recipient} IN (SELECT value FROM json_each(?)) AND NOT (${pending}))`, 'STATEMENT_EXISTS', STATEMENT_EXISTS,
   JSON.stringify(page.map(r=>r.id)))] : []),
  ...(original ? [guard('EXISTS(SELECT 1 FROM cf_acks WHERE id=? AND void_reason IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM cf_acks WHERE replaces_id=?)','RECEIPT_CHANGED','This statement already has a replacement. Open its batch.',original.id,original.id)] : []),
  guard("NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE COALESCE((SELECT version FROM cf_gift_tributes WHERE gift_id=json_extract(j.value,'$.giftId')),0)<>json_extract(j.value,'$.version'))", 'TRIBUTE_CHANGED', 'A tribute changed while preparing. Prepare the statements again.', JSON.stringify(gifts.map(g=>({giftId:g.id,version:tributes.get(g.id)?.version??0})))),
  guard('EXISTS(SELECT 1 FROM cf_settings WHERE id=1 AND version=?)', 'SETTINGS_CHANGED', 'Letter settings changed while preparing. Prepare again.', s.version), templatesUnchanged(revision),
  // Keep completeness and exact-row checks separate: expanding the balance
  // views inside one nested predicate exceeds D1's expression-depth limit.
  guard(`(SELECT count(*) FROM cf_gift_balances g JOIN cf_donors d ON d.id=g.donor_id WHERE ${ELIGIBLE} AND d.id IN (SELECT value FROM json_each(?)))=?`,
   'GIFTS_CHANGED','The gift selection changed while preparing. Prepare again.',...scope,donorIds,gifts.length),
  guard(`NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(
    SELECT 1 FROM cf_gift_balances g JOIN cf_donors d ON d.id=g.donor_id
    WHERE ${ELIGIBLE} AND g.id=json_extract(j.value,'$.id')
     AND g.version=json_extract(j.value,'$.version') AND g.donor_id=json_extract(j.value,'$.donor_id')
     AND g.received_on=json_extract(j.value,'$.received_on') AND g.net_cents=json_extract(j.value,'$.amount_cents')
     AND g.fund=json_extract(j.value,'$.fund') AND g.goods=json_extract(j.value,'$.goods')
     AND g.goods_cents=json_extract(j.value,'$.goods_cents') AND g.goods_description IS json_extract(j.value,'$.goods_description')
     AND d.version=json_extract(j.value,'$.donor_version')))`,
   'GIFTS_CHANGED','Gifts or donor details changed while preparing the statements. Prepare again.',snapshots,...scope),
  guard(`NOT EXISTS(SELECT 1 FROM cf_acks a JOIN cf_ack_batches b ON b.id=a.batch_id
   WHERE b.kind='statement' AND b.statement_year=? AND b.status<>'discarded'
    AND EXISTS(SELECT 1 FROM json_each(?) d WHERE ${coversDonor('d.value')}) AND (? IS NULL OR a.void_reason IS NULL))`,
  'STATEMENT_EXISTS', STATEMENT_EXISTS, year, donorIds, original?.id??null),
  sql(`INSERT INTO cf_ack_batches(id,version,status,content_hash,letters,total_cents,settings_version,prepared_by_id,prepared_by_name,prepared_by_role,prepared_at,kind,statement_year,one_piece_per,postage_per_piece_cents)
   VALUES(?,1,'prepared',?,?,?,?,?,?,?,?,'statement',?,?,?)`, batchId, hash, letters.length, total, s.version, c.actor.id, c.actor.name, c.actor.role, c.now, year,basis,postage),
  sql(`INSERT INTO cf_acks(id,batch_id,position,gift_id,donor_id,live,recipient_name,recipient_email,address,subject,body,amount_cents,received_on,statement_gifts,template_kind,template_id,template_version,merge_blanks,household_id,household_version,household_snapshot,replaces_id)
   SELECT json_extract(value,'$.id'),json_extract(value,'$.batch_id'),json_extract(value,'$.position'),json_extract(value,'$.gift_id'),json_extract(value,'$.donor_id'),0,
    json_extract(value,'$.recipient_name'),json_extract(value,'$.recipient_email'),json_extract(value,'$.address'),json_extract(value,'$.subject'),json_extract(value,'$.body'),
    json_extract(value,'$.amount_cents'),json_extract(value,'$.received_on'),json_extract(value,'$.statement_gifts'),
    json_extract(value,'$.template_kind'),json_extract(value,'$.template_id'),json_extract(value,'$.template_version'),json_extract(value,'$.merge_blanks'),json_extract(value,'$.household_id'),json_extract(value,'$.household_version'),json_extract(value,'$.household_snapshot'),json_extract(value,'$.replaces_id') FROM json_each(?)`, JSON.stringify(letters)),
  event(c, original?'ack.correct':'ack.prepareStatements', 'acknowledgements', batchId, null, { year, letters: letters.length, totalCents: total,excluded,...(continuation?{continuation}:{}),...(original?{originalLetterId:original.id,letterId:letters[0].id}:{}) }),
 ])
 return { id: batchId, version: 1, hasMore, letters: letters.length, totalCents: total, contentHash: hash, excluded,onePiecePer:basis,pieceCount:letters.length,estimatedPostageCents:postage===null?null:postage*letters.length,...(original?{replacesId:original.id}:{}) }
}
