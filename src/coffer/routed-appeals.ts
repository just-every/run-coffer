import { mailEligibility, mailPassCutoff } from './addresses/mail'
import { postalAddress } from './addresses/state'
import { manager } from './auth'
import { communicationReasons } from './communications/preference-rules'
import { csv } from './csv'
import { all, choice, commit, date, event, fail, guard, id, one, newId, sha256, sql, text, today, type Context, type Row, type Stmt } from './db'
import { mailContactRows } from './mail-contacts'
import { settings } from './settings'
import { prepareSolicitationRun, solicitationAskStatements, solicitationReasons, solicitationRunGuards } from './solicitation'

export const routedChannels = ['email', 'mail', 'phone'] as const
type Channel = typeof routedChannels[number]
const runKind = 'routed-appeal'
const runId = (appealId: string, channel: Channel) => appealId + ':' + channel
const maxDonors = 20000
const stale = 'Giving, contact, consent or permission details changed. Prepare a new preview before releasing this appeal.'

type RoutedAppeal = {
 id: string
 name: string
 call_before: string
 content_hash: string
 prepared_at: string
 prepared_by_name: string
 approved_at: string | null
 approved_by_name: string | null
 postal_pass_id: string | null
}
type NonContactReason = 'no positive gift' | 'inactive' | 'deceased'
type Destination = { value: string; address?: ReturnType<typeof postalAddress> }
type RoutedDonor = { id: string; name: string; lastGift: string; askCents: number; destination: Destination }
type Exclusion = { id: string; name: string; reason: NonContactReason | Record<Channel, string> }

// This data also serves as an optimistic guard inside the release transaction.
// Changes to *any* of the reviewed consent answers require a new preview.
const donorQuery = `
 SELECT d.id,d.name,d.constituent_kind,d.constituent_status,d.email,d.phone,
  d.address_line1,d.address_line2,d.city,d.region,d.postal_code,d.country,
  g.received_on AS last_gift,g.net_cents AS ask_cents,
  e.status AS email_consent,m.status AS mail_consent,p.status AS phone_consent,
  json_array(d.id,d.version,d.constituent_status,g.id,g.received_on,g.net_cents,e.id,m.id,p.id,s.version,
   (SELECT SUM(r.version) FROM cf_solicitation r WHERE r.donor_id=d.id OR r.donor_id IN
    (SELECT donor_id FROM cf_donor_merges WHERE into_id=d.id)),
   (SELECT json_group_array(json_array(cp.id,cp.version) ORDER BY cp.id)
    FROM cf_contact_points cp WHERE cp.donor_id=d.id AND cp.active=1)) AS stamp
 FROM cf_donors d
 LEFT JOIN cf_gift_balances g ON g.id=(SELECT last.id FROM cf_gift_balances last
  WHERE last.donor_id=d.id AND last.received_on<=? AND last.net_cents>0
  ORDER BY last.received_on DESC,last.created_at DESC,last.id DESC LIMIT 1)
 LEFT JOIN cf_consents e ON e.id=(SELECT MAX(id) FROM cf_consents WHERE donor_id=d.id AND channel='email')
 LEFT JOIN cf_consents m ON m.id=(SELECT MAX(id) FROM cf_consents WHERE donor_id=d.id AND channel='mail')
 LEFT JOIN cf_consents p ON p.id=(SELECT MAX(id) FROM cf_consents WHERE donor_id=d.id AND channel='phone')
 LEFT JOIN cf_address_checks s ON s.donor_id=d.id
 WHERE d.erased_at IS NULL AND NOT EXISTS(SELECT 1 FROM cf_donor_merges WHERE donor_id=d.id)`

function reviewGuards(donors: Row[], day: string): Stmt[] {
 const checks: Stmt[] = []
 // Keep each bound snapshot small, and cover the gaps between donors so
 // inserts, erasures and merges cannot change the reviewed population.
 let after: string | null = null
 for (let offset = 0; offset < Math.max(1, donors.length); offset += 500) {
  const group = donors.slice(offset,offset + 500)
  const through = offset + 500 < donors.length ? group.at(-1)!.id : null
  const lower = after ? 'AND d.id>?' : ''
  const upper = through ? 'AND d.id<=?' : ''
  const bounds = [after,through].filter(bound => bound !== null)
  checks.push(guard(`(WITH reviewed AS (${donorQuery} ${lower} ${upper})
   SELECT json_group_array(json(stamp) ORDER BY id) FROM reviewed)=?`,
   'ROUTED_APPEAL_CHANGED',stale,day,...bounds,'[' + group.map(d => d.stamp).join(',') + ']'))
  after = through
 }
 return checks
}

