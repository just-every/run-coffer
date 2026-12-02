import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { zipSync } from 'fflate'

const endpoint = '/api/coffer/move-in'
const zip = new URL('./fixtures/move-in/lgl-comprehensive/harbor-learning-collective.zip', import.meta.url)
const expectedRows = {
 'constituent_overview.csv': [1201, 1200, 1],
 'gift_gifts.csv': [1900, 1900, 0],
 'gift_pledges.csv': [24, 24, 0],
 'gift_soft_credits.csv': [25, 25, 0],
 'constituent_relationships.csv': [30, 30, 0],
 'activity_notes.csv': [80, 80, 0],
 'gift_installments.csv': [48, 48, 0],
 'gift_in_kind.csv': [3, 0, 3],
 'constituent_memberships.csv': [40, 0, 40],
 'activity_documents.csv': [4, 0, 4],
 'attachments/readme.txt': [1, 0, 1],
}
const tables = {
 donors: 'cf_donors', households: 'cf_households', gifts: 'cf_gifts', pledges: 'cf_pledges', installments: 'cf_pledge_installments',
 relationships: 'cf_relationships', softCredits: 'cf_soft_credits', notes: 'cf_donor_notes', withdrawals: 'cf_consents',
 donorSessions: 'cf_donor_tokens', receiptBatches: 'cf_ack_batches', people: 'oa_operators', tasks: 'cf_call_tasks',
}
const cents = 81159050
const sha = value => createHash('sha256').update(value).digest('hex')
const input = (bytes, name = 'harbor-learning-collective.zip') => ({ source: 'lgl', files: [{ name, base64: Buffer.from(bytes).toString('base64') }] })
const write = (h, action, body, options) => h.api(endpoint + '/' + action, body, options)
const state = async db => Object.fromEntries(await Promise.all(Object.entries(tables).map(async ([kind, table]) =>
 [kind, (await db.prepare(`SELECT count(*) AS n FROM ${table}`).first()).n])))

