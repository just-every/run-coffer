import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {donor, installation, reviewed, run} from './harness.mjs'
import {quickbooksEdge} from './quickbooks/edge.mjs'
import {connectQuickbooks} from './quickbooks/journey.mjs'

const at=Math.floor(Date.now()/1000)-3600
const saved={id:'ch_ReconcileA',object:'charge',amount:10000,amount_refunded:1000,currency:'usd',paid:true,status:'succeeded',created:at,customer:'cus_Reconcile',metadata:{fund:'Reading'},billing_details:{email:'reconcile@example.test',name:'River Donor'}}
const missing={id:'ch_ReconcileB',object:'charge',amount:4000,amount_refunded:0,currency:'usd',paid:true,status:'succeeded',created:at,metadata:{fund:'Meals'},billing_details:{email:'new@example.test',name:'New Donor'}}
const customer={id:'cus_Reconcile',object:'customer',name:'River Donor',email:'reconcile@example.test',created:at}

test('HTTP reconciliation corrects refunded amount and fund, syncs a missing charge, and undoes through immutable compensation',async()=>{
 let live={...saved,amount_refunded:2000,metadata:{fund:'Meals'}},calls=[],chargePages=0,payoutPages=0
 const outbound=async request=>{
  assert.equal(request.method,'GET','Reconciliation never charges, refunds or submits an external deposit')
  const u=new URL(request.url);calls.push(u.pathname)
  if(u.pathname==='/v1/charges') {
   chargePages++
   return Response.json(u.searchParams.has('starting_after')?{data:[missing],has_more:false}:{data:[live],has_more:true})
  }
  if(u.pathname==='/v1/payouts') {payoutPages++;return Response.json(u.searchParams.has('starting_after')?{data:[{id:'po_ReconcileB',amount:4000,currency:'usd',status:'paid'}],has_more:false}:{data:[{id:'po_ReconcileA',amount:8000,currency:'usd',status:'paid'}],has_more:true})}
  if(u.pathname==='/v1/charges/'+live.id)return Response.json(live)
  if(u.pathname==='/v1/charges/'+missing.id)return Response.json(missing)
  assert.fail(`Unexpected provider request ${request.url}`)
 }
 await run(async h=>{
  const input={customers:[{object:'list',data:[customer]}],charges:[{object:'list',data:[saved]}],noGoodsOrServices:true}
  const plan=await h.api('/api/coffer/imports/preview',input)
  let job=await h.api('/api/coffer/imports/apply',{...input,fingerprint:plan.fingerprint})
  while(job.state!=='completed')job=await h.api('/api/coffer/imports/resume',{id:job.id})
  const donor=(await h.get('/api/coffer/donors')).donors[0],before=await h.get('/api/coffer/donors/'+donor.id),original=before.gifts[0]
  assert.equal(before.totals.lifetimeCents,9000)
  await h.api('/api/coffer/agent/reconcile/run',{}, {as:'',status:401})
  const member=await h.person('member-reconcile@example.test')
  await h.api('/api/coffer/agent/reconcile/run',{}, {as:member.cookie,status:403})
  const result=await h.api('/api/coffer/agent/reconcile/run',{})
  assert.equal(result.checkedCharges,2);assert.equal(result.checkedPayouts,2)
  assert.equal(chargePages,2);assert.equal(payoutPages,2)
  const issue=result.issues.find(i=>i.kind==='contribution'),absent=result.issues.find(i=>i.kind==='missing_gift')
  assert.deepEqual(issue.proposed.changes,[{fund:'Meals',cents:8000},{fund:'Reading',cents:-9000}])
  assert.equal(issue.evidence.gift.id,original.id)
  assert.equal(JSON.stringify(result.issues).includes(customer.email),false,'Evidence stores source IDs and amounts without donor PII')
  const screen=await h.request('/app/agent/reconcile');assert.equal(screen.status,200)
  await h.api('/api/coffer/agent/reconcile/apply',{id:issue.id},{as:member.cookie,status:403})
  live={...live,amount_refunded:2500}
  await h.api('/api/coffer/agent/reconcile/apply',{id:issue.id},{status:409})
  assert.equal((await h.get('/api/coffer/donors/'+donor.id)).totals.lifetimeCents,9000)
  live={...live,amount_refunded:2000}
  await h.api('/api/coffer/agent/reconcile/apply',{id:issue.id})
  await h.api('/api/coffer/agent/reconcile/apply',{id:issue.id},{status:409})
  const corrected=await h.get('/api/coffer/donors/'+donor.id)
  assert.equal(corrected.totals.lifetimeCents,8000)
  assert.deepEqual(corrected.gifts.find(g=>g.id===original.id),{...original,reversed_by:null})
  const clean=await h.api('/api/coffer/agent/reconcile/run',{})
  assert.equal(clean.issues.filter(i=>i.kind==='contribution'&&i.state==='open').length,0)
  const synced=await h.api('/api/coffer/agent/reconcile/apply',{id:absent.id})
  const newDonor=(await h.get('/api/coffer/donors')).donors.find(d=>d.email==='new@example.test')
  assert.equal((await h.get('/api/coffer/donors/'+newDonor.id)).totals.lifetimeCents,4000)
  assert.ok(synced.giftId)
  await h.api('/api/coffer/agent/reconcile/undo',{id:absent.id})
  assert.equal((await h.get('/api/coffer/donors/'+newDonor.id)).totals.lifetimeCents,0)
  await h.api('/api/coffer/agent/reconcile/undo',{id:issue.id})
  await h.api('/api/coffer/agent/reconcile/undo',{id:issue.id},{status:409})
  assert.equal((await h.get('/api/coffer/donors/'+donor.id)).totals.lifetimeCents,9000)
  const final=(await h.api('/api/coffer/agent/reconcile/run',{})).issues.find(i=>i.kind==='contribution'&&i.state==='open'&&i.source_id===saved.id)
  assert.deepEqual(final.proposed.changes,issue.proposed.changes,'Undo restores the previous fund allocation as well as its amount')
  assert.equal(final.evidence.entries.length,4,'Corrections and their opposites remain as immutable lines')
 },{bindings:{STRIPE_SECRET_KEY:'synthetic-coffer-1501'},outbound})
 const beforeManaged=calls.length
 await run(async h=>{
  const result=await h.api('/api/coffer/agent/reconcile/run',{})
  assert.equal(result.unavailable.length,1);assert.match(result.unavailable[0],/not available yet on RER Managed/)
 },{bindings:{STRIPE_SECRET_KEY:'synthetic-coffer-1501',RER_INSTALLATION_ID:'managed-reconcile',RER_MANAGEMENT_ORIGIN:'https://runeditrun.com'},outbound})
 assert.equal(calls.length,beforeManaged)
})