const validPostalPass = `
 FROM cf_ncoa_runs r JOIN cf_address_processing p ON p.id=1 AND p.enabled=1 AND p.version=r.connection_version
 WHERE r.state='completed' AND r.address_type='' AND r.consumed_appeal_id IS NULL
 AND (r.consumed_routed_appeal_id IS NULL OR r.consumed_routed_appeal_id=?) AND r.completed_at BETWEEN ? AND ?`

function requireManager(c: Context) {
 if (!manager(c.actor)) fail('FORBIDDEN','Only an owner or admin manages routed appeals.',403)
}

export async function routedAppeals(c: Context) {
 requireManager(c)
 return all<RoutedAppeal>(c,'SELECT * FROM cf_routed_appeals ORDER BY prepared_at DESC,id DESC LIMIT 100')
}

export function callPriorityDate(day: string) {
 const year = Number(day.slice(0,4)) - 1
 const month = Number(day.slice(5,7))
 const lastDay = new Date(Date.UTC(year,month,0)).getUTCDate()
 return `${year}-${day.slice(5,7)}-${String(Math.min(Number(day.slice(8)),lastDay)).padStart(2,'0')}`
}

async function route(c: Context, appeal: Pick<RoutedAppeal,'id' | 'name' | 'call_before' | 'approved_at'> & {postal_pass_id?: string | null}) {
 const {timezone,version:settingsVersion} = await settings(c)
 const day = today(timezone,new Date(c.now))
 const [donors, pass] = await Promise.all([
  all(c,`${donorQuery} ORDER BY d.id LIMIT ${maxDonors + 1}`,day),
  appeal.postal_pass_id === null ? null : one<{id: string}>(c,`SELECT r.id ${validPostalPass}
   AND (? IS NULL OR r.id=?) ORDER BY r.completed_at DESC,r.id DESC LIMIT 1`,
   appeal.approved_at ? appeal.id : null,mailPassCutoff(c),c.now,appeal.postal_pass_id ?? null,appeal.postal_pass_id ?? null),
 ])
 if (donors.length > maxDonors) fail('TOO_MANY',`A routed preview reviews up to ${maxDonors} constituents.`,400)
 const candidates = donors.filter(d => d.constituent_status === 'active' && d.last_gift)
 const ids = candidates.map(d => d.id)
 const ownRuns = {kind:runKind,ids:routedChannels.map(channel => runId(appeal.id,channel))}
 const eligible = await Promise.all(routedChannels.map(async channel => {
  const [preferences, restrictions] = await Promise.all([
   communicationReasons(c,ids,channel,'appeals',{kind:runKind,id:runId(appeal.id,channel)}),
   solicitationReasons(c,ids,channel,day,ownRuns),
  ])
  return {channel, preferences, restrictions}
 }))
 const permissions = Object.fromEntries(eligible.map(item => [item.channel,item])) as Record<Channel,typeof eligible[number]>
 const contacts = await mailContactRows(c,candidates)
 const byDonor = new Map(contacts.map(d => [d.id,d]))
 const postalCandidates = contacts.filter(d => d.mail_consent === 'granted' && d.address_line1 && d.city && d.postal_code)
 const [postalHolds, verifiedMembers] = pass ? await Promise.all([
  mailEligibility(c,postalCandidates),
  all(c,`SELECT m.* FROM cf_ncoa_members m JOIN cf_address_checks s ON s.donor_id=m.donor_id AND s.fingerprint=m.fingerprint
   WHERE m.run_id=? AND m.processed_at IS NOT NULL AND s.status='verified'`,pass.id),
 ]) : [new Map(),[]]
 const verified = new Map(verifiedMembers.map(m => [m.donor_id,m]))
 const lists: Record<Channel,RoutedDonor[]> = {email:[],mail:[],phone:[]}
 const excluded: Exclusion[] = []
 const usedEmails = new Set<string>()
 let reviewedPostal = false

 // Donor IDs give a stable tie break for members who share one inbox.
 function destination(d: Row, channel: Channel): Destination | string {
  const block = permissions[channel].restrictions.get(d.id)?.reason ?? permissions[channel].preferences.get(d.id)
  if (block) return block
  const consent = d[channel + '_consent']
  if (!consent || consent === 'unknown') return 'no consent recorded'
  if (consent !== 'granted') return 'consent withdrawn'
  if (channel === 'phone') return d.phone ? {value:d.phone} : 'no phone number'
  if (channel === 'email') {
   if (!d.email) return 'no email address'
   return usedEmails.has(d.email.toLowerCase()) ? 'shared email already assigned' : {value:d.email}
  }
  if (!d.address_line1 || !d.city || !d.postal_code) return 'no postal address'
  reviewedPostal = true
  if (!pass) return 'no current postal address pass'
  const hold = postalHolds.get(d.id)
  if (hold) return hold.reason
  const member = verified.get(d.id)
  if (!member || member.contact_id !== d.selected_address_contact_id || member.contact_version !== d.selected_address_contact_version) return 'address not verified in this pass'
  const address = postalAddress(d)
  return {value:[address.street,address.street2,address.city,address.state,address.postalCode,address.country].filter(Boolean).join(', '),address}
 }

 for (const donor of donors) {
  const d = byDonor.get(donor.id)
  if (!d) {
   excluded.push({id:donor.id,name:donor.name,reason:donor.constituent_status === 'active' ? 'no positive gift' : donor.constituent_status})
   continue
  }
  const order: Channel[] = d.last_gift <= appeal.call_before ? ['phone','email','mail'] : ['email','mail','phone']
  const reasons = {} as Record<Channel,string>
  for (const channel of order) {
   const where = destination(d,channel)
   if (typeof where === 'string') {
    reasons[channel] = where
    continue
   }
   lists[channel].push({id:d.id,name:d.name,lastGift:d.last_gift,askCents:d.ask_cents,destination:where})
   if (channel === 'email') usedEmails.add(where.value.toLowerCase())
   break
  }
  if (Object.keys(reasons).length === routedChannels.length) excluded.push({id:d.id,name:d.name,reason:reasons})
 }
 const postalPassId = reviewedPostal ? pass?.id ?? null : null
 const byName = (a: {name: string}, b: {name: string}) => a.name.localeCompare(b.name)
 for (const rows of Object.values(lists)) rows.sort(byName)
 excluded.sort(byName)
 const hash = await sha256(JSON.stringify([appeal.name,appeal.call_before,donors.map(d => d.stamp),lists,excluded,postalPassId]))
 const postalGuard = postalPassId ? [guard(`EXISTS(SELECT 1 ${validPostalPass} AND r.id=?
  AND r.consumed_routed_appeal_id IS ?)`,
  'ROUTED_APPEAL_CHANGED',stale,appeal.approved_at ? appeal.id : null,mailPassCutoff(c),c.now,postalPassId,
  lists.mail.length && appeal.approved_at ? appeal.id : null)] : []
 const calendarGuard = guard('EXISTS(SELECT 1 FROM cf_settings WHERE id=1 AND version=?)',
  'ROUTED_APPEAL_CHANGED',stale,settingsVersion)
 return {lists,excluded,hash,postalPassId,guards:[calendarGuard,...reviewGuards(donors,day),...postalGuard]}
}

