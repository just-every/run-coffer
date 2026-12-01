import assert from 'node:assert/strict'
import {run,donor,archive,restore,installation} from './harness.mjs'
import {fundraiserAccessBrowser,teamAccessBrowser} from './team-access-browser.mjs'

const mailbox=n=>['synthetic-coffer-'+n,'example.test'].join('@')
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}}

async function portfolioAccess(h,{admin,target,other,opportunity,attachments,gift},directory){
 const fundraiser=await h.person(mailbox(5)),as={as:fundraiser.cookie},asAdmin={as:admin.cookie}
 const assigned=await h.command('portfolio.save',{name:'Library supporters',managerId:admin.id,untouchedDays:90})
 const second=await h.command('portfolio.save',{name:'School supporters',managerId:admin.id,untouchedDays:90})
 const outside=await h.command('portfolio.save',{name:'Other supporters',managerId:fundraiser.id,untouchedDays:90})
 const webhookInput={name:'Synthetic endpoint',endpoint:'https://receiver.example.test/team-access',events:['donor.created'],reviewed:'yes'}
 const webhook=await h.command('webhook.subscribe',webhookInput)
 const extra=await donor(h,'Synthetic Coffer Second Portfolio')
 const unassigned=await donor(h,'Synthetic Coffer No Portfolio')
 await h.command('webhook.pause',{subscriptionId:webhook.id,version:1})
 await h.command('webhook.resume',{subscriptionId:webhook.id,version:2,reviewed:'yes'})
 const webhooks=await h.get('/api/coffer/webhooks')
 const delivery=webhooks.deliveries.find(d=>d.subscription_id===webhook.id&&d.subject_id===extra.id)
 assert.equal(delivery.status,'held','The owner can replay this delivery after reapproving the endpoint')
 const assign=(donorId,portfolioId,previousPortfolioId)=>h.command('portfolio.assign',{donorId,portfolioId,previousPortfolioId})
 const {portfolios}=await h.get('/api/coffer/portfolios')
 const original=portfolios.find(p=>p.rows.some(row=>row.donor_id===target.id))
 await assign(target.id,assigned.id,original.id)
 await assign(extra.id,second.id)
 await assign(other.id,outside.id)
 const otherOpportunity=await h.command('prospect.save',{donorId:other.id,ownerId:fundraiser.id,stage:'cultivate',askAmount:'500',expectedCloseOn:'2027-09-01',nextStep:'Outside portfolio opportunity'})
 const otherFile=await h.api('/api/coffer/documents',{donorId:other.id,recordRef:'opportunity:'+otherOpportunity.id,title:'Other portfolio opportunity file',fileName:'synthetic-coffer-opportunity.txt',mediaType:'text/plain',contentBase64:Buffer.from('Other portfolio opportunity bytes').toString('base64')})
 const state=async()=> (await h.get('/api/coffer/team-access',asAdmin)).people.find(p=>p.id===fundraiser.id)
 const initial=await state(),input={operatorId:fundraiser.id,operatorVersion:initial.operator_version,version:initial.version,mode:'fundraiser'}
 await h.command('team.access',{...input,portfolioIds:[assigned.id]},{...as,status:403})
 await h.command('team.access',{...input,portfolioIds:[]},{...asAdmin,status:400})
 await h.command('team.access',{...input,portfolioIds:['missing-portfolio']},{...asAdmin,status:409})
 assert.deepEqual(await state(),initial)
 await fundraiserAccessBrowser(h,{admin,fundraiser,portfolios:[{...assigned,name:'Library supporters'},{...second,name:'School supporters'}],
  target,other:{...other,name:'Synthetic Coffer Other'},opportunity},directory)
 const granted=await state()
 assert.equal(granted.fundraiser,1)
 assert.deepEqual(granted.portfolioIds.sort(),[assigned.id,second.id].sort())
 assert.deepEqual((await h.get('/auth/session',as)).operator,fundraiser.session.operator,'Portfolio access preserves the native account')
 await h.command('team.access',{...input,portfolioIds:[outside.id]},{...asAdmin,status:409})
 const call={donorId:target.id,kind:'call',occurredOn:'2026-09-01',notes:'Call saved by the assigned fundraiser'}
 const saved=await h.command('interaction.record',call,as)
 for(const prefix of ['/api/coffer/','/api/coffer/v1/']){
  const constituents=await h.get(prefix+'donors',as)
  assert.deepEqual(constituents.data.map(r=>r.id).sort(),[target.id,extra.id].sort())
  const history=await h.get(prefix+'donors/'+target.id,as)
  assert.ok(history.timeline.some(n=>n.id===saved.id&&n.body===call.notes))
  assert.ok(history.timeline.some(n=>n.body==='Call saved from the fundraiser page'))
  assert.ok(!JSON.stringify(history).includes('Private research fact'))
  for(const record of [other,unassigned])await h.get(prefix+'donors/'+record.id,{...as,status:404})
  assert.deepEqual((await h.get(prefix+'opportunities',as)).data.map(r=>r.id),[opportunity.id])
  assert.deepEqual((await h.get(prefix+'opportunities?donorId='+other.id,as)).data,[])
  assert.equal((await h.get(prefix+'opportunities/'+opportunity.id,as)).data.id,opportunity.id)
  await h.get(prefix+'opportunities/'+otherOpportunity.id,{...as,status:404})
  await h.get(prefix+'gifts/'+gift.id,{...as,status:403})
 }
 for(const route of ['/api/coffer/prospects','/api/coffer/pipeline'])assert.deepEqual((await h.get(route,as)).data.map(r=>r.id),[opportunity.id])
 assert.equal((await h.request('/app/opportunities/'+otherOpportunity.id,as)).status,404)
 for(const route of ['/api/coffer/documents?donorId='+other.id,'/api/coffer/opportunities/'+otherOpportunity.id+'/documents']){
  assert.equal((await h.request(route,as)).status,403)
 }
 for(const {id} of [...attachments,otherFile]){
  for(const variant of ['preview','download']){
   const route='/api/coffer/documents/'+id+'/'+variant
   assert.equal((await h.request(route)).status,200)
   assert.equal((await h.request(route,as)).status,403)
  }
 }
 await h.api('/api/coffer/documents',{donorId:other.id},{...as,status:403})
 await h.api('/api/coffer/donors/'+target.id+'/data-request',{requestedOn:'2026-09-01',method:'phone'},{...as,status:403})
 await h.get('/api/coffer/research?donorId='+target.id,{...as,status:403})
 await h.api('/api/coffer/v1/interactions',call,{...as,status:403})
 await h.api('/api/coffer/v1/keys',{label:'Refused key',scope:'full'},{...as,status:403})
 await h.get('/api/coffer/v1/keys',{...as,status:403})
 await h.get('/api/coffer/webhooks',{...as,status:403})
 assert.equal((await h.request('/app/webhooks',as)).status,403)
 for(const [command,details] of [
  ['webhook.subscribe',webhookInput],
  ['webhook.rotate',{subscriptionId:webhook.id,version:3,overlapMinutes:0,reviewed:'yes'}],
  ['webhook.replay',{deliveryId:delivery.id,reviewed:'yes'}],
 ]) assert.equal((await h.command(command,details,{...as,status:403})).error,'PORTFOLIO_ACCESS')
 assert.deepEqual(await h.get('/api/coffer/webhooks'),webhooks,'Refusals leave endpoint approval, signing-key custody and deliveries intact')
 await h.command('donor.update',{donorId:target.id,name:'Refused change'},{...as,status:403})
 await h.command('interaction.record',{...call,kind:'meeting'},{...as,status:403})
 await h.command('interaction.record',{...call,confidential:true},{...as,status:403})
 await h.command('interaction.record',{...call,acknowledgeGiftId:gift.id},{...as,status:403})
 const deniedCall={...call,donorId:other.id}
 await h.command('interaction.record',deniedCall,{...as,status:404})
 const form=new URLSearchParams({command:'interaction.record',...deniedCall})
 assert.equal((await h.request('/app/actions',{...as,method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},raw:form.toString()})).status,404)
 const reads=(await h.get('/api/coffer/audit?action=team.read&person='+fundraiser.id)).rows
 assert.ok(reads.some(r=>r.subject_id===target.id&&r.donor_id===target.id),'Successful scoped reads are audited')
 assert.ok(reads.every(r=>![other.id,otherOpportunity.id,unassigned.id].includes(r.subject_id)),'Refused IDs do not create successful read events')

 // A long history on the same day must not hide a newly saved call.
 const db=await h.mf.getD1Database('DB')
 await db.prepare(`WITH RECURSIVE entries(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM entries WHERE n<50)
  INSERT INTO cf_donor_notes(id,donor_id,occurred_on,body,source,recorded_at,recorded_by)
  SELECT printf('00000000-0000-0000-0000-%012d',n),?,?,'Earlier note','Coffer','2026-09-01T00:00:00Z','Fixture' FROM entries`)
  .bind(extra.id,call.occurredOn).run()
 const secondCall=await h.command('interaction.record',{...call,donorId:extra.id},as)
 const sameDay=await h.get('/api/coffer/donors/'+extra.id,as)
 assert.equal(sameDay.timeline.length,50)
 assert.equal(sameDay.timeline[0].id,secondCall.id)
 await assign(target.id,outside.id,assigned.id)
 await h.get('/api/coffer/donors/'+target.id,{...as,status:404})
 await h.get('/api/coffer/v1/opportunities/'+opportunity.id,{...as,status:404})
 await h.command('interaction.record',call,{...as,status:404})
 await assign(target.id,assigned.id,outside.id)
 const changed={...input,version:granted.version,portfolioIds:[second.id]}
 await h.command('team.access',changed,asAdmin)
 await h.get('/api/coffer/donors/'+target.id,{...as,status:404})
 await h.command('interaction.record',call,{...as,status:404})
 assert.equal((await h.get('/api/coffer/donors/'+extra.id,as)).data.id,extra.id)
 const removed=await h.command('team.access',{...changed,version:changed.version+1,mode:'native'},asAdmin)
 assert.deepEqual((await state()).portfolioIds,[])
 await h.command('team.access',{...changed,version:removed.version},asAdmin)
 const audit=await h.get('/api/coffer/audit?action=interaction.record')
 const calls=audit.rows.filter(r=>r.actor_id===fundraiser.id)
 assert.equal(calls.length,3,'Only the three authorized calls were recorded')
 assert.ok(calls.some(r=>r.subject_id===saved.id&&r.donor_id===target.id))
 return fundraiser
}