export async function lglComprehensiveJourney(h, t) {
 const db = await h.mf.getD1Database('DB')
 const before = await state(db)
 const initialMail = h.messages.length
 const bytes = await readFile(zip)
 await write(h, 'preview', input(bytes), { as: '', status: 401 })
 const started = Date.now()
 const preview = await write(h, 'preview', input(bytes))
 t.diagnostic(`preview ${Date.now() - started} ms`)
 assert.equal(preview.canApply, true, JSON.stringify(preview.diagnostics.filter(x=>x.severity==='error')))
 assert.equal(preview.needsAcceptance, true)
 assert.deepEqual(await state(db), before, 'preview changes no donor, gift, contact permission or account')
 assert.deepEqual(Object.fromEntries(preview.archiveCoverage.map(row =>
  [row.file.replace('full_archive/', ''), [row.source, row.mapped, row.omitted]])), expectedRows)
 assert.equal(preview.sourceTotals.amountCents, cents)
 assert.equal(preview.sourceTotals.giftCount, 1900)
 assert.equal(preview.counts.pledgeNotes, 24)
 assert.ok(preview.reconciliation.every(row => row.matches))
 assert.ok(preview.diagnostics.some(d => d.code === 'LGL_ARCHIVE_ROW' && /LGL ID 1001.*Repeated constituent/.test(d.message)))
 assert.ok(preview.diagnostics.some(d => d.code === 'LGL_ARCHIVE_FIELD' && d.column === 'Email List'))
 assert.ok(preview.diagnostics.some(d => d.code === 'LGL_ARCHIVE_FIELD' && d.column === 'Date added'))
 const reviewPage = await (await h.request('/app/move-in/crm/review?id=' + preview.id)).text()
 assert.match(reviewPage, /Little Green Light archive coverage/)
 assert.match(reviewPage, /constituent_memberships\.csv/)
 await write(h, 'apply', { id: preview.id, fingerprint: preview.fingerprint }, { status: 409 })
 assert.deepEqual(await state(db), before)
 const approval = {
  id: preview.id, fingerprint: preview.fingerprint, acknowledged: 'no',
  acceptedReason: 'Keep unsupported records and fields in the Little Green Light archive for later review.',
 }
 const appliedAt = Date.now()
 let job = await write(h, 'apply', approval)
 while (job.state === 'applying') job = await write(h, 'continue', { id: preview.id })
 assert.equal(job.state, 'completed')
 t.diagnostic(`apply ${Date.now() - appliedAt} ms`)
 const after = await state(db)
 assert.deepEqual(after, {
  donors: 1200, households: 1, gifts: 1900, pledges: 24, installments: 48, relationships: 30, softCredits: 25, notes: 104,
  withdrawals: 2, donorSessions: 0, receiptBatches: 0, people: before.people, tasks: 0,
 })
 assert.equal(h.messages.length, initialMail)
 assert.equal((await db.prepare('SELECT sum(amount_cents) AS cents FROM cf_gifts').first()).cents, cents)
 assert.equal((await db.prepare("SELECT count(*) AS n FROM cf_donors WHERE source_ref='lgl:9901'").first()).n, 0)
 const journal = await h.get(endpoint + '/journal?id=' + preview.id)
 assert.equal(journal.job.check_report.matches, true)
 assert.deepEqual(journal.job.report.archiveCoverage, preview.archiveCoverage)
 assert.equal(journal.records.find(r => r.kind === 'note').added, preview.counts.notes + preview.counts.pledgeNotes)
 const findings = await h.get(endpoint + '/issues?id=' + preview.id + '&code=LGL_ARCHIVE_ROW&file=' + encodeURIComponent('full_archive/constituent_memberships.csv'))
 assert.equal(findings.total, 40)
 assert.equal(findings.rows[0].row, 2)
 const replayStarted = Date.now()
 const again = await write(h, 'preview', input(bytes, 'same-download.zip'))
 assert.equal(again.prior.state, 'completed')
 assert.equal(again.id, preview.id)
 assert.equal((await write(h, 'apply', approval)).unchanged, true)
 assert.deepEqual(await state(db), after)
 assert.deepEqual(await h.get(endpoint + '/journal?id=' + preview.id), journal)
 assert.equal(h.messages.length, initialMail)
 t.diagnostic(`repeat ${Date.now() - replayStarted} ms`)
 assert.equal((await db.prepare('SELECT count(*) AS n FROM cf_pledges WHERE api_review_required=1').first()).n, 24)
 const afterCutover = Date.parse('2026-12-03T13:00:00Z')
 const scheduled = await h.mf.dispatchFetch(h.origin + '/cdn-cgi/local/scheduled?time=' + afterCutover + '&format=json')
 assert.equal(scheduled.status, 200)
 assert.deepEqual(await state(db), after, 'a scheduler tick leaves imported pledges pending staff review')
 await spotCheck(h, db)
 assert.equal(h.messages.length, initialMail, 'checking the portal with local test sessions also sends nothing')
 await write(h, 'undo', { id: preview.id })
 assert.deepEqual(await state(db), before, 'the move-in can be undone after an unattended scheduler tick')
}