async function readRoutedAppeal(c: Context, appealId: string) {
 requireManager(c)
 const appeal = await one<RoutedAppeal>(c,'SELECT * FROM cf_routed_appeals WHERE id=?',appealId)
 if (!appeal) fail('NOT_FOUND','That routed appeal does not exist.',404)
 return appeal
}

export async function routedAppealDetail(c: Context, appealId: string) {
 const appeal = await readRoutedAppeal(c,appealId)
 const {hash,lists,excluded} = await route(c,appeal)
 const changed = hash !== appeal.content_hash
 return {appeal,changed,lists:changed ? null : lists,excluded:changed ? [] : excluded}
}

export async function routedAppealCommand(c: Context, command: string, p: Row): Promise<Row | undefined> {
 if (command === 'appeal.prepareRouted') {
  requireManager(c)
  const day = today((await settings(c)).timezone,new Date(c.now))
  const name = text(p.name,'Appeal name',200), callBefore = p.callBefore ? date(p.callBefore,'Call priority date') : callPriorityDate(day)
  if (callBefore > day) fail('INPUT','The call priority date must be today or earlier.',400)
  const appeal = {id:newId(),name,call_before:callBefore,approved_at:null}
  const plan = await route(c,appeal)
  await commit(c,[...plan.guards,
   sql('INSERT INTO cf_routed_appeals(id,name,call_before,content_hash,prepared_at,prepared_by_name,postal_pass_id) VALUES(?,?,?,?,?,?,?)',
    appeal.id,name,callBefore,plan.hash,c.now,c.actor.name,plan.postalPassId),
   event(c,command,'routed_appeal',appeal.id,null,{contentHash:plan.hash}),
  ])
  return {id:appeal.id,status:'prepared'}
 }
 if (command === 'appeal.exportRouted') {
  const appealId = id(p.appealId,'Routed appeal'), channel = choice(p.channel,['email','mail'] as const,'output')
  return {id:appealId,channel,csv:await routedAppealCsv(c,appealId,channel,true)}
 }
 if (command !== 'appeal.approveRouted') return
 const appeal = await readRoutedAppeal(c,id(p.appealId,'Routed appeal'))
 if (appeal.approved_at) fail('ALREADY_APPROVED','This routed appeal has already been approved.')
 const plan = await route(c,appeal)
 if (plan.hash !== appeal.content_hash) fail('ROUTED_APPEAL_CHANGED',stale)
 const channels = routedChannels.filter(channel => plan.lists[channel].length)
 if (!channels.length) fail('NO_RECIPIENTS','There are no eligible donors to release.')
 const releases = await Promise.all(channels.map(async channel => {
  const donorIds = plan.lists[channel].map(d => d.id)
  const prepared = await prepareSolicitationRun(c,{kind:runKind,id:runId(appeal.id,channel),channel,isAsk:true,donorIds})
  if (prepared.excluded.length) fail('ROUTED_APPEAL_CHANGED',stale)
  return [...prepared.statements,...await solicitationRunGuards(c,runKind,prepared.id,donorIds,prepared)]
 }))
 await commit(c,[
  guard('EXISTS(SELECT 1 FROM cf_routed_appeals WHERE id=? AND approved_at IS NULL AND content_hash=?)','ALREADY_APPROVED','This routed appeal has already been approved.',appeal.id,appeal.content_hash),
  ...plan.guards,...releases.flat(),
  ...(plan.lists.mail.length ? [sql('UPDATE cf_ncoa_runs SET consumed_routed_appeal_id=? WHERE id=?',appeal.id,plan.postalPassId)] : []),
  sql('UPDATE cf_routed_appeals SET approved_at=?,approved_by_name=? WHERE id=?',c.now,c.actor.name,appeal.id),
  event(c,command,'routed_appeal',appeal.id,null,{contentHash:plan.hash,counts:Object.fromEntries(routedChannels.map(channel => [channel,plan.lists[channel].length]))}),
 ])
 return {id:appeal.id,status:'approved'}
}

