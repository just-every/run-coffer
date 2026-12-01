import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash,createHmac} from 'node:crypto'
import {run} from './harness.mjs'
import {parseCsv} from './exports-journey.mjs'
import {fixedNow} from './fixed-clock.mjs'
import {paymentAdjustmentsJourney} from './payment-adjustments-journey.mjs'

const secret='synthetic-coffer-1700',at=Date.parse(fixedNow)/1000
const charge=(id,amount,fund,email,fee)=>({id,object:'charge',paid:true,status:'succeeded',amount,currency:'usd',created:at,metadata:{fund},billing_details:{name:email.split('@')[0],email},balance_transaction:'txn_'+id,amount_refunded:0,fee})
const a=charge('ch_reading',10000,'Reading','maria@example.test',320),b=charge('ch_meals',5000,'Meals','jonah@example.test',175)
const refund={id:'re_reading',object:'refund',status:'succeeded',charge:a.id,balance_transaction:'txn_refund'}
const transaction=(c)=>({id:c.balance_transaction,type:'charge',source:c.id,amount:c.amount,fee:c.fee,net:c.amount-c.fee,currency:'usd',created:at})
const entries=[transaction(a),transaction(b),{id:'txn_refund',type:'refund',source:refund,amount:-2500,fee:0,net:-2500,currency:'usd',created:at}]
const dispute={id:'dp_reading',charge:a.id,balance_transactions:[{id:'txn_dispute',type:'adjustment',source:'dp_reading',amount:-5000,fee:1500,net:-6500,currency:'usd',created:at}]}
const payout={id:'po_fund_split',status:'paid',arrival_date:at,amount:12005,currency:'usd',automatic:true,reconciliation_status:'completed'}
const manualCharge=charge('ch_manual',6000,'Reading','emily@example.test',210)
const manualEntry={...transaction(manualCharge),status:'available',available_on:at}
const manualPayout={id:'po_manual',status:'paid',created:at+1,arrival_date:at+1,amount:5790,currency:'usd',automatic:false}

async function deliver(h,id,type,objectId,{bad=false}={}) {
 const raw=JSON.stringify({id,type,data:{object:{id:objectId}}}),timestamp=Date.parse(fixedNow)/1000
 const sig=createHmac('sha256',bad?'invalid':secret).update(`${timestamp}.${raw}`).digest('hex')
 return h.mf.dispatchFetch(h.origin+'/api/coffer/giving/webhook',{method:'POST',headers:{host:new URL(h.origin).host,'stripe-signature':`t=${timestamp},v1=${sig}`},body:raw})
}

