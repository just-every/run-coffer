import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {donor, reviewed, run, settings} from './harness.mjs'
import {paidPortalPlan, portalForm, portalTestEdge, signInPortal} from './portal-journey.mjs'
import {readPrintPdf} from './print-formats-journey.mjs'

const email = 'synthetic-coffer-2006@example.test'

export async function receiptPdfJourney() {
 const edge = portalTestEdge()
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
  assert.ok(text.includes(settings.organisation))
  assert.ok(text.includes(settings.ein))

  await h.command('settings.update', {...settings, version: (await h.get('/api/coffer/settings')).version,
   organisation: 'Riverbend Reading Society', noneStatement: 'No benefits were exchanged for this gift.'})
  const {cookie} = await signInPortal(h, email, edge.state.messages)
  const as = cookie
  const path = '/giving/portal/document?letter=' + encodeURIComponent(letter.id)
  const portal = await h.request('/giving/portal/history', {as})
  assert.ok((await portal.text()).includes(`href="${path}" download>Download receipt</a>`))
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
  const beforeRefusals = edge.state.messages.length
  assert.equal((await h.request('/giving/portal/copy', portalForm({letter: letter.id, requestId: randomUUID()}, other.cookie))).status, 404)
  await h.command('gift.reverse', {giftId: history.gifts[0].id, reason: 'Gift returned'})
  const voided = await h.request(path, {as})
  assert.equal(voided.status, 409)
  assert.match(await voided.text(), /This document is void/)
  assert.equal((await h.request('/giving/portal/copy', portalForm({letter: letter.id, requestId: randomUUID()}, as))).status, 409)
  assert.equal(edge.state.messages.length, beforeRefusals)
 }, edge.options)
}

export async function receiptFallbackJourney({managed}) {
 const edge = portalTestEdge()
 const relay = 'https://relay.example.test/send'
 const options = managed ? {
  bindings: {...edge.options.bindings, MAIL_PROVIDER: 'rer', MAIL_RELAY_URL: relay},
  outbound: async request => {
   if (request.url !== relay) return edge.options.outbound(request)
   edge.state.messages.push(await request.json())
   return Response.json({messageId: `<receipt-${edge.state.messages.length}@relay.example.test>`}, {status: 202})
  },
 } : edge.options
 const organisation = managed ? settings.organisation : 'Riverbend 閱讀協會'

 await run(async h => {
  await h.command('settings.update', {...settings, organisation, version: (await h.get('/api/coffer/settings')).version})
  const person = await paidPortalPlan(h, edge)
  const history = await h.get('/api/coffer/donors/' + person.id)
  const {letters: [letter]} = await h.get('/api/coffer/letters/' + history.letters[0].batch_id)
  assert.equal(letter.delivery_status, 'submitted')
  assert.equal(edge.state.messages.length, 1)
  const [message] = edge.state.messages
  assert.equal(message.attachments, undefined)
  const body = message.text ?? message.content.find(part => part.type === 'text/plain').value
  for (const expected of [`Receipt ${letter.receipt_year}-${letter.receipt_sequence}`, '$25.00', organisation, settings.noneStatement, h.origin + '/giving/portal']) {
   assert.ok(body.includes(expected), `Receipt email includes ${expected}`)
  }
  const html = message.html ?? message.content.find(part => part.type === 'text/html').value
  assert.ok(html.includes(`href="${h.origin}/giving/portal"`))

  const {cookie: as} = await signInPortal(h, email, edge.state.messages)
  const path = '/giving/portal/document?letter=' + encodeURIComponent(letter.id)
  const response = await h.request(path, {as})
  assert.equal(response.status, 200)
  if (managed) {
   assert.equal(response.headers.get('content-type'), 'application/pdf')
   const {pages} = await readPrintPdf(Buffer.from(await response.arrayBuffer()))
   assert.ok(pages.flatMap(page => page.text.map(line => line.text)).join(' ').includes(settings.noneStatement))
  } else {
   assert.match(response.headers.get('content-type'), /^text\/html/)
   assert.match(response.headers.get('content-disposition'), /attachment; filename="[^"]+\.html"/)
   assert.ok((await response.text()).includes(organisation))
  }
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const resubmission = await h.request('/giving/portal/copy', portalForm({letter: letter.id, requestId: randomUUID()}, as))
  assert.equal(resubmission.status, 303, await resubmission.text())
  const copy = edge.state.messages.at(-1)
  assert.equal(copy.attachments, undefined)
  assert.equal(copy.text ?? copy.content.find(part => part.type === 'text/plain').value, body)
 }, options)
}