export async function teamAccessJourney(){
 let pauseToken=false,pauseAddress=false,tokenEntered=deferred(),tokenRelease=deferred(),addressEntered=deferred(),addressRelease=deferred()
 let pauseChimp=null,chimpEntered=deferred(),chimpRelease=deferred()
 const chimpDefinitions=new Map(),chimpWrites=[],chimpEmail=mailbox(4)
 const calls=[]
 await run(async h=>{
  const owner=(await h.get('/auth/session')).operator,member=await h.person(mailbox(1)),admin=await h.person(mailbox(2),'admin')
  const target=await donor(h,'Synthetic Coffer Constituent',{email:null}),other=await donor(h,'Synthetic Coffer Other',{email:null})
  const gift=await h.command('gift.record',{donorId:target.id,amount:'125',receivedOn:'2026-09-01',fund:'Library',method:'cash',goods:'none'})
  const pledge=await h.command('pledge.create',{donorId:target.id,amount:'300',pledgedOn:'2026-09-01',dueBy:'2027-09-01',fund:'Library',installments:[{dueOn:'2027-09-01',amount:'300'}]})
  const task=await h.command('task.create',{donorId:target.id,ownerId:member.id,kind:'call',title:'Ordinary thank-you task',dueOn:'2027-09-01',isAsk:false})
  const opportunity=await h.command('prospect.save',{donorId:target.id,ownerId:member.id,stage:'cultivate',askAmount:'1000',expectedCloseOn:'2027-09-01',nextStep:'Discuss the library'})
  await h.command('interaction.record',{donorId:target.id,kind:'note',occurredOn:'2026-09-01',notes:'Ordinary timeline fact'})
  const confidential=await h.command('interaction.record',{donorId:target.id,kind:'note',occurredOn:'2026-09-01',notes:'Private research fact',confidential:true})
  const doc=await h.api('/api/coffer/documents',{donorId:target.id,recordRef:'donor:'+target.id,title:'Private attachment',fileName:'synthetic-coffer-1.txt',mediaType:'text/plain',contentBase64:Buffer.from('Private attachment bytes').toString('base64')})
  const attachments=[doc]
  for(const recordRef of ['gift:'+gift.id,'pledge:'+pledge.id,'opportunity:'+opportunity.id]){
   attachments.push(await h.api('/api/coffer/documents',{donorId:target.id,recordRef,title:'Private record attachment',fileName:'synthetic-coffer-2.txt',mediaType:'text/plain',contentBase64:Buffer.from('Private record bytes').toString('base64')}))
  }
  attachments.push(await h.api('/api/coffer/documents',{donorId:other.id,recordRef:'donor:'+other.id,title:'Foreign attachment',fileName:'synthetic-coffer-3.txt',mediaType:'text/plain',contentBase64:Buffer.from('Foreign record bytes').toString('base64')}))
  const state=async()=> (await h.get('/api/coffer/team-access')).people.find(p=>p.id===member.id)
  const set=async(readOnly,options={})=>{
   const s=await state()
   return h.command('team.access',{operatorId:member.id,operatorVersion:s.operator_version,version:s.version,readOnly:readOnly?'1':'0'},options)
  }
  const native=(await h.get('/auth/session',{as:member.cookie})).operator
  assert.equal(native.role,'member')
  await set(false)
  await h.command('donor.create',{name:'Synthetic Member Entry'},{as:member.cookie})
  for(const as of [member.cookie]){
   await set(true,{as,status:403})
   await h.get('/api/coffer/team-access',{as,status:403})
  }
  const agent=await h.command('agent.create',{label:'Synthetic read restriction probe'})
  await h.command('team.access',{},{as:'',headers:{authorization:'Bearer '+agent.token},status:403})
  await h.command('team.access',{operatorId:owner.id,operatorVersion:owner.version,version:0,readOnly:'1'},{status:409})
  await h.command('team.access',{operatorId:admin.id,operatorVersion:admin.session.operator.version,version:0,readOnly:'1'},{status:409})
  const inactive=await h.person(mailbox(3))
  await h.api('/auth/operator/status',{operatorId:inactive.id,status:'inactive'})
  await h.command('team.access',{operatorId:inactive.id,operatorVersion:inactive.session.operator.version,version:0,readOnly:'1'},{status:409})
  const beforeNative=await h.get('/auth/session',{as:member.cookie})
  // Exercise the actual native assignment form and persisted views at both widths.
  const directory=process.env.COFFER_TEAM_BROWSER??'.cache/team-access'
  await teamAccessBrowser(h,{member,donor:{...target,name:'Synthetic Coffer Constituent'}},directory)
  const afterNative=await h.get('/auth/session',{as:member.cookie})
  assert.equal(afterNative.id,beforeNative.id)
  assert.deepEqual(afterNative.operator,beforeNative.operator,'Coffer restrictions preserve the native account and role')
  const as={as:member.cookie}
  const read=path=>h.get(path,as)
  for(const [resource,record] of [['gifts',gift],['pledges',pledge],['tasks',task],['opportunities',opportunity]]){
   for(const prefix of ['/api/coffer/','/api/coffer/v1/']){
    const result=await read(prefix+resource)
    assert.ok(result.data.some(r=>r.id===record.id),resource+' seeded record is readable')
    assert.equal((await read(prefix+resource+'/'+record.id)).data.id,record.id)
   }
  }
  for(const prefix of ['/api/coffer/','/api/coffer/v1/']){
   const result=await read(prefix+'donors/'+target.id)
   assert.equal(result.data.name,'Synthetic Coffer Constituent')
   assert.ok(result.timeline.some(n=>n.body==='Ordinary timeline fact'))
   assert.ok(!JSON.stringify(result).includes('Private research fact'))
   assert.ok(!JSON.stringify(result).includes('Private attachment'))
   assert.ok(!JSON.stringify(result).includes(confidential.id))
  }
  await h.get('/api/coffer/v1/interactions/'+confidential.id,{...as,status:404})
  for(const attachment of attachments){
   for(const kind of ['preview','download']){
    const path='/api/coffer/documents/'+attachment.id+'/'+kind
    assert.equal((await h.request(path)).status,200,'The owner can open the existing attachment')
    assert.equal((await h.request(path,as)).status,403,'A restricted member cannot open any parent record file')
   }
  }
  const businessBefore=(await h.get('/api/coffer/donors/'+target.id))
  const effects=calls.length,mails=h.messages.length
  // Each family reaches the public command door, with an otherwise meaningful target.
  for(const command of ['donor.create','donor.update','donor.profile','donor.merge','donor.unmerge','donor.erase',
   'gift.record','gift.reverse','gift.classify','gift.acknowledge','gift.resetAcknowledgment','gift.doNotAcknowledge',
   'softCredit.acknowledge','softCredit.resetAcknowledgment','softCredit.doNotAcknowledge',
   'household.update','household.confirmNames','household.defaultsPreview','household.defaults',
   'person.defaults','consent.record','pledge.create','pledge.remind','pledge.reduce','pledge.writeOff','pledge.releaseEmail',
   'task.create','task.complete','task.teamSave','task.policy','task.reminders','prospect.save',
   'interaction.record','proposal.attach','grant.attach','ack.prepare','ack.approve','ack.send','ack.export',
   'appeal.prepare','appeal.approve','appeal.export','appeal.send','settings.update','agent.create','agent.revoke',
   'apiKey.create','apiKey.revoke','webhook.subscribe','webhook.rotate','webhook.resume','webhook.replay',
   'research.screen','address.verify','calendar.start','calendar.log','marketing.sync','sms.send','team.access']){
   const result=await h.command(command,{donorId:target.id,version:businessBefore.donor.version,id:gift.id,amount:'10',name:'Refused mutation'}, {...as,status:403})
   assert.equal(result.error,'READ_ONLY',command)
  }
  const forbidden=[
   '/api/coffer/notes/'+confidential.id,'/api/coffer/research?donorId='+target.id,
   '/api/coffer/documents?donorId='+target.id,'/api/coffer/documents/'+doc.id+'/preview','/api/coffer/documents/'+doc.id+'/download',
   '/api/coffer/opportunities/'+opportunity.id+'/documents','/api/coffer/proposals/'+doc.id+'/download','/api/coffer/grant-documents/'+doc.id+'/download',
   '/api/coffer/letters','/api/coffer/appeals','/api/coffer/households/'+target.id,
   '/api/coffer/audit.csv','/api/coffer/donors.csv','/api/coffer/exports','/api/coffer/reports/builder','/api/coffer/reports/custom-fields.csv',
   '/api/coffer/calendar/events','/app/calendar/google/callback?code=synthetic-coffer-1&state=synthetic-coffer-2',
   '/api/coffer/giving/plans/new?donorId='+target.id,'/api/coffer/payments','/api/coffer/webhooks','/api/coffer/v1/keys',
   '/api/coffer/v1/plans','/api/coffer/v1/donors/'+target.id+'/consents',
   '/app/reports/builder?download=1','/app/reports/honor-roll','/app/api-keys','/app/webhooks','/app/data','/app/agent','/app/settings',
   '/api/portability/exports']
  for(const path of forbidden)assert.equal((await h.request(path,as)).status,403,path)
  for(const [path,method] of [['/app/actions','POST'],['/app/documents','POST'],['/api/coffer/documents','POST'],
   ['/api/coffer/donors/'+target.id+'/data-request','POST'],['/api/coffer/v1/donors','POST'],
   ['/api/coffer/v1/gifts','POST'],['/api/coffer/v1/tasks','POST'],['/api/coffer/v1/donors/'+target.id,'PUT'],
   ['/api/coffer/giving/plans','POST'],['/api/coffer/giving/campaigns','POST'],['/app/people/invite','POST'],
   ['/api/portability/exports','POST']]){
   assert.equal((await h.request(path,{...as,method,body:{donorId:target.id}})).status,403,path)
  }
  assert.equal(calls.length,effects,'Refused transports make no provider call')
  assert.equal(h.messages.length,mails,'Refused transports send no mail')
  const businessAfter=await h.get('/api/coffer/donors/'+target.id)
  assert.deepEqual(businessAfter,businessBefore,'Refused actions change no donor or business facts')
  const fundraiser=await portfolioAccess(h,{admin,target,other,opportunity,attachments,gift},directory)
  // Current owner and admin can explicitly remove or reapply the restriction.
  const stale=await state()
  await set(false,{as:admin.cookie})
  await h.command('team.access',{operatorId:member.id,operatorVersion:stale.operator_version,version:stale.version,readOnly:'1'},{status:409})
  await h.command('donor.create',{name:'Synthetic Restored Native Entry'},as)
  const current=await state(),input={operatorId:member.id,operatorVersion:current.operator_version,version:current.version,readOnly:'1'}
  const concurrent=await Promise.all([h.request('/api/coffer/commands',{method:'POST',body:{command:'team.access',input}}),h.request('/api/coffer/commands',{method:'POST',body:{command:'team.access',input:{...input,readOnly:'0'}}})])
  assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409])
  await set(false)
  // A member's entry is authorized, then restriction changes while the network
  // edge is serving its address check. The business write must roll back.
  await h.command('address.processing',{version:0,enabled:'yes',pafReference:'synthetic-coffer-1',pafSigner:'Synthetic Coffer Signer',pafSignedOn:'2025-01-01',pafLicensee:'Melissa',reviewed:'yes'})
  pauseAddress=true
  const pending=h.command('donor.create',{name:'Synthetic Inflight Entry',addressLine1:'1 Main Street',city:'Springfield',region:'IL',postalCode:'62701'},{...as,status:401})
  await addressEntered.promise
  await set(true)
  await set(false)
  addressRelease.resolve()
  assert.equal((await pending).error,'SESSION_CHANGED')
  assert.equal((await h.get('/api/coffer/donors?q=Synthetic%20Inflight%20Entry')).donors.length,0)
  pauseAddress=false
  await h.command('address.processing',{version:1,enabled:false})
  await set(false)
  // A member's consent entry legitimately syncs Mailchimp. Restriction changes
  // during a provider read or field creation must stop every later submission.
  const chimpDonor=await donor(h,'Synthetic Coffer Provider Donor',{email:chimpEmail})
  const syncConsent=(options={})=>h.command('consent.record',{donorIds:[chimpDonor.id],channel:'email',status:'granted',method:'paper form',evidence:'Synthetic explicit permission',capturedOn:'2026-09-01'},{...as,...options})
  await h.command('marketing.connectMailchimp',{apiKey:'synthetic-us21'})
  await h.command('marketing.chooseAudience',{listId:'synthetic-coffer-list',fromName:'Synthetic Coffer',fromEmail:chimpEmail})
  await syncConsent()
  assert.equal(chimpDefinitions.size,9,'Allowed sync creates the name definitions')
  assert.equal(chimpWrites.at(-1).method,'PATCH')
  assert.equal(chimpWrites.at(-1).body.merge_fields.CF_ENVELOP,'Synthetic Coffer Provider Donor','Allowed member sync submits the donor name')
  for(const phase of ['read','create']){
   if(phase==='create')for(const tag of ['CF_INFORM','CF_FORMAL'])chimpDefinitions.delete(tag)
   chimpEntered=deferred();chimpRelease=deferred();pauseChimp=phase
   const pendingSync=syncConsent({status:401})
   await chimpEntered.promise
   const submitted=chimpWrites.length,requests=calls.length
   await set(true)
   // Removing the restriction cannot revive a request captured at an old version.
   if(phase==='create')await set(false)
   chimpRelease.resolve()
   assert.equal((await pendingSync).error,'SESSION_CHANGED')
   assert.equal(chimpWrites.length,submitted,'Restriction change during '+phase+' prevents further Mailchimp writes')
   assert.equal(calls.length,requests,'Restriction change during '+phase+' prevents further Mailchimp requests')
   pauseChimp=null
   await set(false)
   await syncConsent()
   assert.equal(chimpDefinitions.size,9)
   assert.equal(chimpWrites.at(-1).method,'PATCH','A fresh authorized request can sync after explicit removal')
  }
  // A completed token refresh is followed by a fresh authority check before
  // submitting any event request. Fakes exist only at Google's network edge.
  await h.command('calendar.configure',{clientId:'synthetic-coffer-client',clientSecret:'synthetic-coffer-secret',confirm:'yes'})
  const start=await h.command('calendar.start',{confirm:'yes'},as)
  const stateToken=new URL(start.authorizeUrl).searchParams.get('state')
  assert.equal((await h.request('/app/calendar/google/callback?code=synthetic-coffer-code&state='+stateToken,as)).status,303)
  const allowed=await read('/api/coffer/calendar/events')
  assert.equal(allowed.events[0].summary,'Synthetic calendar meeting')
  const eventCalls=calls.filter(c=>c.includes('calendar/v3')).length
  pauseToken=true
  const inflight=h.get('/api/coffer/calendar/events',{...as,status:401})
  await tokenEntered.promise
  await set(true)
  tokenRelease.resolve()
  assert.equal((await inflight).error,'SESSION_CHANGED')
  assert.equal(calls.filter(c=>c.includes('calendar/v3')).length,eventCalls,'Restriction change prevents provider submission after token refresh')
  // Lifecycle changes cannot expose a foreign, merged or erased record.
  const history=await h.get('/api/coffer/donors/'+target.id),otherHistory=await h.get('/api/coffer/donors/'+other.id)
  await h.command('donor.merge',{sourceDonorId:other.id,sourceVersion:otherHistory.donor.version,donorId:target.id,version:history.donor.version,reason:'duplicate_record'})
  await h.get('/api/coffer/donors/'+other.id,{...as,status:404})
  assert.equal((await read('/api/coffer/donors/'+target.id)).data.id,target.id)
  await h.command('donor.erase',{donorId:target.id,confirm:'ERASE'})
  for(const attachment of attachments){
   assert.equal((await h.request('/api/coffer/documents/'+attachment.id+'/download',as)).status,403)
   assert.equal((await h.request('/api/coffer/documents/'+attachment.id+'/download',{as:fundraiser.cookie})).status,403)
  }
  const readsOfErased=()=>h.get('/api/coffer/audit?action=team.read&person='+member.id+'&record='+target.id)
  const priorReads=await readsOfErased()
  for(const prefix of ['/api/coffer/','/api/coffer/v1/']){
   await h.get(prefix+'donors/'+target.id,{...as,status:404})
   await h.get(prefix+'gifts/'+gift.id,{...as,status:404})
   assert.ok(!JSON.stringify(await read(prefix+'donors')).includes('Synthetic Coffer Constituent'))
  }
  assert.deepEqual(await readsOfErased(),priorReads,'Failed reads do not log new access to an erased identifier')
  const backup=await archive(h),fresh=await installation()
  try{
   await restore(fresh,backup)
   assert.deepEqual((await fresh.get('/api/coffer/team-access')).people,[],'Restore recreates no native members or privileges')
   assert.equal((await fresh.request('/api/coffer/donors',{as:member.cookie})).status,401)
   await fresh.get('/api/coffer/v1/donors',{as:fundraiser.cookie,status:401})
   const freshMember=await fresh.person(mailbox(1))
   assert.notEqual(freshMember.id,member.id)
   assert.equal((await fresh.get('/api/coffer/team-access')).people[0].read_only,0,'New account requires explicit access assignment; old identity is not restored')
   const freshFundraiser=await fresh.person(mailbox(5))
   const access=(await fresh.get('/api/coffer/team-access')).people.find(p=>p.id===freshFundraiser.id)
   assert.equal(access.fundraiser,0)
   assert.deepEqual(access.portfolioIds,[],'Restore does not recreate portfolio grants')
   await h.get('/api/coffer/v1/donors',{as:freshFundraiser.cookie,status:401})
  }finally{await fresh.close()}
  assert.equal((await h.request('/auth/session/revoke',{method:'POST',body:{sessionId:member.session.id}})).status,204)
  await h.get('/api/coffer/donors',{...as,status:401})
  const audit=await h.get('/api/coffer/audit?action=team.access')
  assert.ok(audit.rows.some(r=>r.actor_id===admin.id),'Admin restriction removal is audited')
  assert.ok(audit.rows.some(r=>r.actor_id===owner.id),'Owner assignments are audited')
 },{bindings:{SMARTY_AUTH_ID:'synthetic-coffer-1',SMARTY_AUTH_TOKEN:'synthetic-coffer-2',MELISSA_SMARTMOVER_KEY:'synthetic-coffer-3'},outbound:async request=>{
  const url=new URL(request.url);calls.push(url.origin+url.pathname)
  if(url.hostname==='us21.api.mailchimp.com'){
   const method=request.method,body=method==='GET'?null:await request.json()
   if(method!=='GET')chimpWrites.push({method,path:url.pathname,body})
   if(url.pathname==='/3.0/lists')return Response.json({lists:[{id:'synthetic-coffer-list',name:'Synthetic Coffer',stats:{member_count:1}}]})
   if(url.pathname.endsWith('/merge-fields')){
    if(method==='POST')chimpDefinitions.set(body.tag,body)
    if(pauseChimp===(method==='GET'?'read':'create')){chimpEntered.resolve();await chimpRelease.promise}
    return Response.json(method==='GET'?{merge_fields:[...chimpDefinitions.values()],total_items:chimpDefinitions.size}:body)
   }
   assert.match(url.pathname,/\/members\/[^/]+$/)
   assert.ok(['GET','PATCH'].includes(method))
   return Response.json({id:'synthetic-coffer-member',email_address:chimpEmail,status:'subscribed',merge_fields:body?.merge_fields??{}})
  }
  if(url.hostname==='us-street.api.smarty.com'){
   if(pauseAddress){addressEntered.resolve();await addressRelease.promise}
   const batch=JSON.parse(await request.text())
   return Response.json(batch.map((r,index)=>({input_id:r.input_id,input_index:index,candidate_index:0,delivery_line_1:'1 Main St',last_line:'Springfield IL 62701-0001',components:{primary_number:'1',street_name:'Main',street_suffix:'St',city_name:'Springfield',state_abbreviation:'IL',zipcode:'62701',plus4_code:'0001'},metadata:{record_type:'S',rdi:'Residential'},analysis:{dpv_match_code:'Y',dpv_footnotes:'AABB',dpv_vacant:'N',dpv_no_stat:'N',active:'Y'}})))
  }
  if(url.hostname==='oauth2.googleapis.com'){
   const params=new URLSearchParams(await request.text())
   if(params.get('grant_type')==='refresh_token'&&pauseToken){tokenEntered.resolve();await tokenRelease.promise}
   return Response.json({access_token:'synthetic-coffer-access',token_type:'Bearer',refresh_token:'synthetic-coffer-refresh',scope:'https://www.googleapis.com/auth/calendar.events.readonly'})
  }
  assert.equal(url.hostname,'www.googleapis.com')
  return Response.json({items:[{id:'synthetic-coffer-event',summary:'Synthetic calendar meeting',start:{dateTime:'2026-10-28T13:00:00Z'},end:{dateTime:'2026-10-28T14:00:00Z'}}]})
 }})
}