test('DONOR-003 / FIN-003 / FIN-004 / PAY-003 / PAY-004: signed Stripe gifts, staff refunds, disputes, receipts and fees reconcile and post once after approval',async()=>{
 let proposal=null,submissions=0,evidenceHash='',approved=false,providerCalls=0
 const outbound=async request=>{
  providerCalls++
  const u=new URL(request.url),path=u.pathname
  if(u.hostname==='api.stripe.com') {
   if(path==='/v1/charges/'+a.id)return Response.json(a)
   if(path==='/v1/charges/'+b.id)return Response.json(b)
   if(path==='/v1/charges/'+manualCharge.id)return Response.json(manualCharge)
   if(path==='/v1/refunds/'+refund.id)return Response.json(refund)
   if(path==='/v1/disputes/'+dispute.id)return Response.json(dispute)
   if(path==='/v1/payouts/'+payout.id)return Response.json(payout)
   if(path==='/v1/payouts/'+manualPayout.id)return Response.json(manualPayout)
   if(path==='/v1/balance_transactions/'+manualEntry.id)return Response.json(manualEntry)
   if(path==='/v1/balance_transactions') {
    assert.equal(u.searchParams.get('payout'),payout.id)
    // Exercise the provider pagination cursor rather than truncating at page 1.
    return Response.json(u.searchParams.has('starting_after')?{data:entries.slice(1),has_more:false}:{data:entries.slice(0,1),has_more:true})
   }
   const txn=entries.find(row=>path==='/v1/balance_transactions/'+row.id)
   if(txn)return Response.json(txn)
  } else if(u.hostname==='pantry.example.test') {
   assert.match(request.headers.get('authorization'),/^Bearer pantry_agent_/)
   if(path==='/api/pantry/agent/context')return Response.json({accounts:['bank','fees','reading','meals'].map(id=>({id,type:id==='bank'?'asset':id==='fees'?'expense':'income',subtype:id==='bank'?'bank':'other',active:1,revision:'revision-1'})),documents:[{id:'doc_payout',sha256:evidenceHash}],proposals:proposal?[proposal]:[]})
   if(path==='/api/pantry/agent/proposals'&&request.method==='POST') {
    submissions++
    const input=await request.json(),lines=input.payload.lines
    const value=x=>Math.round(Number(x)*100)
    assert.equal(lines.reduce((s,l)=>s+value(l.debit)-value(l.credit),0),0)
    assert.deepEqual(lines.filter(l=>['reading','meals'].includes(l.accountId)).map(l=>[l.accountId,l.credit]),[['meals','50.00'],['reading','75.00']])
    assert.match(lines.find(l=>l.accountId==='reading').memo,/Purpose restricted: Literacy instruction/ )
    assert.equal(lines.find(l=>l.accountId==='bank').debit,'120.05')
    assert.equal(lines.filter(l=>l.accountId==='fees').reduce((s,l)=>s+value(l.debit),0),495)
    proposal={...input,id:'proposal_coffer',status:'proposed'}
    return Response.json(proposal)
   }
   if(path==='/api/pantry/agent/proposals/proposal_coffer')return Response.json({...proposal,status:approved?'approved':'proposed',result_kind:approved?'journal':null,result_id:approved?'journal_posted':null})
  }
  assert.fail(`Unexpected provider request ${request.method} ${u.origin}${path}`)
 }
 const bindings={STRIPE_SECRET_KEY:'synthetic-coffer-1608',STRIPE_WEBHOOK_SECRET:secret,PANTRY_ORIGIN:'https://pantry.example.test',PANTRY_AGENT_TOKEN:'pantry_agent_'+'a'.repeat(43),PANTRY_DEPOSIT_ACCOUNT:'bank',PANTRY_FEE_ACCOUNT:'fees',PANTRY_FUND_ACCOUNTS:JSON.stringify({Reading:'reading',Meals:'meals'}),PANTRY_FUND_CLASSES:JSON.stringify({Reading:'Literacy program'}),QBO_ACCOUNT_NAMES:JSON.stringify({bank:'Checking',fees:'Stripe fees',reading:'Reading donations',meals:'Meals donations'})}
 await run(async h=>{
  await h.command('fund.define',{name:'Reading',restriction:'purpose',detail:'Literacy instruction'})
  assert.equal((await deliver(h,'evt_bad','charge.succeeded',a.id,{bad:true})).status,400)
  assert.equal((await h.get('/api/coffer/donors')).total,0)
  for(const c of [a,b])assert.equal((await deliver(h,'evt_'+c.id,'charge.succeeded',c.id)).status,200)
  const donors=(await h.get('/api/coffer/donors')).donors,maria=donors.find(d=>d.email==='maria@example.test')
  const before=await h.get('/api/coffer/donors/'+maria.id),original=before.gifts[0]
  await h.command('donor.update',{donorId:maria.id,version:before.donor.version,name:before.donor.name,email:before.donor.email,household:'Maria household'})
  const householdId=(await h.get('/api/coffer/donors/'+maria.id)).donor.household_id
  const household=()=>h.get('/api/coffer/households/'+householdId)
  assert.equal((await household()).totals.moneyCents,10000)
  assert.equal(original.amount_cents,10000)
  const recognized=donors.find(d=>d.email==='jonah@example.test')
  await h.command('softCredit.record',{giftId:original.id,donorId:recognized.id,amount:'100'})
  const due=new Date(Date.parse(fixedNow)+7*86400000).toISOString().slice(0,10)
  const pledge=await h.command('pledge.create',{donorId:maria.id,amount:'100',fund:'Reading',pledgedOn:original.received_on,installments:[{dueOn:due,amount:'100'}]})
  await h.command('pledge.match',{giftId:original.id,installmentId:pledge.installments[0].id})
  for(const event of ['evt_refund','evt_refund','evt_refund_other_id'])assert.equal((await deliver(h,event,'refund.created',refund.id)).status,200)
  const after=await h.get('/api/coffer/donors/'+maria.id)
  assert.equal(after.totals.lifetimeCents,7500)
  assert.equal((await household()).totals.moneyCents,7500,'DONOR-003: refund reduces one ledger gift, with no duplicate adjustment gift')
  assert.equal(after.pledges[0].remaining_cents,2500)
  assert.equal((await h.get('/api/coffer/donors/'+recognized.id)).giftDepth.recognitionCents,7500)
  assert.deepEqual(after.gifts.find(g=>g.id===original.id),{...original,reversed_by:null},'The original gift is immutable')
  assert.equal(after.gifts.filter(g=>g.kind==='reversal').length,1)
  assert.match(await (await h.request('/app')).text(),/\$125\.00/,'Today includes contribution refunds and leaves processing fees separate')
  await h.command('gift.reverse',{giftId:original.id,reason:'Refund already recorded by Stripe'},{status:409})
  assert.equal((await deliver(h,'evt_failed','charge.failed','ch_failed')).status,200)
  assert.equal((await deliver(h,'evt_payout','payout.paid',payout.id)).status,200)
  const view=await h.get('/api/coffer/payments/'+payout.id)
  assert.equal(view.payout.matched_cents,12005)
  assert.equal(view.payout.amount_cents,12005)
  assert.equal(view.lines.length,3)
  assert.deepEqual(view.splits.map(s=>[s.fund,s.gross_cents,s.fee_cents,s.net_cents]),[['Meals',5000,175,4825],['Reading',7500,320,7180]])
  const feeReport=await h.get('/api/coffer/payments/fees?payoutId='+payout.id)
  assert.deepEqual(feeReport.totals,{gross_cents:12500,fee_cents:495,net_cents:12005},'PAY-004: actual fees and refunds reconcile to the payout')
  assert.deepEqual(feeReport.byFund.map(r=>[r.id,r.gross_cents,r.fee_cents,r.net_cents]),view.splits.map(r=>[r.fund,r.gross_cents,r.fee_cents,r.net_cents]))
  assert.deepEqual(feeReport.byForm,[{id:null,name:'No recorded giving form',...feeReport.totals}],'Imported payments are never assigned a guessed checkout form')
  assert.equal(feeReport.payouts[0].difference_cents,0)
  assert.equal((await h.get('/api/coffer/payments')).failures.length,1)
  for(const endpoint of ['/app/payouts','/app/payouts/'+payout.id])assert.equal((await h.request(endpoint)).status,200)
  assert.equal((await h.request('/api/coffer/payments/'+payout.id,{as:''})).status,401)
  const member=await h.person('bookkeeper@example.test')
  await h.api('/api/coffer/payments/sync',{payoutId:payout.id},{as:member.cookie,status:403})
  const badOrigin=await h.request('/api/coffer/payments/sync',{method:'POST',body:{payoutId:payout.id},headers:{origin:'https://evil.example'}})
  assert.equal(badOrigin.status,403)
  const csv=await (await h.request('/api/coffer/payments/'+payout.id+'/evidence.csv')).text()
  evidenceHash=createHash('sha256').update(csv).digest('hex')
  const pending=await h.api('/api/coffer/payments/'+payout.id+'/post',{documentId:'doc_payout'})
  assert.equal(pending.state,'proposed')
  assert.equal(pending.external_id,null)
  const pendingAgain=await h.api('/api/coffer/payments/'+payout.id+'/post',{})
  assert.equal(pendingAgain.state,'proposed')
  assert.equal(submissions,1)
  approved=true
  const posted=await h.api('/api/coffer/payments/'+payout.id+'/post',{})
  assert.equal(posted.state,'posted')
  assert.equal(posted.external_id,'journal_posted')
  await h.api('/api/coffer/payments/'+payout.id+'/post',{})
  await h.api('/api/coffer/payments/sync',{payoutId:payout.id})
  assert.equal(submissions,1)
  const qbo=await h.request('/api/coffer/payments/'+payout.id+'/qbo.csv')
  assert.equal(qbo.status,200)
  const singlePayout=parseCsv(await qbo.text())
  assert.ok(singlePayout.some(row=>row['Account Name']==='Reading donations'))
  assert.equal((await h.request('/api/coffer/payments/'+payout.id+'/journal.iif')).status,200)
  await h.api('/api/coffer/payments/sync',{payoutId:manualPayout.id})
  assert.equal((await h.get('/api/coffer/payments/'+manualPayout.id)).payout.complete,0)
  const month=new Date(at*1000).toISOString().slice(0,7),from=month+'-01',to=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).toISOString().slice(0,10)
  const period=`/api/coffer/payments/journal?from=${from}&to=${to}`
  await h.get(period,{status:409}) // An unmatched deposit cannot disappear from the month's books.
  await h.get(period,{as:member.cookie,status:403})
  await h.get(period,{as:'',status:401})
  await h.get('/api/coffer/payments/journal?from=2026-99-01&to=2026-09-30',{status:400})
  await h.get('/api/coffer/payments/journal?from=2026-09-30&to=2026-09-01',{status:400})
  await h.get(period+'&format=pdf',{status:400})
  await h.api('/api/coffer/payments/'+manualPayout.id+'/match',{entryIds:manualEntry.id,confirm:'no'},{status:400})
  const manual=await h.api('/api/coffer/payments/'+manualPayout.id+'/match',{entryIds:manualEntry.id,confirm:'yes'})
  assert.equal(manual.payout.complete,1)
  assert.equal(manual.payout.matched_cents,5790)
  const sameManual=await h.api('/api/coffer/payments/'+manualPayout.id+'/match',{entryIds:manualEntry.id,confirm:'yes'})
  assert.equal(sameManual.lines.length,1)
  const createBatch=async(name,method,receivedOn,expected,gifts,close=true)=>{
   const batch=await h.command('giftBatch.create',{name,method,receivedOn,expected})
   let version=batch.version
   for(const [fund,amount] of gifts){
    const row=await h.command('giftBatch.add',{batchId:batch.id,version,donorId:recognized.id,fund,amount,reference:`${name} ${version}`,goods:'none'})
    version=row.version
   }
   if(close)await h.command('giftBatch.close',{batchId:batch.id,version})
   return batch.id
  }
  const cashDate='2026-10-17',payoutDate=new Date(at*1000).toISOString().slice(0,10)
  const check=await createBatch('October checks','check',from,'10.37',[['Reading','7.23'],['Meals','3.14']])
  const cash=await createBatch('October cash','cash',cashDate,'4.09',[['Reading','4.09']])
  const draft=await createBatch('October draft','cash',from,'2.01',[['Unmapped','2.01']],false)
  await createBatch('September cash','cash','2026-09-30','1.01',[['Unmapped','1.01']])

  const downloadCsv=await h.request(period+'&format=csv'),downloadIif=await h.request(`/app/payouts/journal?from=${from}&to=${to}&format=iif`)
  for(const [file,format] of [[downloadCsv,'csv'],[downloadIif,'iif']]){
   assert.equal(file.status,200)
   assert.equal(file.headers.get('content-disposition'),`attachment; filename="coffer-journal-${from}-${to}.${format}"`)
  }
  const cents=value=>Math.round(Number(value)*100)
  const rows=parseCsv(await downloadCsv.text()).map(row=>({number:row['Journal No'],day:row['Journal Date'],account:row['Account Name'],amount:cents(row.Debits)-cents(row.Credits),memo:row.Description,className:row.Class}))
  const iif=(await downloadIif.text()).split('\r\n')
  const iifRows=iif.filter(line=>/^(TRNS|SPL)\t/.test(line)).map(line=>{
   const [,,,date,account,,amount,number,memo,className]=line.split('\t'),[month,day,year]=date.split('/')
   return {number,day:`${year}-${month}-${day}`,account,amount:cents(amount),memo,className}
  })
  assert.deepEqual(iifRows,rows,'Both formats preserve the same dates, amounts, mappings and journal references')
  const deposits=rows.filter(row=>row.account==='Checking')
  assert.deepEqual(deposits.map(row=>[row.memo,row.day,row.amount]),[
   [`Check batch ${check}`,from,1037],[`Cash batch ${cash}`,cashDate,409],
   [`Stripe payout ${payout.id}`,payoutDate,12005],[`Stripe payout ${manualPayout.id}`,payoutDate,5790],
  ])
  assert.equal(new Set(deposits.map(row=>row.number)).size,4,'Each deposit keeps its own journal reference')
  assert.equal(deposits[2].number,singlePayout[0]['Journal No'],'The period and single-payout exports keep the same reference')
  assert.deepEqual(iif.filter(line=>line.startsWith('TRNS\t')).map(line=>line.split('\t')[7]),deposits.map(row=>row.number))
  assert.equal(iif.filter(line=>line==='ENDTRNS').length,deposits.length)
  const totals={}
  for(const row of rows)totals[row.account]=(totals[row.account]??0)+row.amount
  assert.deepEqual(totals,{'Checking':19241,'Stripe fees':705,'Reading donations':-14632,'Meals donations':-5314})
  for(const deposit of deposits){
   const journal=rows.filter(row=>row.number===deposit.number)
   assert.equal(journal.reduce((sum,row)=>sum+row.amount,0),0,`Balance for ${deposit.memo}`)
   assert.ok(journal.every(row=>row.memo.includes(deposit.memo)))
  }
  assert.deepEqual(rows.filter(row=>row.number===deposits[0].number).slice(1).map(row=>[row.account,row.amount,row.className]),[
   ['Meals donations',-314,'Meals'],['Reading donations',-723,'Literacy program'],
  ])
  assert.deepEqual(rows.filter(row=>row.number===deposits[1].number).slice(1).map(row=>[row.account,row.amount,row.className]),[
   ['Reading donations',-409,'Literacy program'],
  ])
  let ledgerCents=0
  for(const donor of (await h.get('/api/coffer/donors')).donors){
   ledgerCents+=(await h.get('/api/coffer/donors/'+donor.id)).totals.lifetimeCents
  }
  assert.equal(-totals['Reading donations']-totals['Meals donations'],ledgerCents-101,'Deposit income matches the ledger after excluding the September gift')
  if(process.env.COFFER_FIN_BROWSER){const {paymentsBrowser}=await import('./payments-browser.mjs');await paymentsBrowser(h,{from,to,directory:process.env.COFFER_FIN_BROWSER})}
  const throughCash=await h.request(`/api/coffer/payments/journal?from=${cashDate}&to=${cashDate}`)
  assert.equal(throughCash.status,200)
  assert.deepEqual(parseCsv(await throughCash.text()).filter(row=>row.Debits).map(row=>row.Description),[`Cash batch ${cash}`])
  const empty=await h.request('/api/coffer/payments/journal?from=2000-01-01&to=2000-01-31')
  assert.equal((await empty.text()).trim().split('\r\n').length,1,'An empty period has a readable header and no deposits')

  const refused=async (url,status,code,reason)=>{
   for(const format of ['csv','iif']){
    const response=await h.request(`${url}&format=${format}`)
    assert.equal(response.status,status)
    assert.equal(response.headers.get('content-disposition'),null)
    const error=await response.json()
    assert.equal(error.error,code)
    assert.match(error.message,reason)
   }
  }
  await createBatch('Missing fund mapping','cash',cashDate,'1.13',[['Unmapped','1.13']])
  await refused(period,400,'PAYMENT_MAPPING',/Map fund Unmapped/)
  await h.replaceBindings({PANTRY_FUND_ACCOUNTS:JSON.stringify({Reading:'reading',Meals:'meals',Unmapped:'offline'})})
  await refused(period,400,'PAYMENT_MAPPING',/Map QuickBooks account offline/)
  await h.replaceBindings({QBO_ACCOUNT_NAMES:JSON.stringify({...JSON.parse(bindings.QBO_ACCOUNT_NAMES),offline:'Other donations'})})
  // Emulate legacy data the current close command refuses to create.
  const db=await h.mf.getD1Database('DB')
  await db.prepare("UPDATE cf_gift_batches SET status='closed' WHERE id=?").bind(draft).run()
  await refused(period,409,'BATCH_NOT_READY',new RegExp(`${draft} is missing recorded gifts`))
  await db.prepare('DROP TRIGGER cf_batch_closed_update').run()
  await db.prepare('UPDATE cf_gift_batches SET expected_cents=expected_cents+1 WHERE id=?').bind(cash).run()
  await refused(`/api/coffer/payments/journal?from=${cashDate}&to=${to}`,409,'BATCH_NOT_READY',new RegExp(`${cash} does not balance`))
  // A dispute and its win are new financial lines, even after an older payout.
  assert.equal((await deliver(h,'evt_disputed','charge.dispute.created',dispute.id)).status,200)
  assert.equal((await household()).totals.moneyCents,2500,'DONOR-003: dispute reduces the same gift balance')
  dispute.balance_transactions.push({id:'txn_dispute_won',type:'adjustment',source:'dp_reading',amount:5000,fee:-1500,net:6500,currency:'usd',created:at})
  assert.equal((await deliver(h,'evt_won','charge.dispute.closed',dispute.id)).status,200)
  assert.equal((await h.get('/api/coffer/donors/'+maria.id)).totals.lifetimeCents,7500)
  assert.equal((await household()).totals.moneyCents,7500,'DONOR-003: won-dispute reinstatement counts once')
  assert.equal((await household()).totals.gifts.length,1)
  assert.equal((await h.get('/api/coffer/payments/'+payout.id)).payout.matched_cents,12005)
  const allFees=await h.get('/api/coffer/payments/fees')
  assert.deepEqual(allFees.unmatched,{gross_cents:0,fee_cents:0,net_cents:0},'A dispute and its win cancel while remaining visible as unmatched lines')
  assert.equal(allFees.lines.filter(l=>!l.payout_id).length,2)
  assert.equal(allFees.totals.net_cents,17795)
 },{entry:'tests/fixed-clock-worker.ts',bindings,outbound})
 const callsBeforeManaged=providerCalls
 await run(async h=>{
  const reply=await h.api('/api/coffer/payments/sync',{payoutId:payout.id},{status:503})
  assert.equal(reply.error,'not_available')
  assert.match(reply.message,/not available yet/)
  assert.equal((await deliver(h,'evt_managed','charge.succeeded',a.id)).status,503)
  const screen=await h.request('/app/payouts')
  assert.equal(screen.status,200)
  assert.match(await screen.text(),/Stripe and Pantry are not available yet on RER Managed/)
 },{bindings:{...bindings,RER_INSTALLATION_ID:'managed-test',RER_MANAGEMENT_ORIGIN:'https://runeditrun.com'},outbound})
 assert.equal(providerCalls,callsBeforeManaged)
 await paymentAdjustmentsJourney()
})

