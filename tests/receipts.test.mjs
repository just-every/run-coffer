import {receiptRulesJourney} from './receipt-rules-journey.mjs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {run,donor,reviewed} from './harness.mjs'

const gift=(h,donorId,amount,receivedOn='2025-08-10',extra={})=>h.command('gift.record',{donorId,amount,receivedOn,method:'check',goods:'none',...extra})

test('RCPT-001: online gift receipts attach the same approved PDF donors can download privately',async()=>{const {receiptPdfJourney}=await import('./receipt-pdf-journey.mjs');await receiptPdfJourney()})
test('RCPT-001: managed mail keeps the receipt email and offers the PDF in the portal',async()=>{const {receiptFallbackJourney}=await import('./receipt-pdf-journey.mjs');await receiptFallbackJourney({managed:true})})
test('RCPT-001: characters outside the PDF font stay intact in the email and printable portal download',async()=>{const {receiptFallbackJourney}=await import('./receipt-pdf-journey.mjs');await receiptFallbackJourney({managed:false})})

test('RCPT-002 RCPT-006: approved receipts survive marketing opt-outs, send once, track delivery and route bounces to print',async()=>{const {receiptDeliveryJourney}=await import('./receipt-delivery-journey.mjs');await receiptDeliveryJourney()})

test('a calendar-year statement itemizes every unreversed gift and totals deductible giving',()=>run(async h=>{
 await reviewed(h)
 const ana=await donor(h,'Ana Diaz',{email:null})
 const tributeGift=await gift(h,ana.id,'150','2025-03-01',{goods:'provided',goodsValue:'60',goodsDescription:'gala dinner'})
 await h.command('tribute.record',{giftId:tributeGift.id,kind:'memory',honoree:'Leela Diaz',notifiedName:'Mira Diaz'})
 await gift(h,ana.id,'25.50','2025-12-31')
 await gift(h,ana.id,'900','2024-12-31')
 const reversed=await gift(h,ana.id,'80','2025-06-01')
 await h.command('gift.reverse',{giftId:reversed.id,reason:'Check returned'})
 const b=await h.command('ack.prepareStatements',{year:2025})
 assert.equal(b.totalCents,17550)
 const d=await h.get(`/api/coffer/letters/${b.id}`),l=d.letters[0]
 assert.equal(l.amount_cents,17550)
 assert.match(l.body,/Total gifts: \$175\.50/)
 assert.equal(l.body.match(/Dear Ana Diaz/g).length,1,'One letter per statement, never a letter per gift')
 assert.deepEqual(l.body.match(/^\d+\. .+$/gm).map(line=>line.split(' · ')[0]),['1. March 1, 2025','2. December 31, 2025'],'Each gift is listed once')
 assert.match(l.body,/Total deductible portion: \$115\.50/)
 assert.match(l.body,/March 1, 2025/);assert.match(l.body,/December 31, 2025/)
 assert.match(l.body,/gala dinner worth \$60\.00/)
 assert.doesNotMatch(l.body,/\$900\.00|\$80\.00/)
 assert.equal(JSON.parse(l.statement_gifts).length,2)
 assert.equal(JSON.parse(l.statement_gifts).find(g=>g.id===tributeGift.id).tribute.honoree,'Leela Diaz')
 assert.ok(l.body.includes('Leela Diaz'))
 await h.command('ack.approve',{batchId:b.id,version:1})
 const sent=await h.command('ack.send',{batchId:b.id,version:2})
 assert.equal(sent.print,1)
 assert.equal((await h.get(`/api/coffer/donors/${ana.id}`)).letters[0].statement_year,2025)
 const print=await h.request(`/app/letters/${b.id}/print`);assert.equal(print.status,200);assert.match(await print.text(),/Total gifts: \$175\.50/)
 await h.command('ack.prepareStatements',{year:2025},{status:409})
 await gift(h,ana.id,'10','2025-11-01')
 const changed=await h.request(`/app/letters/${b.id}/print`);assert.equal(changed.status,409)
}))


test('RCPT-005: written acknowledgments, quid pro quo, frozen token exceptions, religious and property receipts',receiptRulesJourney)

test('RCPT-007 / RCPT-010: reviewed thank-you templates by kind and campaign, checked facts, precedence and the version on every letter',async()=>{const {letterTemplatesJourney}=await import('./letter-templates-journey.mjs');await letterTemplatesJourney()})

test('RCPT-008: annual receipt numbers, half-refund corrections, voided reversals, property custody and approved corrected delivery',async()=>{const {receiptCorrectionsJourney}=await import('./receipt-corrections-journey.mjs');await receiptCorrectionsJourney()})

test('RCPT-011: versioned gift thank-yous, role boundaries, separate soft-credit queue, sender acceptance and bounce recovery',async()=>{const {receiptStatusJourney}=await import('./receipt-status-journey.mjs');await receiptStatusJourney()})

test('RCPT-009: household postal appeals freeze consenting addressees, distinct hard gifts, piece counts and version guards',async()=>{const {householdMailJourney}=await import('./household-mail-journey.mjs');await householdMailJourney()})


test('RCPT-004: January statements, migration benefit facts, approved copy delivery and corrected reissues',async()=>{const {annualStatementsJourney}=await import('./annual-statements-journey.mjs');await annualStatementsJourney()})

test('COMM-007: frozen asks, coded batch replies, mailing results and inherited household custody',async()=>{const {mailAppealsJourney}=await import('./mail-appeals-journey.mjs');await mailAppealsJourney()})

test('RCPT-012: saved waiting gifts, read-only report filters and reviewed source acknowledgment links',async()=>{
 const {acknowledgmentFiltersJourney}=await import('./acknowledgment-filters-journey.mjs')
 await acknowledgmentFiltersJourney()
 const {importAcknowledgmentJourney}=await import('./import-ack-journey.mjs')
 await importAcknowledgmentJourney()
})


test('RCPT-003: PDF letters, Avery labels, envelopes, Word merge, reviewed donor copies and tracked postal delivery',async()=>{
 const {printFormatsJourney}=await import('./print-formats-journey.mjs');await printFormatsJourney()
 const {singleLettersJourney}=await import('./single-letters-journey.mjs');await singleLettersJourney()
 const {postalDeliveryJourney}=await import('./postal-delivery-journey.mjs');await postalDeliveryJourney()
})
