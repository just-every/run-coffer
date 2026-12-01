import assert from 'node:assert/strict'
import {archive, donor, restore, reviewed, run} from './harness.mjs'
import {fixedNow} from './fixed-clock.mjs'

export async function stewardshipFollowupsJourney(){
 const outbound=[]
 await run(async h=>{
  const route=action=>'/api/coffer/agent/stewardship'+(action?'/'+action:'')
  const getDrafts=donorId=>h.get(route()+'?donorId='+donorId)
  const tasks=async options=>(await h.get('/api/coffer/tasks',options)).tasks
  const recordGift=(d,receivedOn,note)=>h.command('gift.record',{donorId:d.id,amount:'100',receivedOn,method:'check',goods:'none',fund:'Reading',note})
  const form=(action,input)=>h.request('/app/agent/stewardship/'+action,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},raw:new URLSearchParams(input).toString()})
  await reviewed(h)
  const manager=await h.person('stewardship-manager@example.test')
  const owner=(await h.get('/auth/session')).operator
  const portfolio=await h.command('portfolio.save',{name:'Library supporters',managerId:manager.id,untouchedDays:90})
  const [callDonor,cardDonor,staleDonor,discardDonor]=await Promise.all(['Call donor','Card donor','Stale donor','Discard donor'].map(name=>donor(h,name)))
  const gifts=new Map()
  for(const d of [callDonor,cardDonor,staleDonor,discardDonor]){
   await h.command('portfolio.assign',{donorId:d.id,portfolioId:portfolio.id})
   gifts.set(d.id,await recordGift(d,'2026-10-12','Private gift note'))
  }
  for(let index=0;index<20;index++){
   const returned=await recordGift(callDonor,'2026-10-13')
   await h.command('gift.reverse',{giftId:returned.id,reason:'Returned check'})
  }
  await h.command('solicitation.set',{donorId:callDonor.id,version:0,type:'stop',startsOn:'2026-10-01'})
  await h.command('interaction.record',{donorId:cardDonor.id,kind:'call',occurredOn:'2026-10-13',notes:'Private conversation detail for review only.'})
  const setup=await h.get(route())
  assert.equal(setup.setup.configured,false)
  assert.equal(setup.setup.managed,true)
  const mailCount=h.messages.length
  const page='/app/agent/stewardship?donorId='+cardDonor.id
  const draftPage=await h.request(page)
  assert.equal(draftPage.status,200)
  assert.match(await draftPage.text(),/Create follow-up draft/)
  const giftPage='/app/gifts?gift='+gifts.get(cardDonor.id).id
  assert.match(await (await h.request(giftPage)).text(),/Draft a call or card/)

  const draftCall=await h.api(route('draft'),{donorId:callDonor.id,kind:'call_script'})
  const draftCardResponse=await form('draft',{donorId:cardDonor.id,kind:'handwritten_card'})
  assert.equal(draftCardResponse.status,303,await draftCardResponse.text())
  const cardState=await getDrafts(cardDonor.id)
  const draftCard=cardState.drafts[0]
  const callState=await getDrafts(callDonor.id)
  const callRow=callState.drafts[0]

  for(const [row,d,kind] of [[callRow,callDonor,'call_script'],[draftCard,cardDonor,'handwritten_card']]){
   assert.equal(row.kind,kind)
   assert.equal(row.status,'draft')
   assert.match(row.body,/October 12, 2026/)
   assert.equal(row.manager_id,manager.id)
   const cited=JSON.parse(row.citations)
   const sources=JSON.parse(row.sources),gift=gifts.get(d.id)
   assert.deepEqual(sources.map(s=>s.id),['donor:'+d.id,'organisation:1','gift:'+gift.id])
   assert.deepEqual(cited,sources.map(s=>({sourceId:s.id,quote:JSON.stringify(s.facts)})))
   assert.equal(sources[2].facts.received_on,'2026-10-12')
   assert.equal(sources[2].facts.current_amount_cents,10_000)
   assert.doesNotMatch(row.sources+row.source_snapshot,/Private (?:gift note|conversation detail)/)
  }

  const stale=await h.api(route('draft'),{donorId:staleDonor.id,kind:'call_script'})
  const discard=await h.api(route('draft'),{donorId:discardDonor.id,kind:'handwritten_card'})
  const approval=(draft,extra={})=>({id:draft.id,version:draft.version,ownerId:manager.id,confirm:'ASSIGN',...extra})
  assert.deepEqual(await tasks(),[])
  await h.api(route('approve'),approval(draftCall,{confirm:''}),{status:400})
  await h.api(route('approve'),approval(draftCall,{ownerId:owner.id}),{status:409})
  await h.api(route('approve'),approval(draftCall),{as:manager.cookie,status:403})
  await h.api(route('approve'),approval(draftCall),{as:'',status:401})
  await h.api(route('send'),{...draftCall,confirm:'SEND'},{status:409})
  const discarded=await h.api(route('discard'),discard)
  await h.api(route('approve'),approval(discarded),{status:409})
  await recordGift(staleDonor,'2026-10-14')
  const staleApproval=await h.api(route('approve'),approval(stale),{status:409})
  assert.equal(staleApproval.error,'SOURCES_CHANGED')
  assert.deepEqual(await tasks(),[])

  const changeManager=(managerId,version)=>h.command('portfolio.save',{portfolioId:portfolio.id,version,name:'Library supporters',managerId,untouchedDays:90})
  const moved=await changeManager(owner.id,portfolio.version)
  assert.equal((await getDrafts(cardDonor.id)).drafts[0].manager_id,owner.id)
  assert.equal((await h.api(route('approve'),approval(draftCard),{status:409})).error,'OWNER_CHANGED')
  assert.deepEqual(await tasks(),[])
  await changeManager(manager.id,moved.version)

  const cardReview=await (await h.request(page)).text()
  assert.match(cardReview,/I’ve reviewed this draft and its sources/)
  assert.match(cardReview,/Approve and assign/)
  assert.doesNotMatch(cardReview,/Private (?:gift note|conversation detail)/)
  assert.match(await (await h.request(giftPage)).text(),/Review follow-up/)
  const cardApproval=await form('approve',approval(draftCard,{donorId:cardDonor.id}))
  assert.equal(cardApproval.status,303,await cardApproval.text())
  const concurrent=await Promise.all([
   h.request(route('approve'),{method:'POST',body:approval(draftCall)}),
   h.request(route('approve'),{method:'POST',body:approval(draftCall)}),
  ])
  assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409])
  const assigned=await tasks({as:manager.cookie})
  assert.equal(assigned.length,2)
  for(const [draft,taskKind] of [[callRow,'call'],[draftCard,'thank_you']]){
   const task=assigned.find(t=>t.donor_id===draft.donor_id)
   assert.equal(task.source_key,'stewardship:'+draft.id)
   assert.equal(task.owner_id,manager.id)
   assert.equal(task.is_ask,0)
   assert.equal(task.task_kind,taskKind)
   assert.equal(task.gift_id,gifts.get(draft.donor_id).id)
   assert.equal(task.due_on,'2026-10-17')
   assert.equal(task.reason,draft.subject+'\n\n'+draft.body)
   assert.equal(task.solicitationHold,null)
  }
  assert.equal(assigned.find(t=>t.donor_id===callDonor.id).solicitation.type,'stop')
  assert.match(await (await h.request(page)).text(),/Open assigned follow-up/)
  const callList=await (await h.request('/app/calls',{as:manager.cookie})).text()
  assert.match(callList,/Handwritten thank-you/)
  assert.match(callList,/Thank-you call script/)
  assert.match(callList,/Not an ask/)
  assert.doesNotMatch(callList,/Private conversation detail/)
  const cardTask=assigned.find(t=>t.donor_id===cardDonor.id),callTask=assigned.find(t=>t.donor_id===callDonor.id)
  const consent=(d,channel,status)=>h.command('consent.record',{donorId:d.id,channel,status,method:'paper form',evidence:'Synthetic channel update',capturedOn:'2026-10-17'})
  const complete=(t,notes,options)=>h.command('task.complete',{taskId:t.id,version:t.version,notes,outcome:'connected'},options)
  await consent(cardDonor,'phone','withdrawn')
  assert.equal((await tasks()).find(t=>t.id===cardTask.id).solicitationHold,null)
  await consent(cardDonor,'mail','withdrawn')
  assert.equal((await tasks()).find(t=>t.id===cardTask.id).solicitationHold,'mail consent withdrawn')
  assert.equal((await complete(cardTask,'Card mailed',{as:manager.cookie,status:409})).error,'CONSENT_REQUIRED')
  await consent(cardDonor,'mail','granted')
  assert.equal((await complete(cardTask,'Card mailed',{as:manager.cookie})).status,'done')
  await consent(callDonor,'phone','withdrawn')
  assert.equal((await complete(callTask,'Thanked donor',{as:manager.cookie,status:409})).error,'CONSENT_REQUIRED')
  await consent(callDonor,'phone','granted')
  const completedCall=await complete(callTask,'Thanked donor',{as:manager.cookie})
  assert.equal(completedCall.status,'done')
  assert.ok(completedCall.interaction_id)

  const snapshot=await archive(h)
  const scheduled=(await getDrafts(cardDonor.id)).drafts[0]
  await run(async destination=>{
   assert.deepEqual((await destination.get('/api/coffer/tasks')).tasks,[])
   await destination.api(route('approve'),approval(draftCall),{status:404})
   await restore(destination,snapshot)
   const restored=(await destination.get(route()+'?donorId='+cardDonor.id)).drafts[0]
   for(const key of ['id','status','kind','sources','source_snapshot','citations','subject','body','reviewed_version','task_id'])assert.equal(restored[key],scheduled[key])
   const restoredTask=(await destination.get('/api/coffer/tasks')).tasks.find(t=>t.id===cardTask.id)
   for(const key of ['donor_id','source_key','task_kind','reason','owner_id','is_ask','gift_id','due_on'])assert.equal(restoredTask[key],cardTask[key])
  },{entry:'tests/fixed-clock-worker.ts',bindings:{COFFER_TEST_NOW:fixedNow}})
  await h.command('donor.erase',{donorId:cardDonor.id,confirm:'ERASE'})
  assert.ok(!(await tasks()).some(t=>t.id===cardTask.id))
  assert.ok(!(await h.get(route())).drafts.some(d=>d.id===draftCard.id))
  assert.equal(h.messages.length,mailCount)
  assert.deepEqual(outbound,[])
 },{entry:'tests/fixed-clock-worker.ts',bindings:{COFFER_TEST_NOW:fixedNow,RER_INSTALLATION_ID:'managed-stewardship'},outbound:request=>{
  outbound.push(new URL(request.url).hostname)
  return new Response(null,{status:500})
 }})
}
