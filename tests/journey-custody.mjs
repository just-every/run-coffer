import assert from 'node:assert/strict'
import {run,donor,reviewed,archive,restore} from './harness.mjs'
import {journeyMailEdge} from './journey-mail-edge.mjs'
import {journeyInput} from './journey-actions.mjs'

export async function journeyCapCustody(){
 const edge=journeyMailEdge()
 await run(async h=>{
  await reviewed(h);let at='2026-06-01T12:00:00Z'
  const opts=(extra={})=>({headers:{'x-test-now':at},...extra}),command=(name,p={},extra={})=>h.command(name,p,opts(extra)),get=path=>h.get(path,opts())
  await command('marketing.connectMango',{origin:'https://mango.example.test',credential:'synthetic-coffer-2500'})
  await command('welcome.publish',journeyInput)
  const series=await command('journey.publish',journeyInput)
  at='2026-06-01T13:00:00Z'
  const create=async(name,email)=>{const d=await donor(h,name,{email},opts());await command('consent.record',{donorId:d.id,channel:'email',status:'granted',method:'paper form',evidence:'Synthetic journey consent',capturedOn:at.slice(0,10)});await command('gift.record',{donorId:d.id,amount:'1500',receivedOn:at.slice(0,10),method:'check',goods:'none'});return d}
  const first=await create('Dara Shared','synthetic-coffer-2501@example.test')
  assert.equal((await command('welcome.run')).submitted,1)
  assert.equal((await command('journey.run')).submitted,0)
  let state=await get('/api/coffer/journeys'),e=state.enrollments.find(e=>e.donor_id===first.id)
  assert.equal(e.steps.find(s=>s.step==='thank').status,'pending');assert.match(e.steps.find(s=>s.step==='thank').note,/frequency cap/);assert.equal(edge.handoffs.length,1)
  await command('journey.cap',{capDays:2,confirm:'yes'})
  at='2026-06-02T13:00:00Z';assert.equal((await command('journey.run')).submitted,0)
  at='2026-06-03T13:00:00Z';assert.equal((await command('journey.run')).submitted,1)
  await command('journey.stop',{journeyId:series.id,confirm:'yes'})
  await command('journey.cap',{capDays:1,confirm:'yes'})
  const unknown=await command('journey.publish',{...journeyInput,name:'Recorded uncertain care'})
  const other=await command('journey.publish',{...journeyInput,name:'Second uncertain care'})
  at='2026-06-03T14:00:00Z';const unsure=await create('Terry Uncertain','synthetic-coffer-2502@example.test')
  const before=edge.handoffs.length;edge.state.fail=true
  await command('journey.run',{}, {status:502});edge.state.fail=false
  assert.equal(edge.handoffs.length,before+1)
  const replay=await command('journey.run');assert.equal(replay.submitted,0);assert.equal(replay.held,1)
  state=await get('/api/coffer/journeys');const rows=state.enrollments.filter(e=>e.donor_id===unsure.id)
  assert.deepEqual(rows.map(e=>e.journey_id).sort(),[unknown.id,other.id].sort())
  assert.deepEqual(rows.map(e=>e.steps.find(s=>s.step==='thank').status).sort(),['pending','uncertain'])
  assert.equal(edge.handoffs.length,before+1,'A lost provider answer never causes an automatic retry')
  const history=await get('/api/coffer/donors/'+unsure.id);assert.equal(history.gifts[0].acknowledgment.status,'not acknowledged');assert.equal(history.gifts[0].acknowledgment.outcome_unknown,1)
  const duplicate=await donor(h,'Terry Duplicate',{email:'synthetic-coffer-2503@example.test'},opts()),compare=await get('/api/coffer/duplicates/compare?source='+unsure.id+'&target='+duplicate.id)
  await command('donor.merge',{sourceDonorId:unsure.id,donorId:duplicate.id,sourceVersion:compare.source.version,version:compare.target.version,reason:'duplicate_record'})
  state=await get('/api/coffer/journeys');assert.ok(!state.enrollments.some(e=>e.donor_id===unsure.id))
  const mergedHandoffs=edge.handoffs.length;at='2026-06-04T14:00:00Z'
  assert.equal((await command('journey.run')).submitted,0,'A later tick must not enroll the surviving identity in either previously joined journey')
  assert.equal(edge.handoffs.length,mergedHandoffs)
  state=await get('/api/coffer/journeys');assert.ok(!state.enrollments.some(e=>e.donor_id===duplicate.id))
 },{entry:'tests/journeys-worker.ts',outbound:edge.outbound})
}
export async function anniversaryJourney(){
 await run(async h=>{
  await reviewed(h);let at='2026-02-27T12:00:00Z';const opts=()=>({headers:{'x-test-now':at}}),command=(name,p={})=>h.command(name,p,opts())
  const yes=await donor(h,'Ren Anniversary',{email:'synthetic-coffer-2511@example.test'},opts()),no=await donor(h,'Mara Tomorrow',{email:'synthetic-coffer-2512@example.test'},opts()),leap=await donor(h,'Robin Leap Day',{},opts())
  for(const [d,on] of [[yes,'2024-02-28'],[no,'2024-03-01'],[leap,'2024-02-29']]){await command('consent.record',{donorId:d.id,channel:'email',status:'granted',method:'paper form',evidence:'Synthetic anniversary consent',capturedOn:'2026-02-27'});await command('gift.record',{donorId:d.id,amount:'20',receivedOn:on,method:'check',goods:'none'})}
  const series=await command('journey.publish',{...journeyInput,trigger:'anniversary',thankKind:'wait',impactKind:'wait',askKind:'wait',askIsAsk:'no'})
  await command('journey.run');assert.deepEqual((await h.get('/api/coffer/journeys')).enrollments,[])
  at='2026-02-28T12:00:00Z';await command('journey.run');let rows=(await h.get('/api/coffer/journeys')).enrollments.filter(e=>e.journey_id===series.id);assert.deepEqual(rows.map(e=>e.donor_id).sort(),[yes.id,leap.id].sort())
  at='2026-03-01T12:00:00Z';await command('journey.run');rows=(await h.get('/api/coffer/journeys')).enrollments.filter(e=>e.journey_id===series.id);assert.deepEqual(rows.map(e=>e.donor_id).sort(),[yes.id,no.id,leap.id].sort());assert.equal(rows.find(e=>e.donor_id===yes.id).steps.find(s=>s.step==='impact').status,'completed')
 },{entry:'tests/journeys-worker.ts'})
}