export async function routedAppealCsv(c: Context, appealId: string, requestedChannel: string, exporting = false) {
 const channel = choice(requestedChannel,routedChannels,'output'), appeal = await readRoutedAppeal(c,appealId)
 if (!appeal.approved_at) fail('NOT_APPROVED','Approve the routed preview before downloading its lists.')
 const plan = await route(c,appeal)
 if (plan.hash !== appeal.content_hash) fail('ROUTED_APPEAL_CHANGED',stale)
 const rows = plan.lists[channel]
 const releaseId = runId(appeal.id,channel)
 const checks = [...plan.guards]
 if (rows.length && exporting) {
  checks.push(...await solicitationAskStatements(c,runKind,releaseId,rows.map(row => row.id)),
   event(c,'appeal.exportRouted','routed_appeal',appeal.id,null,{contentHash:plan.hash,channel,recipients:rows.length}))
 } else if (rows.length) {
  if (channel !== 'phone') checks.push(guard('EXISTS(SELECT 1 FROM cf_solicitation_asks WHERE kind=? AND run_id=?)',
   'NOT_EXPORTED','Use the approved appeal’s download button to export the list.',runKind,releaseId))
  checks.push(...await solicitationRunGuards(c,runKind,releaseId,rows.map(row => row.id)))
 }
 await commit(c,checks)
 if (channel === 'mail') return csv(
  ['name','address_line1','address_line2','city','state','zip','country','ask_amount'],
  rows.map(d => {
   const a = d.destination.address!
   return [d.name,a.street,a.street2,a.city,a.state,a.postalCode,a.country,(d.askCents / 100).toFixed(2)]
  }),
 )
 if (channel === 'email') return csv(['name','email'],rows.map(d => [d.name,d.destination.value]))
 return csv(['name','phone','last_gift','ask_amount'],rows.map(d => [d.name,d.destination.value,d.lastGift,(d.askCents / 100).toFixed(2)]))
}
