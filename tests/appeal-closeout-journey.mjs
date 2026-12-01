import assert from 'node:assert/strict'
import { withBrowserWorker } from './browser-worker.mjs'
import { donor, run } from './harness.mjs'
import { quickbooksEdge } from './quickbooks/edge.mjs'
import { connectQuickbooks } from './quickbooks/journey.mjs'

export async function appealCloseoutJourney() {
 const edge = quickbooksEdge({readingChargeId:'ch_CofferReadingCloseout'})
 await run(async h => {
  const renewed = await donor(h,'Avery Chen')
  const lapsed = await donor(h,'Blair Ortiz')
  const newDonor = await donor(h,'Casey Rivera')
  const other = await donor(h,'Devon Patel')
  await h.command('consent.record',{donorIds:[renewed.id,lapsed.id,newDonor.id],channel:'email',status:'granted',
   method:'paper form',evidence:'Synthetic appeal consent',capturedOn:'2025-01-01'})
  const { timezone } = await h.get('/api/coffer/settings')
  const complete = async (name,costCents) => {
   const run = await h.command('appeal.prepare',{name,channel:'email',costCents})
   await h.command('appeal.approve',{appealId:run.id,version:1})
   await h.command('appeal.export',{appealId:run.id,version:2})
   const { appeal } = await h.get('/api/coffer/appeals/'+run.id)
   const sentOn = new Intl.DateTimeFormat('en-CA',{timeZone:timezone}).format(new Date(appeal.exported_at))
   await h.command('appeal.markSent',{appealId:run.id,version:3,sentOn})
   return run
  }
  const oldest = await complete('Winter appeal',0)
  const earlier = await complete('Spring appeal 2025',102)
  const draft = await h.command('appeal.prepare',{name:'Unsent draft',channel:'email'})
  const current = await complete('Spring appeal 2026',201)
  const gift = (donor,run,amountCents,fields) => h.command('gift.record',{
   donorId:donor.id,appeal:run.code,amountCents,receivedOn:'2026-09-01',method:'check',goods:'none',...fields,
  })
  const split = (donor,run,reading,meals) => gift(donor,run,reading+meals,{
   allocations:[{fund:'Reading',amountCents:reading},{fund:'Meals',amountCents:meals}],
  })
  await split(renewed,earlier,3001,2002)
  await gift(lapsed,earlier,7000,{fund:'Reading'})
  await split(renewed,current,1200,3401)
  const reversed = await split(lapsed,current,1102,1503)
  const reversal = await h.command('gift.reverse',{giftId:reversed.id,reason:'Returned check'})

  const batch = await h.command('giftBatch.create',{name:'Spring reply checks',expectedCents:2901,
   receivedOn:'2026-09-01',fund:'Reading',method:'check'})
  const matched = await h.command('giftBatch.add',{batchId:batch.id,version:1,donorId:newDonor.id,amountCents:2501,
   goods:'none',reference:'101',appeal:current.code})
  await h.command('giftBatch.add',{batchId:batch.id,version:2,donorId:other.id,amountCents:400,goods:'none',reference:'102'})
  await h.command('giftBatch.close',{batchId:batch.id,version:3})

  const path = '/app/appeals/'+current.id+'/closeout'
  const { response } = await connectQuickbooks(h,edge)
  assert.equal(response.status,303,await response.text())
  const qbo = '/api/coffer/payments/quickbooks'
  await h.api(qbo+'/mapping',{version:0,bank:'checking',stripe:'stripe',fees:'fees',
   funds:{Reading:{accountId:'reading',classId:'reading-class'},Meals:{accountId:'meals',classId:'meals-class'},
    Housing:{accountId:'housing',classId:'housing-class'}}})
  const { postings } = await h.api(qbo+'/batch/'+batch.id+'/post',{confirm:'yes'})
  assert.equal(postings[0].state,'posted')
  const externalId = postings[0].external_id
  const member = await h.person('closeout-member@example.test')
  assert.equal((await h.request(path,{as:member.cookie})).status,403)
  const admin = await h.person('closeout-admin@example.test','admin')
  const adminReport = await h.request(path,{as:admin.cookie})
  assert.equal(adminReport.status,200)
  assert.ok((await adminReport.text()).includes(`href="/app/payouts/batches/${batch.id}">QuickBooks Online ${externalId}`))
  assert.equal((await h.request('/app/payouts/batches/'+batch.id,{as:admin.cookie})).status,200)
  const signedOut = await h.request(path,{as:''})
  assert.equal(signedOut.status,303)
  assert.match(signedOut.headers.get('location'),/^\/signin/)
  assert.equal((await h.request('/app/appeals/'+draft.id+'/closeout')).status,404)
  for (const id of [draft.id,current.id]) assert.equal((await h.request(path+'?earlier='+id)).status,400)
  assert.match(await (await h.request('/app/appeals/'+oldest.id+'/closeout')).text(),/No earlier completed appeal/)

  await withBrowserWorker(h,async(context,origin)=>{
   const page = await context.newPage()
   const table = page.getByRole('table',{name:'Net dollars by fund'})
   const renewal = page.getByRole('region',{name:'Donor renewal'})
   const cohort = name => renewal.locator('section').filter({has:page.getByRole('heading',{name,exact:true})})
   const cells = (within,name) => within.getByRole('row').filter({has:page.getByRole('rowheader',{name,exact:true})})
    .getByRole('cell').allTextContents()
   const trace = fund => page.getByRole('region',{name:fund,exact:true})
   const assertReport = async () => {
    assert.deepEqual(await cells(table,'Reading'),['$100.01','$37.01'])
    assert.deepEqual(await cells(table,'Meals'),['$20.02','$34.01'])
    assert.deepEqual(await cells(table,'Total net gifts'),['$120.03','$71.02'])
    assert.deepEqual(await cells(table,'Appeal cost'),['$1.02','$2.01'])
    assert.deepEqual(await cells(table,'Net return'),['$119.01','$69.01'])
    assert.deepEqual(await cohort('Renewed (1)').getByRole('link').allTextContents(),['Avery Chen'])
    assert.deepEqual(await cohort('Lapsed (1)').getByRole('link').allTextContents(),['Blair Ortiz'])
    assert.match(await renewal.innerText(),/1 of 2 donors from Spring appeal 2025 renewed \(50%\)/)
    assert.deepEqual(await trace('Meals').locator('tbody td:last-child').allTextContents(),Array(4).fill('Unmatched'))
    for (const [fund,amount] of [['Reading','-$11.02'],['Meals','-$15.03']]) {
     const correction = trace(fund).getByRole('row').filter({hasText:reversal.id})
     assert.deepEqual((await correction.getByRole('cell').allTextContents()).slice(1),[amount,'Unmatched'])
     assert.equal(await correction.getByRole('link').getAttribute('href'),'/app/donors/'+lapsed.id+'#gift-'+reversal.id)
    }
    const matchedRow = trace('Reading').getByRole('row').filter({hasText:matched.entryId})
    assert.equal(await matchedRow.getByRole('cell').nth(1).textContent(),'$25.01')
    assert.equal(await matchedRow.getByRole('link',{name:'QuickBooks Online '+externalId}).getAttribute('href'),
     '/app/payouts/quickbooks/batch/'+batch.id)
    assert.equal(await page.getByText('Devon Patel',{exact:true}).count(),0)
   }
   for (const width of [1440,390]) {
    await page.setViewportSize({width,height:1000})
    await page.goto(origin+'/app/appeals/'+current.id)
    await page.getByRole('link',{name:'Open appeal closeout report'}).click()
    await page.getByRole('heading',{name:'Appeal closeout report',exact:true}).waitFor()
    const picker = page.getByLabel('Earlier appeal')
    assert.deepEqual(await picker.locator('option').evaluateAll(options=>options.map(option=>option.value)),[earlier.id,oldest.id])
    assert.equal(await picker.inputValue(),earlier.id)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Report fits at '+width)
    await assertReport()
   }
   const picker = page.getByLabel('Earlier appeal')
   await picker.selectOption(oldest.id)
   await page.getByRole('button',{name:'Compare appeals'}).click()
   await page.waitForURL('**/closeout?earlier='+oldest.id)
   assert.deepEqual(await cells(table,'Total net gifts'),['$0.00','$71.02'])
   await picker.selectOption(earlier.id)
   await page.getByRole('button',{name:'Compare appeals'}).click()
   await page.waitForURL('**/closeout?earlier='+earlier.id)
   const posting = await page.getByRole('link',{name:'QuickBooks Online '+externalId}).getAttribute('href')
   const source = await context.newPage()
   await source.goto(origin+posting)
   await source.getByRole('heading',{name:'QuickBooks deposit',exact:true}).waitFor()
   const reversalLink = await trace('Meals').getByRole('row').filter({hasText:reversal.id}).getByRole('link').getAttribute('href')
   await source.goto(origin+reversalLink)
   await source.locator('#gift-'+reversal.id).waitFor()
   await source.close()
   await page.emulateMedia({media:'print'})
   assert.equal(await page.getByRole('navigation',{name:'Report controls',includeHidden:true}).isVisible(),false)
   assert.ok(await renewal.isVisible())
   assert.ok(await table.isVisible())
   assert.ok(await trace('Meals').isVisible())
   await assertReport()
   const pdf = await page.pdf({preferCSSPageSize:true,displayHeaderFooter:false})
   assert.equal(pdf.subarray(0,5).toString(),'%PDF-')
   assert.equal(edge.requests.length,1,'Reading and printing the report submits no accounting changes')

   // Move in one attributed charge, then sync the real payout and refund paths.
   const charge = edge.charges[0]
   const customer = {id:'cus_ReadingCloseout',object:'customer',created:charge.created,
    name:charge.billing_details.name,email:charge.billing_details.email}
   const input = {customers:[{object:'list',data:[customer],has_more:false}],charges:[{object:'list',data:[{
    ...charge,customer:customer.id,
    metadata:{...charge.metadata,appeal:current.code},
   }],has_more:false}],noGoodsOrServices:true}
   const imports = '/api/coffer/imports/'
   const plan = await h.api(imports+'preview',input)
   let job = await h.api(imports+'apply',{...input,fingerprint:plan.fingerprint})
   while (job.state !== 'completed') job = await h.api(imports+'resume',{id:job.id})
   const payoutId = edge.payout.id, payout = qbo+'/payout/'+payoutId
   await h.api('/api/coffer/payments/sync',{payoutId})
   const refundRow = trace('Reading').getByRole('row').filter({hasText:'txn_qbo_refund'})
   edge.refuse = body => body.PrivateNote.startsWith('Coffer refund ')
   const failed = await h.api(payout+'/post',{confirm:'yes'})
   assert.equal(failed.postings.find(p=>p.source_id==='txn_qbo_refund').state,'failed')
   await page.reload()
   assert.deepEqual((await refundRow.getByRole('cell').allTextContents()).slice(1),['-$25.00','Unmatched'])
   edge.refuse = false
   const posted = await h.api(payout+'/post',{confirm:'yes'})
   const journal = posted.postings.find(p=>p.source_id==='txn_qbo_refund')
   const deposit = posted.postings.find(p=>p.source_id===payoutId)
   assert.equal(journal.state,'posted')
   assert.equal(deposit.state,'posted')
   const requests = edge.requests.length
   await page.reload()
   assert.deepEqual(await cells(table,'Reading'),['$100.01','$112.01'])
   assert.deepEqual(await cells(table,'Total net gifts'),['$120.03','$146.02'])
   assert.equal(await trace('Reading').getByRole('link',{name:'QuickBooks Online '+deposit.external_id}).count(),1)
   const journalLink = refundRow.getByRole('link',{name:'QuickBooks Online '+journal.external_id})
   assert.equal(await journalLink.getAttribute('href'),'/app/payouts/quickbooks/payout/'+payoutId+'#adjustment-txn_qbo_refund')
   await journalLink.click()
   await page.locator('#adjustment-txn_qbo_refund').getByText('posted · QuickBooks entry '+journal.external_id).waitFor()
   assert.equal(edge.requests.length,requests,'Following the saved journal link submits no accounting changes')
  })
 },{bindings:{QBO_CLIENT_ID:'synthetic-coffer-1701',QBO_CLIENT_SECRET:'synthetic-coffer-1702',QBO_SANDBOX:'true',
  STRIPE_SECRET_KEY:'synthetic-coffer-1704'},outbound:edge.outbound})
}
