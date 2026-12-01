import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {archive, donor, restore, reviewed, run} from './harness.mjs'
import {form, recognitionEdges, giveRecognition} from './recognition-edge.mjs'

const csv=(name,rows)=>({name,base64:Buffer.from(rows.map(r=>r.join(',')).join('\r\n')).toString('base64')})

async function importHistoricalGift(h) {
 const input={source:'bloomerang',noGoodsOrServices:true,files:[
  csv('constituents.csv',[['Account Number','Name'],['synthetic-coffer-309','synthetic-coffer-309']]),
  csv('gifts.csv',[['Transaction Number','Account Number','Gift Type','Gift Date','Amount','Payment Method'],['synthetic-coffer-310','synthetic-coffer-309','Donation','2025-10-01','1500','Check']]),
 ]}
 const preview=await h.api('/api/coffer/move-in/preview',input)
 assert.equal(preview.canApply,true,JSON.stringify(preview.diagnostics))
 let imported=await h.api('/api/coffer/move-in/apply',{id:preview.id,fingerprint:preview.fingerprint,acknowledged:'no'})
 while(imported.state==='applying')imported=await h.api('/api/coffer/move-in/continue',{id:preview.id})
 assert.equal(imported.state,'completed')
}

/** Real HTTP writes/reads; only Stripe, mail and the team webhook are faked. */
export async function giftRulesJourney() {
 const edge=recognitionEdges(),notices=[]
 await run(async h=>{
  await reviewed(h)
  const member=await h.person('synthetic-coffer-301@example.test'),admin=await h.person('synthetic-coffer-302@example.test','admin')
  const state=()=>h.get('/api/coffer/gift-rules')
  const owner=(await state()).owners.find(o=>o.id!==member.id&&o.id!==admin.id)
  assert.ok(owner)
  const callInput={name:'synthetic-coffer-303',kind:'amount_call',minimum:'1000',ownerId:owner.id}
  await h.command('giftRule.save',callInput,{as:'',status:401})
  await h.command('giftRule.save',callInput,{as:member.cookie,status:403})
  const call=await h.command('giftRule.save',callInput),tag=await h.command('giftRule.save',{name:'synthetic-coffer-304',kind:'first_tag',tag:'synthetic-coffer-305'},{as:admin.cookie})
  await h.command('giftRule.publish',{ruleId:call.id,version:call.version},{status:400})
  const publish=rule=>h.command('giftRule.publish',{ruleId:rule.id,version:rule.version,reviewed:'yes'})
  await publish(call);await publish(tag)
  await h.command('giftRule.publish',{ruleId:call.id,version:call.version,reviewed:'yes'},{status:409})
  await h.api('/api/coffer/giving/campaigns',{name:'synthetic-coffer-306',slug:'autumn-reading',description:'synthetic-coffer-306',fund:'synthetic-coffer-307',goal:'10000'})
  const values={name:'synthetic-coffer-308',email:'synthetic-coffer-308@example.test',amount:'1000'}
  const given=await giveRecognition(h,values)
  let current=await state()
  assert.equal(current.firings.length,2,'STEW-005: the new form gift fires both published rules')
  const fired=current.firings.find(f=>f.action==='amount_call'),tags=current.tags
  assert.equal(tags.length,1);assert.equal(tags[0].tag,'synthetic-coffer-305')
  const history=await h.get('/api/coffer/donors/'+tags[0].donor_id),gift=history.gifts.find(g=>g.id===fired.gift_id)
  assert.ok(gift)
  assert.equal(Date.parse(fired.due_at)-Date.parse(gift.created_at),48*3600000)
  const task=(await h.get('/api/coffer/tasks')).tasks.find(t=>t.id===fired.task_id)
  assert.equal(task.owner_id,owner.id);assert.equal(task.amount_cents,100000);assert.equal(task.is_ask,0,'Gift-triggered thank-you calls are non-asks')
  assert.ok(task.reason.includes(fired.due_at),'The ordinary call task exposes its exact deadline')
  assert.equal((await h.request('/giving/thanks?session_id='+given.sessionId)).status,200)
  assert.equal((await state()).firings.length,2,'Return-page replay creates no duplicate action')
  await importHistoricalGift(h)
  assert.equal((await state()).firings.length,2,'STEW-005: imported historical gifts do not fire')
  assert.equal((await state()).tags.length,1,'Imported first gifts do not add tags')
  // A later gift is below the threshold and is no longer the donor’s first.
  await giveRecognition(h,{...values,amount:'999.99'})
  assert.equal((await state()).firings.length,2)
  const notification=await h.command('giftRule.save',{name:'synthetic-coffer-311',kind:'fund_notify',fund:'synthetic-coffer-307',provider:'slack'})
  await h.command('giftRule.save',{name:'synthetic-coffer-318',kind:'fund_notify',fund:'synthetic-coffer-307',provider:'nook'},{status:400})
  assert.equal(notices.length,0,'Saving configuration cannot contact the team')
  await publish(notification)
  await giveRecognition(h,{...values,amount:'1'})
  assert.equal(notices.length,1,JSON.stringify(await state()))
  assert.ok(notices[0].text.includes('synthetic-coffer-307'))
  assert.ok(!notices[0].text.includes(values.name)&&!notices[0].text.includes(values.email),'The notice does not share donor identity')
  assert.equal((await state()).firings.find(f=>f.rule_id===notification.id).status,'submitted')
  // An edit withdraws publication until a human reviews the new version.
  current=await state()
  const live=current.rules.find(r=>r.id===notification.id)
  await h.command('giftRule.save',{...live,ruleId:live.id,name:'synthetic-coffer-312',kind:'fund_notify',fund:'synthetic-coffer-307',provider:'slack'})
  await giveRecognition(h,{...values,amount:'1'})
  assert.equal(notices.length,1)
  const manual=await donor(h,'synthetic-coffer-313',{email:'synthetic-coffer-313@example.test'})
  const receivedOn=new Intl.DateTimeFormat('en-CA',{timeZone:(await h.get('/api/coffer/settings')).timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
  await h.command('solicitation.set',{donorId:manual.id,version:0,type:'stop',startsOn:'2000-01-01'})
  const record=(amount,on=receivedOn)=>h.command('gift.record',{donorId:manual.id,amount,receivedOn:on,method:'check',fund:'Unrestricted',goods:'none'})
  const firstManual=await record('1000')
  assert.equal((await state()).firings.filter(f=>f.action==='amount_call').length,2,'Manual live gifts use the same evaluator')
  const manualTask=(await h.get('/api/coffer/tasks')).tasks.find(t=>t.source_key===`gift-rule:${call.id}:${firstManual.id}`)
  assert.equal(manualTask.is_ask,0,'A do-not-solicit donor still receives a non-ask thank-you task')
  const backdated=await record('1','2000-01-01')
  assert.ok(!(await state()).firings.some(f=>f.gift_id===backdated.id&&f.action==='first_tag'),'Backdating a later gift does not make it the first recorded gift')
  for(const giftId of [firstManual.id,backdated.id])await h.command('gift.reverse',{giftId,reason:'synthetic-coffer-319',reversedOn:receivedOn})
  const afterReversal=await record('1')
  assert.ok(!(await state()).firings.some(f=>f.gift_id===afterReversal.id&&f.action==='first_tag'),'Reversing previous gifts does not make a later gift the first recorded gift')
  const propertyDonor=await donor(h,'Synthetic Securities Supporter')
  const stock=await h.command('contribution.record',{donorId:propertyDonor.id,kind:'stock',symbol:'SYN',shares:'100',highPrice:'12',lowPrice:'8',receivedOn,goods:'none',fund:'Unrestricted'})
  const propertyActions=(await state()).firings.filter(f=>f.gift_id===stock.id)
  assert.deepEqual(propertyActions.map(f=>f.action).sort(),['amount_call','first_tag'],'New securities use their recorded market value and their own first-gift arrival')
  await h.get('/api/coffer/gift-rules',{as:'',status:401})
  assert.equal((await h.request('/app/gift-rules')).status,200)
  if(process.env.COFFER_STEW005_BROWSER){
   const directory=process.env.COFFER_STEW005_BROWSER
   await mkdir(directory,{recursive:true})
   const {withBrowserWorker}=await import('./browser-worker.mjs')
   await withBrowserWorker(h,async(context,origin)=>{
    await context.setExtraHTTPHeaders({cookie:h.owner})
    const page=await context.newPage()
    for(const width of [1440,390]){
     await page.setViewportSize({width,height:1000});await page.goto(origin+'/app/gift-rules')
     assert.ok(await page.getByRole('heading',{name:'Gift rules',exact:true}).count())
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
     await page.screenshot({path:`${directory}/STEW-005-${width}.png`,fullPage:true})
    }
   })
  }
 },{bindings:{STRIPE_SECRET_KEY:'synthetic-coffer-314',GIFT_RULE_SLACK_URL:'https://hooks.slack.com/services/synthetic-coffer-315/synthetic-coffer-316/synthetic-coffer-317'},outbound:async request=>{
  if(new URL(request.url).hostname==='hooks.slack.com'){assert.equal(request.method,'POST');assert.equal(request.headers.get('content-type'),'application/json');notices.push(await request.json());return new Response('ok',{status:200})}
  return edge.outbound(request)
 }})
}

export async function firstGiftWelcomeJourney() {
 const edge=recognitionEdges()
 await run(async h=>{
  const settings=await reviewed(h)
  const manager=await h.person('synthetic-welcome-manager@example.test')
  const owner=(await h.get('/auth/session')).operator.id
  const portfolio=await h.command('portfolio.save',{name:'Welcome calls',managerId:manager.id,untouchedDays:30})
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:settings.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
  const state=()=>h.get('/api/coffer/gift-rules')
  const tasks=async()=> (await h.get('/api/coffer/tasks')).tasks
  const record=(donorId,receivedOn=day)=>h.command('gift.record',{donorId,amount:'25',receivedOn,method:'check',fund:'Unrestricted',goods:'none'})
  const consent=(d,status)=>h.command('consent.record',{donorIds:[d.id],channel:'phone',status,method:'verbal',evidence:'Synthetic phone preference',capturedOn:day})
  const prepare=async name=>{
   const email=name.toLowerCase().replaceAll(' ','.')+'@example.test'
   const d=await donor(h,name,{email,phone:'2025550142'})
   await h.command('portfolio.assign',{donorId:d.id,portfolioId:portfolio.id})
   await consent(d,'granted')
   return {...d,name,email}
  }

  const rulesPage=await h.request('/app/gift-rules')
  assert.equal(rulesPage.status,200)
  assert.match(await rulesPage.text(),/value="first_call">First gift → welcome call/)
  const saved=await h.request('/app/actions',form({command:'giftRule.save',kind:'first_call',name:'Welcome new donors'}))
  assert.equal(saved.status,303,await saved.text())
  const rule=(await state()).rules.find(r=>r.kind==='first_call')
  assert.equal(rule.published_at,null)
  const before=await prepare('Synthetic Before Publication')
  await record(before.id)
  assert.equal((await tasks()).length,0,'An unpublished rule creates no calls')

  const publishInput={ruleId:rule.id,version:rule.version}
  await h.command('giftRule.publish',publishInput,{status:400})
  const publication=await h.request('/app/actions',form({command:'giftRule.publish',...publishInput,reviewed:'yes'}))
  assert.equal(publication.status,303,await publication.text())
  const duplicate=await h.command('giftRule.save',{kind:'first_call',name:'Second welcome rule'})
  const conflict=await h.command('giftRule.publish',{ruleId:duplicate.id,version:duplicate.version,reviewed:'yes'},{status:409})
  assert.equal(conflict.error,'WELCOME_RULE_PUBLISHED')
  await record(before.id,'2000-01-01')
  assert.equal((await tasks()).length,0,'Publishing does not turn a backdated repeat gift into a first gift')

  await h.api('/api/coffer/giving/campaigns',{name:'Welcome campaign',slug:'autumn-reading',description:'Synthetic campaign',fund:'Unrestricted',goal:'10000'})
  const first=await prepare('Synthetic First Welcome')
  await h.command('solicitation.set',{donorId:first.id,version:0,type:'stop',startsOn:'2000-01-01'})
  const values={name:first.name,email:first.email,amount:'250'}
  const given=await giveRecognition(h,values)
  const [task,...extra]=await tasks()
  assert.equal(extra.length,0)
  assert.equal(task.donor_id,first.id)
  assert.equal(task.owner_id,manager.id)
  assert.equal(task.task_kind,'call')
  assert.equal(task.is_ask,0,'Do-not-solicit donors can receive stewardship calls')
  const [firing]=(await state()).firings
  assert.equal(firing.action,'first_call')
  assert.equal(firing.task_id,task.id)
  assert.equal(firing.gift_id,task.gift_id)
  const history=await h.get('/api/coffer/donors/'+first.id)
  const gift=history.gifts.find(g=>g.id===task.gift_id)
  assert.equal(Date.parse(firing.due_at)-Date.parse(gift.created_at),48*3600000)
  assert.ok(task.reason.includes(firing.due_at),'The manager’s task shows the exact deadline')
  const callList=await h.request('/app/calls',{as:manager.cookie})
  assert.equal(callList.status,200)
  const html=await callList.text()
  assert.match(html,/Synthetic First Welcome/)
  assert.match(html,/First-gift welcome call \(stewardship\)/)
  assert.match(html,/Not an ask/)
  assert.ok(html.includes('First gift: $250.00.')&&html.includes(firing.due_at))
  const others=await h.get('/api/coffer/tasks?owner='+owner)
  assert.equal(others.tasks.length,0)

  assert.equal((await h.request('/giving/thanks?session_id='+given.sessionId)).status,200)
  assert.deepEqual((await tasks()).map(t=>t.id),[task.id],'Payment replay creates no duplicate call')
  await giveRecognition(h,{...values,amount:'10'})
  assert.deepEqual((await tasks()).map(t=>t.id),[task.id],'A later gift creates no welcome call')

  const withdrawn=await prepare('Synthetic Withdrawn Welcome')
  await consent(withdrawn,'withdrawn')
  await giveRecognition(h,{name:withdrawn.name,email:withdrawn.email,amount:'25'})
  assert.deepEqual((await tasks()).map(t=>t.id),[task.id],'A donor who withdrew phone consent gets no call on their first gift')
  await consent(withdrawn,'granted')
  await record(withdrawn.id)
  assert.deepEqual((await tasks()).map(t=>t.id),[task.id],'Restoring consent does not make the next gift first')

  await importHistoricalGift(h)
  assert.deepEqual((await tasks()).map(t=>t.id),[task.id],'Historical imports never create welcome calls')
  const [imported]=(await h.get('/api/coffer/donors?q=synthetic-coffer-309')).donors
  await record(imported.id)
  assert.deepEqual((await tasks()).map(t=>t.id),[task.id],'A prior imported gift still counts as giving history')
  assert.equal((await state()).firings.length,1)

  const stockDonor=await donor(h,'Synthetic First Stock Welcome')
  const stock=await h.command('contribution.record',{donorId:stockDonor.id,kind:'stock',symbol:'SYN',shares:'10',highPrice:'12',lowPrice:'8',receivedOn:day,goods:'none'})
  await record(stockDonor.id)
  const stockTasks=(await tasks()).filter(t=>t.donor_id===stockDonor.id)
  assert.equal(stockTasks.length,1,'A cash gift after a stock gift creates no new welcome call')
  assert.equal(stockTasks[0].owner_id,owner,'An unassigned donor falls back to the owner')
  assert.equal((await state()).firings.find(f=>f.task_id===stockTasks[0].id).gift_id,stock.id)

  const backup=await archive(h,{maxParts:20})
  const ruleTables=new Set(['cf_gift_rules','cf_gift_rule_versions','cf_gift_rule_arrivals','cf_gift_rule_firings','cf_call_tasks'])
  const ruleRows=lines=>lines.filter(line=>line.kind==='part').flatMap(part=>part.items).filter(item=>ruleTables.has(item.table))
  assert.deepEqual(new Set(ruleRows(backup).map(row=>row.table)),ruleTables)
  await run(async fresh=>{
   assert.deepEqual((await fresh.get('/api/coffer/gift-rules')).rules,[],'Another installation has its own rule configuration')
   assert.deepEqual((await fresh.get('/api/coffer/tasks')).tasks,[])
   await restore(fresh,backup)
   assert.deepEqual(ruleRows(await archive(fresh,{maxParts:20})),ruleRows(backup),'All fields of the welcome rule, its claims and tasks survive archive and restore')
  })
 },{bindings:{STRIPE_SECRET_KEY:'synthetic-welcome-stripe'},outbound:edge.outbound})
}