async function spotCheck(h, db) {
 const cases = [
  [1001, 'Dr. Amélie J. Bērziņš 1001 Jr.', '2025-12-31', 27500, 'Literacy', 'check'],
  [1002, 'Mateo Rivera 1002', '2026-01-01', 27601, 'General', 'card'],
  [1003, 'Asha D’Souza 1003', '2026-03-08', 27702, 'Literacy', 'check'],
  [1004, 'İpek Nguyễn 1004', '2026-11-01', 27803, 'General', 'card'],
  [1005, 'Laurel Cartography Guild', '2025-12-31', 27904, 'Literacy', 'check'],
  [1007, 'Noor Haddad 1007', '2026-03-08', 28106, 'Literacy', 'check'],
  [1008, 'Zoë Bērziņš 1008', '2026-11-01', 28207, 'General', 'card'],
  [1009, 'Eli Rivera 1009', '2025-12-31', 28308, 'Literacy', 'check'],
  [1010, 'Jun D’Souza 1010', '2026-01-01', 28409, 'General', 'card'],
 ]
 for (const [sourceId, name, day, amount, fund, method] of cases) {
  const { id, email, name: actual, constituent_kind, postal_code } = await db.prepare('SELECT * FROM cf_donors WHERE source_ref=?').bind('lgl:' + sourceId).first()
  assert.equal(actual, name)
  assert.equal(constituent_kind, sourceId === 1005 ? 'organization' : 'person')
  assert.equal(postal_code, '02108')
  const history = await h.get('/api/coffer/donors/' + id)
  const gift = history.gifts.find(g => g.reference === 'lgl:' + (50001 + sourceId - 1001))
  assert.deepEqual([gift.received_on, gift.amount_cents, gift.fund, gift.method, gift.goods], [day, amount, fund, method, 'none'])
  const owner = await (await h.request('/app/donors/' + id)).text()
  assert.ok(owner.includes(name))
  const amountText = '$' + (amount / 100).toFixed(2)
  assert.ok(owner.includes(amountText))
  if (sourceId === 1001) {
   assert.equal(email, 'shared-household@example.com')
   assert.match(owner, /The Rivera–Bērziņš Residence/)
   assert.match(owner, /Première visite/)
   assert.equal(history.household.length, 1)
   assert.equal(history.pledges[0].remaining_cents, 0)
   assert.equal(history.pledges[0].installments.length, 2)
   assert.equal(gift.note, 'Restricted to “family reading”, per donor.\nCampaign: Harbor 2026')
   assert.equal(gift.appeal ?? '', '')
   assert.equal(history.notes[0].body, '  Première visite, «lecture»\r\n' + 'Échange sur l’accès et la lecture. '.repeat(180) + 'Fin.  ')
   assert.deepEqual([gift.acknowledgment.status, gift.acknowledgment.acknowledged_on], ['acknowledged', '2026-01-15'])
  }
  if (sourceId === 1002) assert.equal(history.giftDepth.recognitionCents, 7000)

  // The rehearsal issues no portal links. A test-only session lets us exercise
  // the real donor history route, including two distinct donors sharing an email.
  const token = randomBytes(32).toString('hex')
  await db.prepare("INSERT INTO cf_donor_tokens(token_hash,donor_id,kind,expires_at,email_hash) VALUES(?,?,'session',?,?)")
   .bind(sha(token), id, Date.now() + 60_000, sha(email)).run()
  const response = await h.request('/giving/portal/history', { as: '__Host-coffer_donor=' + token })
  await db.prepare('DELETE FROM cf_donor_tokens WHERE token_hash=?').bind(sha(token)).run()
  if (sourceId <= 1004) {
   assert.equal(response.status, 403, 'Shared addresses cannot identify a unique giving account')
   continue
  }
  assert.equal(response.status, 200)
  const customer = await response.text()
  assert.ok(customer.includes(`${day} · ${amountText} · ${fund} · ${method}`))
  for (const [, , , otherAmount] of cases.filter(row => row[0] !== sourceId))
   assert.ok(!customer.includes('$' + (otherAmount / 100).toFixed(2)))
 }
 const deceased = await db.prepare("SELECT constituent_status,deceased_on FROM cf_donors WHERE source_ref='lgl:1006'").first()
 assert.deepEqual(deceased, { constituent_status: 'deceased', deceased_on: '2026-11-01' })
 const channels = await db.prepare("SELECT channel,status FROM cf_consents ORDER BY channel").all()
 assert.deepEqual(channels.results, [{ channel: 'email', status: 'withdrawn' }, { channel: 'mail', status: 'withdrawn' }])
 assert.equal((await h.request('/giving/portal/history', { as: '' })).status, 303)
}

export async function lglComprehensiveValidation(h) {
 const overview = Buffer.from('LGL Constituent ID,First Name,Last Name\r\n101,Synthetic,Reader\r\n')
 const valid = zipSync({ 'constituent_overview.csv': overview }, { level: 0 })
 const corrupt = Buffer.from(valid)
 corrupt[corrupt.indexOf('Synthetic')] ^= 1
 const invalid = [
  [corrupt, /checksum/],
  [zipSync({ '../constituent_overview.csv': overview }), /invalid ZIP entry name/],
  [zipSync({ 'constituents.csv': overview }), /must contain one constituent_overview/],
  [zipSync({ 'constituent_overview.csv': overview, 'other/constituent_overview.csv': overview }), /must contain one constituent_overview/],
 ]
 for (const [bytes, why] of invalid) {
  const result = await write(h, 'preview', input(bytes))
  assert.equal(result.canApply, false)
  assert.match(result.diagnostics.find(d => d.code === 'FILE_READ').message, why)
 }
 const wrongSource = await write(h, 'preview', { ...input(valid), source: 'bloomerang' })
 assert.equal(wrongSource.canApply, false)
 assert.ok(wrongSource.diagnostics.some(d => d.code === 'FILE_READ'))
 assert.equal((await h.get('/api/coffer/donors')).total, 0)
}