test('FIN-005: a month of pending ACH, late refunds, offline batches and posted payouts accounts for every cent',async()=>{
 const {donor,reviewed}=await import('./harness.mjs')
 const t=Date.parse(fixedNow)/1000,month=new Date(t*1000).toISOString().slice(0,7),from=month+'-01',to=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).toISOString().slice(0,10)
 const c=charge('ch_reconciliation',10000,'Reading','synthetic-coffer-1501@example.test',300)
 c.created=t
 const bank={id:'pi_synthetic_coffer_1502',status:'processing',amount:4200,currency:'usd',created:t,payment_method_types:['us_bank_account'],metadata:{fund:'Reading'}}
 const paid={id:'po_reconciliation',status:'paid',arrival_date:t,amount:9700,currency:'usd',automatic:true,reconciliation_status:'completed'}
 const tx={id:'txn_reconciliation',source:c.id,type:'charge',amount:10000,fee:300,net:9700,currency:'usd',created:t}
 c.balance_transaction=tx.id
 const re={id:'re_reconciliation',status:'succeeded',charge:c.id,balance_transaction:'txn_reconciliation_refund'}
 const rt={id:re.balance_transaction,source:re,type:'refund',amount:-2500,fee:0,net:-2500,currency:'usd',created:t}
 let approved=false,proposal,hash
 await run(async h=>{
  await reviewed(h)
  assert.equal((await deliver(h,'synthetic-coffer-1503','payment_intent.processing',bank.id,{bad:true})).status,400)
  const path='/api/coffer/payments/reconciliation?from='+from+'&to='+to
  assert.deepEqual((await h.get(path)).pending,[])
  for(const eventId of ['synthetic-coffer-1504','synthetic-coffer-1505'])assert.equal((await deliver(h,eventId,'payment_intent.processing',bank.id)).status,200)
  assert.equal((await h.get('/api/coffer/donors')).total,0,'Processing ACH never fabricates a received gift')
  assert.equal((await deliver(h,'synthetic-coffer-1506','charge.succeeded',c.id)).status,200)
  assert.equal((await deliver(h,'synthetic-coffer-1507','payout.paid',paid.id)).status,200)
  const csv=await (await h.request('/api/coffer/payments/'+paid.id+'/evidence.csv')).text();hash=createHash('sha256').update(csv).digest('hex')
  assert.equal((await h.api('/api/coffer/payments/'+paid.id+'/post',{documentId:'synthetic-coffer-1508'})).state,'proposed')
  approved=true;assert.equal((await h.api('/api/coffer/payments/'+paid.id+'/post',{})).state,'posted')
  assert.equal((await deliver(h,'synthetic-coffer-1509','refund.created',re.id)).status,200)
  const d=await donor(h,'Synthetic Reconciliation Batch')
  const batch=await h.command('giftBatch.create',{name:'Synthetic check deposit',receivedOn:from,fund:'Meals',method:'check',expected:'50'})
  await h.command('giftBatch.add',{batchId:batch.id,version:1,donorId:d.id,amount:'50',reference:'synthetic-coffer-1510',goods:'none'})
  await h.command('giftBatch.close',{batchId:batch.id,version:2})
  const report=await h.get(path)
  assert.deepEqual(report.funds,[{fund:'Meals',ledger_cents:5000,processor_cents:0,deposited_cents:5000,accounting_cents:0,pending_ach_cents:0},{fund:'Reading',ledger_cents:7500,processor_cents:7500,deposited_cents:9700,accounting_cents:9700,pending_ach_cents:4200}])
  for(const f of report.funds)for(const [stage,left,right] of [['ledger_to_processor','ledger_cents','processor_cents'],['processor_to_deposit','processor_cents','deposited_cents'],['deposit_to_accounting','deposited_cents','accounting_cents']])assert.equal(report.differences.filter(d=>d.fund===f.fund&&d.stage===stage).reduce((n,d)=>n+d.amount_cents,0),f[left]-f[right])
  assert.ok(report.differences.some(d=>d.sourceId===rt.id&&d.amount_cents===-2500&&d.explanation.startsWith('Refund after payout')))
  assert.ok(report.differences.some(d=>d.sourceId===batch.id&&d.amount_cents===5000&&d.explanation.startsWith('Unposted')))
  assert.equal(report.pending.length,1)
  await h.get(path,{as:'',status:401})
  const member=await h.person('synthetic-coffer-1511@example.test');await h.get(path,{as:member.cookie,status:403})
  await h.get('/api/coffer/payments/reconciliation?from=2026-02-30&to=2026-03-01',{status:400})
  if(process.env.COFFER_RECON_BROWSER){const {withBrowserWorker}=await import('./browser-worker.mjs');const {mkdir}=await import('node:fs/promises');await mkdir(process.env.COFFER_RECON_BROWSER,{recursive:true});await withBrowserWorker(h,async(context,origin)=>{const page=await context.newPage();for(const width of [1440,390]){await page.setViewportSize({width,height:1000});await page.goto(origin+path.replace('/api/coffer/payments','/app/payouts'));await page.getByRole('heading',{name:'By fund',exact:true}).waitFor();assert.match(await page.locator('main').innerText(),/Pending ACH/);assert.match(await page.locator('main').innerText(),/Refund after payout/);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:process.env.COFFER_RECON_BROWSER+'/FIN-005-'+width+'.png',fullPage:true})}await page.close()})}
  bank.status='succeeded';assert.equal((await deliver(h,'synthetic-coffer-1512','payment_intent.succeeded',bank.id)).status,200)
  assert.equal((await h.get(path)).pending.length,0)
  const empty=await h.get('/api/coffer/payments/reconciliation?from=2000-01-01&to=2000-01-31');assert.deepEqual(empty.funds,[])
 },{entry:'tests/fixed-clock-worker.ts',bindings:{STRIPE_SECRET_KEY:'synthetic-coffer-1513',STRIPE_WEBHOOK_SECRET:secret,PANTRY_ORIGIN:'https://pantry.example.test',PANTRY_AGENT_TOKEN:'pantry_agent_'+Buffer.from('synthetic-coffer-1514').toString('hex'),PANTRY_DEPOSIT_ACCOUNT:'bank',PANTRY_FEE_ACCOUNT:'fees',PANTRY_FUND_ACCOUNTS:JSON.stringify({Reading:'reading'})},outbound:async request=>{
  const u=new URL(request.url)
  if(u.hostname==='api.stripe.com'){
   const objects=[c,bank,paid,tx,re,rt],object=objects.find(o=>u.pathname.endsWith('/'+o.id));if(object)return Response.json(object)
   if(u.pathname==='/v1/balance_transactions')return Response.json({data:[tx],has_more:false})
  }
  if(u.hostname==='pantry.example.test'){
   if(u.pathname==='/api/pantry/agent/context')return Response.json({accounts:['bank','fees','reading'].map(id=>({id,type:id==='bank'?'asset':id==='fees'?'expense':'income',subtype:id==='bank'?'bank':'other',active:1,revision:'synthetic-coffer-1515'})),documents:[{id:'synthetic-coffer-1508',sha256:hash}],proposals:proposal?[proposal]:[]})
   if(request.method==='POST'){proposal={...await request.json(),id:'synthetic-coffer-1516',status:'proposed'};return Response.json(proposal)}
   return Response.json({...proposal,status:approved?'approved':'proposed',result_kind:approved?'journal':null,result_id:approved?'synthetic-coffer-1517':null})
  }
  assert.fail('Unexpected reconciliation edge '+u.pathname)
 }})
})

test('FIN-002: closed check deposits retain evidence, approval and uncertain-submission custody',async()=>{
 const {batchDepositsJourney}=await import('./batch-deposits-journey.mjs');await batchDepositsJourney()
})

test('FIN-001: QuickBooks owner connects, maps three funds and posts exact deposits and separate adjustments once across failure and restore',async()=>{
 const {quickbooksJourney}=await import('./quickbooks/journey.mjs');await quickbooksJourney()
})

test('PAY-001: external donor review holds money and releases exact gifts, fees and prior refunds once under current authority',async()=>{
 const {paymentDonorMatchJourney}=await import('./payment-donor-match-journey.mjs');await paymentDonorMatchJourney()
})

test('PAY-005: reviewed Benevity disbursements hold ambiguous donors and record exact source gifts, fees and payouts once with private custody',async()=>{
 const {platformDisbursementJourney}=await import('./platform-disbursement-journey.mjs')
 await platformDisbursementJourney()
})

test('PAY-006: signed Shopify orders hold exact donation classification, actual fee allocation and current donor authority, then record and fully reverse only the contribution once',async()=>{
 const {shopOrdersJourney}=await import('./shop-orders-journey.mjs')
 await shopOrdersJourney()
})
