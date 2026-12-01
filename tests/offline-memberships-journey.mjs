import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { withBrowserWorker } from './browser-worker.mjs'
import { archive, donor, installation, restore, reviewed, run } from './harness.mjs'

const api = '/api/coffer/memberships'
const path = '/app/giving/memberships'
const count = (state, levelId) => state.counts.find(l => l.levelId === levelId)
const options = {
 entry: 'tests/advancing-clock-worker.ts',
 bindings: {COFFER_TEST_NOW: '2026-02-26T15:00:00Z'},
 outbound: request => assert.fail('Offline dues made an unexpected provider request: '+new URL(request.url).hostname),
}

export async function offlineMembershipsJourney() {
 await run(async h => {
  await reviewed(h)
  const constituent = await donor(h, 'Offline Reader')
  const operator = await h.person('membership-viewer@example.test')
  const tagRule = await h.command('giftRule.save', {name: 'Tag first gifts', kind: 'first_tag', tag: 'First giver'})
  const callRule = await h.command('giftRule.save', {
   name: 'Call after dues arrive', kind: 'amount_call', minimum: '60.75', ownerId: operator.id,
  })
  for (const rule of [tagRule, callRule]) {
   await h.command('giftRule.publish', {ruleId: rule.id, version: rule.version, reviewed: true})
  }
  const campaign = await h.api('/api/coffer/giving/campaigns', {
   name: 'Reading circle', slug: 'reading-circle', description: 'Support the reading circle.', fund: 'Literacy', goal: '60000.00',
  })
  const level = await h.api(api, {
   action: 'create', name: 'Monthly reader', slug: 'monthly-reader', campaignId: campaign.id,
   price: '60.75', termMonths: 1, benefit: '12.34', benefitDescription: 'A book club pass', graceDays: 7,
  })
  const join = {
   action: 'join', requestId: randomUUID(), donorId: constituent.id, levelId: level.id, levelVersion: 1,
   amountCents: 6075, receivedOn: '2026-01-31', method: 'cash',
  }
  assert.equal((await h.api(api, join, {as: operator.cookie, status: 403})).error, 'FORBIDDEN')
  assert.equal((await h.request(path, {as: operator.cookie})).status, 403)
  assert.equal((await h.api(api, join, {as: '', status: 401})).error, 'sign_in_required')
  assert.equal((await h.request(api, {method: 'POST', body: join, headers: {origin: 'https://elsewhere.example'}})).status, 403)

  const prepare = async (page, giftId) => {
   await page.getByRole('button', {name: 'Prepare receipt'}).click()
   await page.waitForURL(/\/app\/letters\/[^/]+$/)
   const batchId = new URL(page.url()).pathname.split('/').at(-1)
   const receipt = await h.get('/api/coffer/letters/'+batchId)
   assert.equal(receipt.batch.status, 'prepared')
   assert.equal(receipt.letters.length, 1)
   const [letter] = receipt.letters
   assert.equal(letter.gift_id, giftId)
   assert.equal(letter.amount_cents, 6075)
   assert.match(letter.body, /\$60\.75/)
   assert.match(letter.body, /A book club pass/)
   assert.match(letter.body, /\$12\.34/)
   assert.match(letter.body, /\$48\.41/)
   const approved = await h.command('ack.approve', {batchId, version: receipt.batch.version})
   await h.command('ack.export', {batchId, version: approved.version})
   return batchId
  }

  const [joined, renewed, renewal] = await withBrowserWorker(h, async (context, origin) => {
   const page = await context.newPage()
   await page.setViewportSize({width: 390, height: 900})
   await page.goto(origin+'/app/giving')
   await page.getByRole('link', {name: 'Memberships', exact: true}).click()
   await page.getByRole('searchbox', {name: 'Find constituent by name, email, phone or legacy ID'}).fill('Offline Reader')
   await page.getByRole('button', {name: 'Find constituent'}).click()
   await page.getByRole('link', {name: 'Select Offline Reader'}).click()
   await page.getByLabel('Membership level').selectOption(level.id)
   await page.getByRole('button', {name: 'Review dues'}).click()
   assert.equal(await page.getByRole('heading', {name: 'Record membership join'}).count(), 1)
   assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
   join.requestId = await page.locator('input[name="requestId"]').inputValue()
   await page.getByLabel('Dues received (USD)').fill('60.75')
   await page.getByLabel('Received on').fill(join.receivedOn)
   await page.getByLabel('Payment method').selectOption('cash')
   await page.getByRole('button', {name: 'Record join'}).click()
   await page.waitForURL(/\?payment=/)
   const firstGift = new URL(page.url()).searchParams.get('payment')
   const joined = await h.api(api, join)
   assert.deepEqual(joined, {
    membershipId: joined.membershipId, giftId: firstGift, receivedOn: '2026-01-31', startsOn: '2026-01-31', expiresOn: '2026-02-28',
    amountCents: 6075, benefitCents: 1234, contributionCents: 4841,
   })
   assert.equal(count(await h.get(api), level.id).active, 1)
   assert.equal((await h.api(api, {...join, requestId: randomUUID()}, {status: 409})).error, 'ALREADY_JOINED')
   const {tags} = await h.get('/api/coffer/gift-rules')
   assert.deepEqual(tags.map(t => [t.donor_id,t.tag,t.gift_id]), [[constituent.id,'First giver',firstGift]])
   await page.getByRole('link', {name: 'Offline Reader', exact: true}).click()
   assert.equal(await page.locator('#gift-'+firstGift).getByText('Letter due', {exact: true}).count(), 1)
   await page.goto(origin+path+'?payment='+firstGift)
   const firstReceipt = await prepare(page, firstGift)
   await page.goto(origin+path)
   await page.getByRole('link', {name: 'Record cash or check renewal'}).click()
   assert.equal(await page.getByRole('heading', {name: 'Record membership renewal'}).count(), 1)
   const renewal = {
    action: 'renew', requestId: await page.locator('input[name="requestId"]').inputValue(),
    membershipId: joined.membershipId, previousGiftId: firstGift, levelVersion: 1,
    paidThrough: await page.locator('input[name="paidThrough"]').inputValue(),
    receivedOn: '2026-02-20', amountCents: 6075, method: 'check', reference: 'R-4567',
   }
   assert.equal(renewal.paidThrough, '2026-02-28')
   assert.equal((await h.api(api, {...renewal, amountCents: 6000}, {status: 400})).error, 'INPUT')
   await page.getByLabel('Dues received (USD)').fill('60.75')
   await page.getByLabel('Received on').fill(renewal.receivedOn)
   await page.getByLabel('Payment method').selectOption('check')
   await page.getByLabel('Check number or payment reference (optional)').fill(renewal.reference)
   const [, renewed, replay] = await Promise.all([
    page.getByRole('button', {name: 'Record renewal'}).click(),
    h.api(api, renewal),
    h.api(api, renewal),
   ])
   await page.waitForURL(/\?payment=/)
   assert.deepEqual(renewed, {
    membershipId: joined.membershipId, giftId: new URL(page.url()).searchParams.get('payment'),
    receivedOn: '2026-02-20', startsOn: '2026-02-28', expiresOn: '2026-03-28',
    amountCents: 6075, benefitCents: 1234, contributionCents: 4841,
   })
   assert.deepEqual(replay, renewed)
   assert.equal((await h.api(api, {...renewal, reference: 'different'}, {status: 409})).error, 'PAYMENT_CHANGED')
   assert.equal((await h.api(api, {...renewal, requestId: randomUUID()}, {status: 409})).error, 'TERM_CHANGED')
   assert.equal(await page.getByText('$60.75 · Check · R-4567 · February 20, 2026', {exact: true}).count(), 1)
   const secondReceipt = await prepare(page, renewed.giftId)
   await page.goto(origin+path+'?payment='+renewed.giftId)
   assert.equal(await page.getByRole('link', {name: 'Open receipt'}).getAttribute('href'), '/app/letters/'+secondReceipt)
   assert.notEqual(secondReceipt, firstReceipt)
   return [joined, renewed, renewal]
  })

  const paymentIds = [joined.giftId, renewed.giftId]
  const ruleState = await h.get('/api/coffer/gift-rules')
  const callFirings = ruleState.firings.filter(f => f.rule_id === callRule.id)
  assert.deepEqual(callFirings.map(f => f.gift_id).sort(), [...paymentIds].sort())
  assert.deepEqual(ruleState.firings.filter(f => f.rule_id === tagRule.id).map(f => f.gift_id), [joined.giftId])
  const tasks = (await h.get('/api/coffer/tasks')).tasks.filter(t => callFirings.some(f => f.task_id === t.id))
  assert.deepEqual(tasks.map(t => [t.owner_id,t.amount_cents,t.is_ask]), [[operator.id,6075,0],[operator.id,6075,0]])
  const at = now => h.get(api, {headers:{'x-test-now': now+'T15:00:00Z'}})
  const current = await at('2026-02-27'), next = await at('2026-02-28')
  assert.equal(current.memberships.length, 1)
  assert.equal(current.memberships[0].expires_on, '2026-02-28')
  assert.equal(next.memberships[0].expires_on, '2026-03-28')
  assert.equal(next.memberships[0].auto_renew, false)
  assert.deepEqual(count(next, level.id), {levelId: level.id, name: 'Monthly reader', active: 1, grace: 0, lapsed: 0, review: 0})
  const detail = await h.get('/api/coffer/donors/'+constituent.id)
  assert.equal(detail.totals.lifetimeCents, 12150)
  assert.deepEqual(detail.gifts.map(g => [g.id,g.method,g.amount_cents,g.goods_cents,g.goods_description]), [
   [paymentIds[1],'check',6075,1234,'A book club pass'], [paymentIds[0],'cash',6075,1234,'A book club pass'],
  ])
  assert.deepEqual(detail.subscriptions, [])
  const progress = await h.get('/api/coffer/giving/campaigns/'+campaign.id)
  assert.deepEqual([progress.raisedCents,progress.pledgedOutstandingCents,progress.softCreditCents,
   progress.giftCount,progress.donorCount,progress.newDonors,progress.recurringDonors,progress.averageGiftCents],
  [12150,0,0,2,1,1,0,6075])
  assert.deepEqual(progress.entries.map(e => [e.gift_id,e.fund,e.amount_cents,e.method]), [
   [paymentIds[0],'Literacy',6075,'cash'], [paymentIds[1],'Literacy',6075,'check'],
  ])
  const {records} = await h.api('/api/coffer/donors/'+constituent.id+'/data-request', {
   requestedOn: '2026-02-26', method: 'email',
  })
  assert.deepEqual(records.offline_memberships.map(m => [m.id,m.level_id]), [[joined.membershipId,level.id]])
  assert.deepEqual(records.offline_membership_payments.sort((a,b) => a.sequence-b.sequence).map(p => [
   p.gift_id,p.starts_on,p.expires_on,
  ]), [joined,renewed].map(p => [p.giftId,p.startsOn,p.expiresOn]))
  assert.equal(h.messages.length, 1, 'Only the staff invitation sent mail')

  const duplicate = await donor(h, 'Reader Survivor')
  const compare = await h.get('/api/coffer/duplicates/compare?source='+constituent.id+'&target='+duplicate.id)
  const merged = await h.command('donor.merge', {
   sourceDonorId: constituent.id, donorId: duplicate.id, sourceVersion: compare.source.version,
   version: compare.target.version, reason: 'duplicate_record',
  })
  assert.equal((await h.get(api)).memberships[0].donor_id, duplicate.id)
  assert.deepEqual((await h.get('/api/coffer/donors/'+duplicate.id)).gifts.map(g => g.id), [...paymentIds].reverse())
  await h.command('donor.unmerge', {mergeId: merged.mergeId, reason: 'incorrect_match'})
  assert.equal((await h.get(api)).memberships[0].donor_id, constituent.id)

  const saved = await archive(h), fresh = await installation(options)
  try {
   assert.deepEqual((await fresh.get(api)).memberships, [])
   assert.equal((await fresh.request(path+'?payment='+renewed.giftId)).status, 404)
   await restore(fresh, saved)
   assert.deepEqual(await fresh.get(api), await h.get(api))
   const restored = await fresh.get('/api/coffer/donors/'+constituent.id)
   const original = await h.get('/api/coffer/donors/'+constituent.id)
   assert.deepEqual(restored.gifts, original.gifts)
   assert.deepEqual(restored.letters, original.letters)
   assert.deepEqual(await fresh.api(api, renewal), renewed)
  } finally {
   await fresh.close()
  }

  await h.command('gift.reverse', {giftId: paymentIds[1], reason: 'Check returned', reversedOn: '2026-02-26'})
  const stale = {
   ...renewal, requestId: randomUUID(), previousGiftId: renewed.giftId, paidThrough: renewed.expiresOn,
   receivedOn: '2026-02-26', reference: 'R-4568',
  }
  assert.equal((await h.api(api, stale, {status: 409})).error, 'TERM_CHANGED')
  const reversed = await at('2026-02-28')
  assert.equal(reversed.memberships[0].expires_on, '2026-02-28')
  assert.equal(count(reversed, level.id).grace, 1)
  await h.command('donor.erase', {donorId: constituent.id, confirm: 'ERASE'})
  assert.equal((await h.get(api)).memberships.length, 0)
  assert.equal((await h.request(path+'?payment='+paymentIds[1])).status, 404)
  assert.equal((await h.api(api, join, {status: 409})).error, 'NOT_FOUND')
  assert.equal((await h.get('/api/coffer/giving/campaigns/'+campaign.id)).raisedCents, 6075)
 }, options)
}