test('reconciliation verifies Pantry exact payload and posted journal without submitting twice',async()=>{
 const charge={...missing,id:'ch_PantryReconcile',amount:4000,balance_transaction:'txn_pantry_reconcile'}
 const txn={id:charge.balance_transaction,type:'charge',source:charge.id,amount:4000,fee:100,net:3900,currency:'usd',created:at}
 const payout={id:'po_PantryReconcile',amount:3900,status:'paid',currency:'usd',arrival_date:at,automatic:true,reconciliation_status:'completed'}
 let proposal=null,hash='',submissions=0,changed=false
 const outbound=async request=>{
  const u=new URL(request.url)
  if(u.hostname==='api.stripe.com') {
   if(u.pathname==='/v1/charges')return Response.json({data:[charge],has_more:false})
   if(u.pathname==='/v1/payouts')return Response.json({data:[payout],has_more:false})
   if(u.pathname==='/v1/charges/'+charge.id)return Response.json(charge)
   if(u.pathname==='/v1/payouts/'+payout.id)return Response.json(payout)
   if(u.pathname==='/v1/balance_transactions')return Response.json({data:[txn],has_more:false})
  }
  if(u.hostname==='pantry.example.test') {
   if(u.pathname==='/api/pantry/agent/context')return Response.json({accounts:['bank','fees','meals'].map(id=>({id,type:id==='bank'?'asset':id==='fees'?'expense':'income',subtype:id==='bank'?'bank':'other',active:1,revision:'r1'})),documents:[{id:'doc_reconcile',sha256:hash}],proposals:proposal?[proposal]:[]})
   if(u.pathname==='/api/pantry/agent/proposals' && request.method==='POST') {
    submissions++;proposal={...await request.json(),id:'proposal_reconcile',status:'proposed'};return Response.json(proposal)
   }
   if(u.pathname==='/api/pantry/agent/proposals/proposal_reconcile')return Response.json({...proposal,status:'approved',result_kind:'journal',result_id:'journal_reconcile',...(changed?{payload:{...proposal.payload,date:'2000-01-01'}}:{})})
  }
  assert.fail(`Unexpected provider request ${request.url}`)
 }
 await run(async h=>{
  await h.api('/api/coffer/payments/sync',{payoutId:payout.id})
  let result=await h.api('/api/coffer/agent/reconcile/run',{})
  assert.ok(result.issues.find(i=>i.kind==='pantry_posting'&&i.state==='open'))
  const csv=await (await h.request('/api/coffer/payments/'+payout.id+'/evidence.csv')).text()
  hash=createHash('sha256').update(csv).digest('hex')
  assert.equal((await h.api('/api/coffer/payments/'+payout.id+'/post',{documentId:'doc_reconcile'})).state,'proposed')
  result=await h.api('/api/coffer/agent/reconcile/run',{})
  assert.equal(result.issues.filter(i=>i.kind==='pantry_posting'&&i.state==='open').length,0)
  const posted=(await h.get('/api/coffer/payments/'+payout.id)).posting
  assert.equal(posted.state,'posted');assert.equal(posted.external_id,'journal_reconcile')
  changed=true
  result=await h.api('/api/coffer/agent/reconcile/run',{})
  assert.ok(result.issues.find(i=>i.kind==='pantry_posting'&&i.state==='open'),'A changed payload is surfaced even for a previously posted journal')
  assert.equal((await h.get('/api/coffer/payments/'+payout.id)).posting.external_id,'journal_reconcile')
  assert.equal(submissions,1)
 },{outbound,bindings:{STRIPE_SECRET_KEY:'synthetic-coffer-1502',PANTRY_ORIGIN:'https://pantry.example.test',PANTRY_AGENT_TOKEN:'pantry_agent_'+'a'.repeat(43),PANTRY_DEPOSIT_ACCOUNT:'bank',PANTRY_FEE_ACCOUNT:'fees',PANTRY_FUND_ACCOUNTS:JSON.stringify({Meals:'meals'})}})
})

