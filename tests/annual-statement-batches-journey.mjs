import assert from 'node:assert/strict'
import { donor, reviewed, run } from './harness.mjs'

const year = 2025
const record = (h, donorId, receivedOn, amount) => h.command('gift.record', {
 donorId, receivedOn, amount, method: 'check', goods: 'none',
})
const batches = async (h, statementYear = year) => (await h.get('/api/coffer/letters')).batches
 .filter(b => b.kind === 'statement' && b.statement_year === statementYear)
const detail = (h, batch) => h.get('/api/coffer/letters/' + batch.id)

export function annualStatementBatchesJourney() {
 return run(async h => {
  await reviewed(h)
  const expected = new Map()
  // The 501 pieces include a two-gift-maker household and a surviving household.
  const people = []
  for (let offset = 0; offset < 499; offset += 10) {
   people.push(...await Promise.all(Array.from({length: Math.min(10, 499 - offset)}, async (_, index) => {
    const person = await donor(h, `Annual donor ${offset + index + 1}`, {email: null})
    const early = await record(h, person.id, '2025-02-01', '10')
    const late = await record(h, person.id, '2025-12-31', '15')
    expected.set(person.id, {gifts: [early.id, late.id], cents: 2500})
    return person
   })))
  }
  const alex = await donor(h, 'Annual household Alex', {email: null, household: 'Annual household'})
  const blake = await donor(h, 'Annual household Blake', {email: null, household: 'Annual household'})
  const household = (await h.get('/api/coffer/donors/' + alex.id)).donor.household_id
  const firstGift = await record(h, alex.id, '2025-01-01', '30')
  const secondGift = await record(h, blake.id, '2025-12-31', '40')
  await h.command('softCredit.record', {giftId: firstGift.id, donorId: blake.id, amount: '30'})
  expected.set(household, {gifts: [firstGift.id, secondGift.id], cents: 7000})
  const deceased = await donor(h, 'Annual deceased gift-maker', {email: null, household: 'Surviving household'})
  const survivor = await donor(h, 'Annual survivor', {email: null, household: 'Surviving household'})
  const priorGift = await record(h, deceased.id, '2025-06-01', '50')
  const current = (await h.get('/api/coffer/donors/' + deceased.id)).donor
  await h.command('donor.profile', {donorId: deceased.id, version: current.version, constituentStatus: 'deceased', deceasedOn: '2025-12-01'})
  const survivorHousehold = current.household_id
  const names = await h.get('/api/coffer/households/' + survivorHousehold)
  await h.command('household.confirmNames', {householdId: survivorHousehold, version: names.household.version})
  expected.set(survivorHousehold, {gifts: [priorGift.id], cents: 5000})
  assert.equal(expected.size, 501)

  const tick = async (minute, day = '08') => {
   const at = Date.parse(`2026-01-${day}T14:${String(minute).padStart(2, '0')}:00Z`)
   const response = await h.mf.dispatchFetch(h.origin + '/cdn-cgi/local/scheduled?time=' + at + '&format=json')
   assert.equal(response.status, 200, await response.text())
  }
  const page = async path => {
   const response = await h.request(path)
   assert.equal(response.status, 200)
   return response.text()
  }
  const setGrant = async enabled => {
   const grant = (await h.get('/api/coffer/agent/grants')).find(g => g.id === 'statements')
   await h.api('/api/coffer/agent/grants', {id: grant.id, version: grant.version, dailyLimit: 1, enabled, scope: 'all'})
  }

  const messageCount = h.messages.length
  await Promise.all([tick(0), tick(0)])
  const initial = await batches(h)
  assert.equal(initial.length, 1, 'Even concurrent copies of the first tick commit one batch')
  assert.ok(initial[0].letters > 0 && initial[0].letters < expected.size)
  assert.match(await page('/app/letters'), /2025 January statements: .*Scheduled preparation in progress\./)

  await setGrant(false)
  await tick(1)
  await h.replaceBindings({COFFER_TEST_RESTART: 'resumed'})
  assert.deepEqual(await batches(h), initial, 'A stopped grant and Worker restart leave the saved batch intact')
  await setGrant(true)
  await tick(0)
  assert.deepEqual(await batches(h), initial, 'Replaying the saved tick after renewal leaves the run at its checkpoint')

  for (let minute = 2; minute < 59; minute++) {
   await tick(minute)
   const work = await batches(h)
   if (work.reduce((sum, b) => sum + b.letters, 0) >= expected.size) break
  }
  const completed = await batches(h)
  assert.ok(completed.length > 1)
  assert.equal(completed.reduce((sum, b) => sum + b.letters, 0), 501)
  assert.ok(completed.every(b => b.status === 'prepared'))
  assert.equal(h.messages.length, messageCount, 'The scheduler leaves every statement for human review')
  assert.equal((await h.get('/api/coffer/audit?action=automation.claim')).rows
   .filter(row => JSON.parse(row.detail).command === 'statement.prepare').length, 1, 'Resumption does not reserve a second grant action')
  await tick(2)
  await tick(59, '09')
  assert.deepEqual(await batches(h), completed, 'Replayed and later ticks leave the completed run intact')

  const lettersPage = await page('/app/letters')
  assert.match(lettersPage, /2025 January statements: 501 in \d+ batches\. Scheduled preparation complete\./)
  assert.match(lettersPage, /href="\/app\/letters\?page=2">Next batches/)
  const olderLettersPage = await page('/app/letters?page=2')
  assert.match(olderLettersPage, /href="\/app\/letters\?page=1">Previous batches/)
  const receiptNumbers = new Set()
  let householdBatch, householdLetter
  for (const batch of completed) {
   const link = `href="/app/letters/${batch.id}"`
   assert.notEqual(lettersPage.includes(link), olderLettersPage.includes(link), 'Every prepared batch appears on exactly one Letters page')
   const {letters, approval} = await detail(h, batch)
   assert.equal(approval, null)
   for (const letter of letters) {
    const recipient = letter.household_id ?? letter.donor_id
    const statement = expected.get(recipient)
    assert.ok(statement, `Each expected recipient must occur exactly once: ${recipient}`)
    expected.delete(recipient)
    assert.deepEqual(JSON.parse(letter.statement_gifts).map(g => g.id), statement.gifts)
    assert.equal(letter.amount_cents, statement.cents)
    assert.ok(letter.body.includes('Total deductible portion: $' + (statement.cents / 100).toFixed(2)))
    receiptNumbers.add(`${letter.receipt_year}:${letter.receipt_sequence}`)
    if (letter.household_id === survivorHousehold) {
     assert.equal(letter.donor_id, survivor.id)
     assert.equal(letter.recipient_name, 'Annual survivor')
    }
    if (letter.household_id === household) {
     householdBatch = batch
     householdLetter = letter
    }
   }
  }
  assert.equal(expected.size, 0)
  assert.equal(receiptNumbers.size, 501)
  assert.ok(householdBatch)
  assert.match(await page('/app/letters/' + householdBatch.id), /Approve these letters/)
  await h.command('ack.approve', {batchId: householdBatch.id, version: 1})
  assert.equal((await detail(h, householdBatch)).batch.status, 'approved')

  // A former household member's gifts remain in the frozen piece after a move.
  const moved = [alex, blake].find(person => person.id !== householdLetter.donor_id)
  const movedRecord = (await h.get('/api/coffer/donors/' + moved.id)).donor
  const beforeMove = await h.get('/api/coffer/households/' + household)
  await h.command('donor.update', {donorId: moved.id, version: movedRecord.version, name: movedRecord.name, email: null,
   household: 'Annual new household', householdVersion: beforeMove.household.version})
  assert.notEqual((await h.get('/api/coffer/donors/' + moved.id)).donor.household_id, household)
  const duplicate = await h.command('ack.prepareStatements', {year}, {status: 409})
  assert.equal(duplicate.error, 'STATEMENT_EXISTS')
  const individualDuplicate = await h.command('ack.prepareStatements', {year, donorId: moved.id}, {status: 409})
  assert.equal(individualDuplicate.error, 'STATEMENT_EXISTS')
  assert.deepEqual(JSON.parse((await detail(h, householdBatch)).letters.find(l => l.id === householdLetter.id).statement_gifts).map(g => g.id), [firstGift.id, secondGift.id])

  // The same batch preparation is available for older years via the staff form.
  for (const person of people.slice(0, 33)) await record(h, person.id, '2024-12-31', '5')
  const manual = await h.command('ack.prepareStatements', {year: 2024, onePiecePer: 'constituent', postagePerPiece: '0.75'})
  assert.equal(manual.hasMore, true)
  const manualPage = await page('/app/letters/' + manual.id)
  const form = [...manualPage.matchAll(/<form method="post" action="([^"]+)"[^>]*>(.*?)<\/form>/gs)]
   .find(([, , content]) => content.includes('Prepare next statement batch'))
  assert.ok(form)
  const fields = [...form[2].matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)]
   .map(([, name, value]) => [name, value])
  const next = await h.request(form[1], {
   method: 'POST',
   headers: {'content-type': 'application/x-www-form-urlencoded'},
   raw: new URLSearchParams(fields).toString(),
  })
  assert.equal(next.status, 303, await next.text())
  const manualBatches = await batches(h, 2024)
  assert.equal(manualBatches.length, 2)
  assert.ok(manualBatches.some(b => next.headers.get('location') === '/app/letters/' + b.id && b.id !== manual.id))
  assert.equal(manualBatches.reduce((sum, b) => sum + b.letters, 0), 33)
  assert.ok(manualBatches.every(b => b.status === 'prepared' && b.postage_per_piece_cents === 75))
 }, {triggerHandlers: true})
}
