import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {test} from 'node:test'
import {donor, installation, restore, settings} from './harness.mjs'

const example = JSON.parse(await readFile(new URL('../examples/fernleaf/installation.json', import.meta.url)))
const {giftField, letterSettings, campaign} = example
const reportPath = '/api/coffer/reports/custom-fields?field=' + giftField.key
const csvPath = '/api/coffer/reports/custom-fields.csv?field=' + giftField.key

test('Fernleaf keeps its campaign, gift field and letter policy through an owner backup', async () => {
 const source = await installation()
 let lines, expected, donorId, reportId, documentId
 try {
  const current = await source.get('/api/coffer/settings')
  await source.command('settings.update', {...settings, ...letterSettings, version: current.version})
  await source.command('custom.define', giftField)

  const draft = await source.api('/api/coffer/giving/campaigns', campaign)
  const campaignPath = '/api/coffer/giving/campaigns/' + draft.id
  const form = await source.get(campaignPath + '/form')
  await source.api(campaignPath + '/form', {...form, primaryColor: campaign.accentColor})
  const progress = await source.get(campaignPath)
  if (!progress.campaign.active) await source.api(campaignPath + '/publish', {version: progress.publicationVersion, reviewed: 'yes'})
  const publicPage = await source.request('/give/' + campaign.slug, {as: ''})
  assert.equal(publicPage.status, 200)
  const html = await publicPage.text()
  for (const text of [letterSettings.organisation, campaign.name, campaign.description, campaign.accentColor]) {
   assert.ok(html.includes(text), text)
  }

  const member = await source.person('fernleaf-coordinator@example.test')
  const asMember = {as: member.cookie}
  const contact = await donor(source, 'Fernleaf Example Sponsor', {}, asMember)
  donorId = contact.id
  const input = {donorId, amount: '300.25', receivedOn: '2026-10-12', method: 'check', goods: 'none', fund: campaign.fund, campaignId: draft.id}
  await source.command('gift.record', {...input, customFields: {[giftField.key]: giftField.choices[0]}}, {...asMember, status: 403})
  await source.command('gift.record', {...input, amount: '25.00'}, asMember)
  const gift = await source.command('gift.record', {...input, customFields: {[giftField.key]: giftField.choices[0]}})
  const gifts = await source.get(reportPath)
  assert.equal(gifts.records.find(row => row.id === gift.id).displayValue, giftField.choices[0])
  assert.equal(gifts.totalCents, 32525)

  const field = 'custom.' + giftField.key
  const saved = await source.command('report.save', {name: 'Gifts for North Portland', definition: {
   recordType: 'gifts', columns: ['id', field, 'amount_cents'], groupBy: [], totals: ['amount_cents'],
   from: '2026-01-01', through: '2026-12-31', filters: [{field, operator: 'eq', value: giftField.choices[0]}],
  }})
  reportId = saved.id
  assert.deepEqual((await source.get('/api/coffer/reports/builder?id=' + reportId)).rows.map(row => row.id), [gift.id])
  const csv = await source.request(csvPath)
  assert.equal(csv.status, 200)
  assert.ok((await csv.text()).includes('"Project crew","North Portland"'))

  const letters = await source.get('/api/coffer/letters')
  assert.equal(letters.due.find(row => row.id === gift.id).due_on, '2026-10-17')
  const batch = await source.command('ack.prepare')
  const letter = (await source.get('/api/coffer/letters/' + batch.id)).letters[0]
  assert.ok(letter.body.includes('shared green spaces in Portland'))

  const doc = await source.api('/api/coffer/documents', {
   donorId, recordRef: 'donor:' + donorId, title: 'Sponsor letter', fileName: 'sponsor.txt',
   mediaType: 'text/plain', contentBase64: Buffer.from('Fernleaf synthetic sponsor file').toString('base64'),
  })
  documentId = doc.id
  const data = await source.request('/app/data')
  assert.equal(data.status, 200)
  assert.match(await data.text(), /href="\/app\/settings\/team-access"/)
  for (const path of ['/api/coffer/exports/gifts.csv', csvPath, '/api/portability/exports']) {
   assert.equal((await source.request(path, asMember)).status, 403, path)
  }
  assert.equal((await source.request('/app/backup', {...asMember, method: 'POST'})).status, 403)
  const state = (await source.get('/api/coffer/team-access')).people.find(p => p.id === member.id)
  await source.command('team.access', {operatorId: member.id, operatorVersion: state.operator_version, version: state.version, readOnly: '1'})
  const readOnlyDonor = await source.request('/app/donors/' + donorId, asMember)
  assert.equal(readOnlyDonor.status, 200)
  assert.match(await readOnlyDonor.text(), /Read-only access/)
  await source.command('gift.record', input, {...asMember, status: 403})

  const backup = await source.request('/app/backup', {method: 'POST'})
  assert.equal(backup.status, 200)
  lines = (await backup.text()).trim().split('\n').map(line => JSON.parse(line))
  assert.equal(lines[0].kind, 'manifest')
  assert.ok(lines[0].excludedTables.includes('cf_team_access'))
  expected = gifts
 } finally {
  await source.close()
 }

 const target = await installation({bindings: {OWNER_EMAIL: 'fernleaf-restored-owner@example.test'}})
 try {
  assert.equal((await restore(target, lines)).phase, 'complete')
  assert.deepEqual(await target.get(reportPath), expected)
  assert.equal((await target.get('/api/coffer/settings')).target_days, 5)
  assert.equal((await target.get('/api/coffer/reports/builder?id=' + reportId)).count, 1)
  assert.equal((await target.get('/api/coffer/donors/' + donorId)).totals.lifetimeCents, 32525)
  const attachment = await target.request('/api/coffer/documents/' + documentId + '/download')
  assert.equal(attachment.status, 200)
  assert.equal(await attachment.text(), 'Fernleaf synthetic sponsor file')
  assert.deepEqual((await target.get('/api/coffer/team-access')).people, [])
  const freshMember = await target.person('fernleaf-coordinator@example.test')
  assert.equal(freshMember.session.operator.role, 'member')
  assert.equal((await target.request('/api/coffer/exports/gifts.csv', {as: freshMember.cookie})).status, 403)
 } finally {
  await target.close()
 }
})