test('DEV-001: scheduled reconciliation flags unconfirmed cash and check deposits until Payments confirms them',async()=>{
 const edge=quickbooksEdge(),calls=[]
 let evidenceHash,proposal,approved=false
 const outbound=async request=>{
  const url=new URL(request.url);calls.push([request.method,url.pathname])
  if(url.hostname!=='pantry.example.test')return edge.outbound(request)
  if(url.pathname==='/api/pantry/agent/context')return Response.json({accounts:['bank','meals','reading'].map(id=>({id,type:id==='bank'?'asset':'income',subtype:id==='bank'?'bank':'other',active:1,revision:'1'})),documents:[{id:'batch-evidence',sha256:evidenceHash}],proposals:[]})
  if(request.method==='POST'){
   assert.equal(url.pathname,'/api/pantry/agent/proposals')
   proposal={...await request.json(),id:'batch-proposal',status:'proposed'}
   return Response.json(proposal)
  }
  assert.equal(url.pathname,'/api/pantry/agent/proposals/batch-proposal')
  return Response.json(approved?{...proposal,status:'approved',result_kind:'journal',result_id:'batch-journal'}:proposal)
 }
 const bindings={PANTRY_ORIGIN:'https://pantry.example.test',PANTRY_AGENT_TOKEN:'pantry_agent_'+'a'.repeat(43),PANTRY_DEPOSIT_ACCOUNT:'bank',PANTRY_FUND_ACCOUNTS:JSON.stringify({Meals:'meals',Reading:'reading'}),QBO_CLIENT_ID:'synthetic-coffer-1701',QBO_CLIENT_SECRET:'synthetic-coffer-1702',QBO_SANDBOX:'true'}
 await run(async h=>{
  await reviewed(h)
  const d=await donor(h,'Batch Supporter')
  const makeBatch=async(method,parts,closed=true)=>{
   const {id}=await h.command('giftBatch.create',{name:`Community ${method} deposit`,receivedOn:'2026-10-17',method,fund:parts[0][0],expected:String(parts.reduce((sum,[,amount])=>sum+Number(amount),0))})
   let version=1
   for(const [fund,amount] of parts)version=(await h.command('giftBatch.add',{batchId:id,version,donorId:d.id,amount,fund,reference:method==='check'?'batch-check-'+fund:'',goods:'none'})).version
   if(closed)await h.command('giftBatch.close',{batchId:id,version})
   return id
  }
  const check=await makeBatch('check',[['Reading','25'],['Meals','15']])
  const cash=await makeBatch('cash',[['Reading','6'],['Reading','4']])
  await makeBatch('cash',[['Meals','5']],false)
  const reconcile='/api/coffer/agent/reconcile',deposit='/app/payouts/batches/'+check
  const postings=async()=> (await h.get(reconcile)).issues.filter(i=>i.kind==='batch_posting')
  const tick=async(at='2026-10-18T13:00:00Z')=>{
   const count=calls.length
   const response=await h.mf.dispatchFetch(h.origin+'/cdn-cgi/local/scheduled?time='+Date.parse(at)+'&format=json')
   assert.equal(response.status,200,await response.text())
   assert.equal(calls.length,count,'A batch check never contacts the accounting provider')
  }
  assert.deepEqual(await postings(),[])
  await tick()
  const first=await postings(),checkIssue=first.find(i=>i.source_id===check),cashIssue=first.find(i=>i.source_id===cash)
  assert.equal(first.length,2,'Only closed batches are checked')
  assert.equal(JSON.parse((await h.get(reconcile)).lastRun.summary).checkedBatches,2)
  assert.match(checkIssue.summary,/Check batch has no accounting posting/)
  assert.match(cashIssue.summary,/Cash batch has no accounting posting/)
  assert.equal(checkIssue.evidence.depositUrl,deposit)
  assert.equal(checkIssue.evidence.amountCents,4000)
  assert.deepEqual(checkIssue.evidence.funds,[{fund:'Meals',amountCents:1500},{fund:'Reading',amountCents:2500}])
  assert.deepEqual(cashIssue.evidence.funds,[{fund:'Reading',amountCents:1000}])
  assert.doesNotMatch(JSON.stringify(checkIssue.evidence),/Batch Supporter|batch-check-/)
  assert.equal(checkIssue.proposed.action,'review')
  await h.api(reconcile+'/apply',{id:checkIssue.id},{status:409})
  const page=await (await h.request('/app/agent/reconcile')).text()
  assert.ok(page.includes(`<a href="${deposit}">Open batch deposit</a>`))
  assert.match(page,/Meals: \$15\.00/)
  assert.match(page,/Reading: \$25\.00/)
  assert.equal((await h.request(deposit)).status,200)
  await h.get(reconcile,{as:'',status:401})
  const member=await h.person('batch-review-member@example.test')
  await h.get(reconcile,{as:member.cookie,status:403})
  const other=await installation()
  try {
   assert.deepEqual((await other.get(reconcile)).issues,[])
   await other.get('/api/coffer/payments/batches/'+check,{status:404})
  } finally { await other.close() }

  await tick()
  assert.deepEqual((await postings()).map(i=>i.id).sort(),first.map(i=>i.id).sort(),'Replay keeps a single finding for each batch')
  const pantryPath='/api/coffer/payments/batches/'+check
  const csv=await (await h.request(pantryPath+'/evidence.csv')).text()
  evidenceHash=createHash('sha256').update(csv).digest('hex')
  assert.equal((await h.api(pantryPath+'/post',{documentId:'batch-evidence'})).state,'proposed')
  assert.equal((await connectQuickbooks(h,edge)).response.status,303)
  const qbo='/api/coffer/payments/quickbooks'
  await h.api(qbo+'/mapping',{version:0,bank:'checking',stripe:'stripe',fees:'fees',funds:{Housing:{accountId:'housing',classId:'housing-class'},Meals:{accountId:'meals',classId:'meals-class'},Reading:{accountId:'reading',classId:'reading-class'}}})
  const cashPost=qbo+'/batch/'+cash+'/post'
  edge.lose=true
  assert.equal((await h.api(cashPost,{confirm:'yes'})).postings[0].state,'uncertain')
  await tick()
  const pending=await postings()
  assert.equal(pending.length,2)
  for(const [issue,provider,state] of [[checkIssue,'pantry','proposed'],[cashIssue,'quickbooks','uncertain']]){
   const saved=pending.find(i=>i.id===issue.id)
   assert.equal(saved.state,'open')
   assert.match(saved.summary,/posting is unconfirmed/)
   assert.equal(saved.evidence.postingStates[provider],state)
  }

  approved=true
  assert.equal((await h.api(pantryPath+'/post',{})).state,'posted')
  assert.equal((await h.api(cashPost,{confirm:'yes'})).postings[0].state,'posted')
  await tick('2026-10-19T13:00:00Z')
  assert.deepEqual((await postings()).map(i=>[i.id,i.state]).sort(),first.map(i=>[i.id,'resolved']).sort())
  await tick('2026-10-19T13:00:00Z')
  assert.equal((await postings()).length,2,'A confirmed posting stays cleared on replay')
  assert.match(await (await h.request('/app/agent/reconcile')).text(),/Batch posting confirmed/)

  const backlog=[]
  for(let i=0;i<51;i++)backlog.push(await makeBatch('cash',[['Meals','1']]))
  await tick('2026-10-20T13:00:00Z')
  const scan=await h.get(reconcile)
  assert.equal(JSON.parse(scan.lastRun.summary).checkedBatches,53)
  assert.deepEqual(scan.issues.filter(i=>i.kind==='batch_posting'&&i.state==='open').map(i=>i.source_id).sort(),backlog.sort(),
   'The scheduler records every unconfirmed deposit across result pages')
 },{entry:'tests/automation-worker.ts',triggerHandlers:true,outbound,bindings})
})

test('DEV-001: owner compares QuickBooks source deposits and adjustments without accounting writes or false recovery',async()=>{
 const {agentQuickbooksJourney}=await import('./agent-quickbooks-journey.mjs')
 await agentQuickbooksJourney()
})