export async function annualAnniversaryJourney(){
 let saved,survivorId,expectedHistory,expectedTasks
 const archivedTasks=rows=>rows.filter(t=>t.source_kind==='journey')
  .map(t=>[t.id,t.donor_id,t.owner_id,t.due_on,t.is_ask,t.reason]).sort((a,b)=>a[0].localeCompare(b[0]))
 await run(async h=>{
  await reviewed(h)
  const admin=await h.person('anniversary-admin@example.test','admin')
  let at='2024-12-30T17:00:00Z'
  const options=()=>({headers:{'x-test-now':at}}),command=(name,input)=>h.command(name,input,options())
  const gift=(d,on)=>command('gift.record',{donorId:d.id,amount:'20',receivedOn:on,method:'check',goods:'none'})
  const create=async(name,on,consenting=true)=>{
   const d=await donor(h,name,{},options())
   await gift(d,on)
   if(consenting)await command('consent.record',{donorId:d.id,channel:'email',status:'granted',method:'paper form',evidence:'Synthetic anniversary consent',capturedOn:'2024-12-30'})
   return d
  }
  const eligible=await create('Emery Annual','2023-12-31')
  const reversed=await gift(eligible,'2023-12-01')
  await command('gift.reverse',{giftId:reversed.id,reversedOn:'2024-12-30',reason:'Corrected historical gift'})
  await gift(eligible,'2024-06-01')
  const inactive=await create('Inactive Anniversary','2023-12-31')
  const deceased=await create('Deceased Anniversary','2023-12-31')
  const noConsent=await create('No Consent Anniversary','2023-12-31',false)
  const differentDay=await create('Earlier First Gift','2023-12-15')
  await gift(differentDay,'2023-12-31')
  for(const [d,change] of [[inactive,{constituentStatus:'inactive',statusReason:'Requested a pause'}],[deceased,{constituentStatus:'deceased',deceasedOn:'2024-12-30'}]]){
   const current=(await h.get('/api/coffer/donors/'+d.id)).donor
   await command('donor.profile',{donorId:d.id,version:current.version,...change})
   assert.equal((await h.get('/api/coffer/donors/'+d.id)).donor.constituent_status,change.constituentStatus)
  }

  const tick=async instant=>{
   const response=await h.request('/cdn-cgi/local/scheduled?time='+Date.parse(instant)+'&format=json')
   assert.equal(response.status,200,await response.text())
  }
  const tasks=async ()=>(await h.get('/api/coffer/tasks')).tasks.filter(t=>t.source_kind==='journey')
  const enrollments=async ()=>(await h.get('/api/coffer/journeys')).enrollments
  await tick('2024-12-31T05:00:00Z')
  assert.deepEqual(await tasks(),[],'The scheduler requires publication on the anniversary')
  at='2024-12-31T04:59:00Z'
  const editor=await h.request('/app/appeals',{...options(),as:admin.cookie})
  assert.equal(editor.status,200)
  assert.match(await editor.text(),/<option value="anniversary">Giving anniversary \(every year\)<\/option>/)
  const input={...journeyInput,command:'journey.publish',name:'Annual donor thank-you',trigger:'anniversary',ownerId:admin.id,thankKind:'task',thankBody:'Celebrate the first gift on {{gift_date}}.',impactKind:'wait',askKind:'wait',askIsAsk:'no'}
  const published=await h.request('/app/actions',{method:'POST',as:admin.cookie,headers:{...options().headers,'content-type':'application/x-www-form-urlencoded'},raw:new URLSearchParams(input).toString()})
  assert.equal(published.status,303,await published.text())
  const [series]=(await h.get('/api/coffer/journeys')).journeys
  assert.equal(series.repeat_annually,1)

  const expectedDays=[]
  for(const year of [2024,2025]){
   await tick(year+'-12-31T04:59:00Z')
   assert.equal((await enrollments()).length,expectedDays.length,'The UTC date changes before the organization’s date')
   const day=year+'-12-31'
   expectedDays.push(day)
   await Promise.all([tick(day+'T05:00:00Z'),tick(day+'T05:00:00Z')])
   const currentTasks=await tasks()
   assert.deepEqual(currentTasks.map(t=>[t.donor_id,t.owner_id,t.due_on,t.is_ask]).sort((a,b)=>a[2].localeCompare(b[2])),expectedDays.map(on=>[eligible.id,admin.id,on,0]))
   assert.ok(currentTasks.every(t=>t.reason.includes('Celebrate the first gift on December 31, 2023.')))
   await tick(day+'T05:01:00Z')
   await tick((year+1)+'-01-01T04:59:00Z')
   assert.deepEqual((await tasks()).map(t=>t.id).sort(),currentTasks.map(t=>t.id).sort())
   assert.deepEqual((await enrollments()).map(e=>[e.donor_id,e.journey_id,e.anniversary_on]).sort((a,b)=>a[2].localeCompare(b[2])),expectedDays.map(on=>[eligible.id,series.id,on]))
  }
  assert.equal(new Set((await enrollments()).map(e=>e.id)).size,2)
  const audit=await h.get('/api/coffer/audit?action=journey.enroll&record='+eligible.id)
  assert.deepEqual(audit.rows.map(r=>JSON.parse(r.detail).anniversaryOn).sort(),expectedDays)
  const history=await h.get('/api/coffer/donors/'+eligible.id)
  assert.deepEqual(history.journeys.map(e=>e.anniversary_on),expectedDays)
  for(const d of [inactive,deceased,noConsent,differentDay])assert.deepEqual((await h.get('/api/coffer/donors/'+d.id)).journeys,[])
  const page=await h.request('/app/donors/'+eligible.id,{as:admin.cookie})
  assert.equal(page.status,200)
  const html=await page.text()
  assert.match(html,/Annual donor thank-you[\s\S]*?Giving anniversary · December 31, 2024/)
  assert.match(html,/Annual donor thank-you[\s\S]*?Giving anniversary · December 31, 2025/)

  at='2026-01-01T04:59:10Z'
  const survivor=await donor(h,'Emery Survivor',{},options())
  survivorId=survivor.id
  const compare=await h.get(`/api/coffer/duplicates/compare?source=${eligible.id}&target=${survivorId}`,options())
  await command('donor.merge',{sourceDonorId:eligible.id,donorId:survivorId,sourceVersion:compare.source.version,version:compare.target.version,reason:'duplicate_record'})
  await tick('2026-01-01T04:59:30Z')
  expectedHistory=(await h.get('/api/coffer/donors/'+survivorId)).journeys
  assert.deepEqual(expectedHistory.map(e=>[e.id,e.anniversary_on]),history.journeys.map(e=>[e.id,e.anniversary_on]))
  assert.equal(expectedHistory.at(-1).status,'merged')
  const mergedTasks=await tasks()
  assert.equal(mergedTasks.length,2,'Merging an enrolled donor does not create another task that year')
  assert.ok(mergedTasks.every(task=>task.donor_id===survivorId))
  expectedTasks=archivedTasks(mergedTasks)
  saved=await archive(h)
 },{entry:'tests/journeys-worker.ts',triggerHandlers:true})

 await run(async h=>{
  assert.deepEqual((await h.get('/api/coffer/journeys')).journeys,[])
  assert.equal((await restore(h,saved)).phase,'complete')
  assert.deepEqual((await h.get('/api/coffer/donors/'+survivorId)).journeys,expectedHistory)
  assert.deepEqual(archivedTasks((await h.get('/api/coffer/tasks')).tasks),expectedTasks)
  await h.command('donor.erase',{donorId:survivorId,confirm:'ERASE'})
  const db=await h.mf.getD1Database('DB')
  assert.equal(await db.prepare('SELECT count(*) AS n FROM cf_journey_enrollments').first('n'),0)
  assert.equal(await db.prepare('SELECT count(*) AS n FROM cf_journey_steps').first('n'),0)
 },{entry:'tests/journeys-worker.ts'})
}
