import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {donor, reviewed, run, settings} from './harness.mjs'
import {paidPortalPlan, portalForm, portalTestEdge, signInPortal} from './portal-journey.mjs'
import {readPrintPdf} from './print-formats-journey.mjs'

export async function receiptPdfJourney() {
 const edge = portalTestEdge(), email = 'synthetic-coffer-2006@example.test'
 await run(async h => {
  await reviewed(h)
  const person = await paidPortalPlan(h, edge)
  const history = await h.get('/api/coffer/donors/' + person.id)
  const {letters: [letter]} = await h.get('/api/coffer/letters/' + history.letters[0].batch_id)
  const number = `${letter.receipt_year}-${letter.receipt_sequence}`
  const filename = `coffer-receipt-${number}.pdf`
  const messages = edge.state.messages.filter(message =>
   message.custom_args?.coffer_letter_id === letter.id)
  assert.equal(messages.length, 1)
  assert.equal(messages[0].personalizations[0].to[0].email, email)
  assert.equal(messages[0].attachments?.length, 1)
  const [attachment] = messages[0].attachments
  assert.equal(attachment.filename, filename)
  assert.equal(attachment.type, 'application/pdf')
  const attached = Buffer.from(attachment.content, 'base64')
  const {pages} = await readPrintPdf(attached)
  const text = pages.flatMap(page => page.text.map(line => line.text)).join(' ')
  assert.ok(text.includes(`Receipt ${number}`))
  assert.ok(text.includes('$25.00'))
  assert.ok(text.includes(settings.noneStatement))

  await h.command('settings.update', {...settings, version: (await h.get('/api/coffer/settings')).version,
   organisation: 'Riverbend Reading Society', noneStatement: 'No benefits were exchanged for this gift.'})
  const {cookie} = await signInPortal(h, email, edge.state.messages)
  const as = cookie
  const path = '/giving/portal/document?letter=' + encodeURIComponent(letter.id)
  const portal = await h.request('/giving/portal/history', {as})
  assert.ok((await portal.text()).includes(`href="${path}" download>Download receipt PDF</a>`))
  const pdf = await h.request(path, {as})
  assert.equal(pdf.status, 200)
  assert.equal(pdf.headers.get('content-type'), 'application/pdf')
  assert.equal(pdf.headers.get('content-disposition'), `attachment; filename="${filename}"`)
  assert.equal(pdf.headers.get('cache-control'), 'no-store')
  assert.deepEqual(Buffer.from(await pdf.arrayBuffer()), attached, 'Portal reproduces the approved attachment after settings change')
  const read = await h.request(path + '&view=1', {as})
  assert.equal(read.status, 200)
  assert.match(read.headers.get('content-type'), /^text\/html/)
  assert.ok((await read.text()).includes(settings.noneStatement))
  const copy = await h.request('/giving/portal/copy', portalForm({letter: letter.id, requestId: randomUUID()}, as))
  assert.equal(copy.status, 303, await copy.text())
  const copyAttachment = edge.state.messages.at(-1).attachments[0]
  assert.deepEqual(copyAttachment, attachment)

  assert.equal((await h.request(path, {as: ''})).status, 303)
  const otherEmail = 'unrelated-receipt-donor@example.test'
  await donor(h, 'Unrelated Receipt Donor', {email: otherEmail})
  const other = await signInPortal(h, otherEmail, edge.state.messages)
  assert.equal((await h.request(path, {as: other.cookie})).status, 404)
  await h.command('gift.reverse', {giftId: history.gifts[0].id, reason: 'Gift returned'})
  const voided = await h.request(path, {as})
  assert.equal(voided.status, 409)
  assert.match(await voided.text(), /This document is void/)
 }, edge.options)
}
