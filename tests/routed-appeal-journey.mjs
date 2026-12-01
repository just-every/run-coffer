import assert from 'node:assert/strict'
import {csvRows,donor,run} from './harness.mjs'
import {prepareVerifiedMail} from './verified-mail-edge.mjs'

export function routedAppealJourney() {
 return run(async h => {
  const {command,get,request} = h
  const clock = {headers:{'x-test-now':'2026-10-14T16:00:00Z'}}
  const consent = (donorIds,channel,status='granted') => command('consent.record',{
   donorIds,channel,status,method:'paper form',evidence:'Signed campaign preferences',capturedOn:'2026-10-01',
  },clock)
  const give = (d,receivedOn,amount) => command('gift.record',{
   donorId:d.id,amount,receivedOn,method:'check',goods:'none',
  },clock)
  const submit = (command,fields) => request('/app/actions',{
   ...clock,method:'POST',headers:{...clock.headers,'content-type':'application/x-www-form-urlencoded'},
   raw:new URLSearchParams({command,...fields}).toString(),
  })
  const preview = async name => {
   const response = await submit('appeal.prepareRouted',{name})
   assert.equal(response.status,303,await response.text())
   const path = response.headers.get('location')
   assert.match(path,/^\/app\/appeals\/routed\/[a-f0-9-]+$/)
   return {path,id:path.split('/').at(-1),api:path.replace('/app/','/api/coffer/')}
  }

  const email = await donor(h,'Recent Email',{phone:'2175550111'},clock)
  const paper = await donor(h,'Paper Donor',{addressLine1:'32 Oak Street'},clock)
  const caller = await donor(h,'Lapsed Caller',{phone:'2175550133'},clock)
  const excluded = await donor(h,'Held Donor',{addressLine1:'',phone:'2175550144'},clock)
  const never = await donor(h,'Never Gave',{},clock)
  const restricted = await donor(h,'Restricted Donor',{},clock)
  await give(email,'2026-06-12','25')
  await give(paper,'2026-05-22','75')
  await give(caller,'2025-06-03','100')
  await give(excluded,'2026-07-01','30')
  await give(restricted,'2026-03-02','50')
  await consent([email.id,caller.id,never.id,restricted.id],'email')
  await consent([email.id,paper.id,excluded.id],'mail')
  await consent([email.id,caller.id,excluded.id],'phone')
  await consent([paper.id,excluded.id],'email','withdrawn')
  await command('communication.preferences',{donorId:excluded.id,channel:'phone',version:0,topics:['events'],frequency:'unlimited',confirm:'yes'},clock)
  await command('solicitation.set',{donorId:restricted.id,version:0,type:'stop',startsOn:'2026-01-01'},clock)
  await command('solicitation.set',{donorId:caller.id,version:0,type:'limit',maxAsks:1,startsOn:'2026-01-01'},clock)

  const index = await request('/app/appeals',clock)
  assert.equal(index.status,200)
  assert.match(await index.text(),/Preview email, print and calls/)
  const noPass = await preview('Before address verification')
  const unverified = await get(noPass.api,clock)
  assert.deepEqual(unverified.lists.mail,[])
  assert.equal(unverified.excluded.find(d => d.id === paper.id).reason.mail,'no current postal address pass')

  await prepareVerifiedMail(h,clock)
  const first = await preview('Autumn appeal')
  const review = await get(first.api,clock)
  assert.equal(review.appeal.call_before,'2025-10-14')
  const assignments = Object.fromEntries(Object.entries(review.lists).map(([channel,rows]) => [channel,rows.map(d => d.id)]))
  assert.deepEqual(assignments,{email:[email.id],mail:[paper.id],phone:[caller.id]})
  const assignedIds = Object.values(assignments).flat()
  assert.equal(new Set(assignedIds).size,assignedIds.length)
  assert.deepEqual(review.excluded.find(d => d.id === excluded.id).reason,{
   email:'consent withdrawn',mail:'no postal address',phone:'topic',
  })
  assert.equal(review.excluded.find(d => d.id === never.id).reason,'no positive gift')
  assert.equal(review.excluded.find(d => d.id === restricted.id).reason.email,'do not solicit')
  const reviewPage = await request(first.path,clock)
  assert.equal(reviewPage.status,200)
  const html = await reviewPage.text()
  for (const label of ['Email list (1)','Print batch (1)','Call list (1)','View exclusion reasons','Approve and release lists']) {
   assert.ok(html.includes(label),label)
  }
  const err = async (path,error,status=409,options={}) => {
   const response = await request(path,{...clock,...options})
   assert.equal(response.status,status)
   assert.equal((await response.json()).error,error)
  }
  await err(first.api+'/email.csv','NOT_APPROVED')
  const viewer = await h.person('data-entry@example.test')
  await err(first.api,'FORBIDDEN',403,{as:viewer.cookie})
  await command('appeal.approveRouted',{appealId:first.id},{...clock,as:viewer.cookie,status:403})

  await consent([caller.id],'phone','withdrawn')
  const stale = await command('appeal.approveRouted',{appealId:first.id},{...clock,status:409})
  assert.equal(stale.error,'ROUTED_APPEAL_CHANGED')
  await err(first.api+'/mail.csv','NOT_APPROVED')
  const stalePage = await (await request(first.path,clock)).text()
  assert.match(stalePage,/prepare a new preview/)
  assert.doesNotMatch(stalePage,/Approve and release lists/)

  await consent([caller.id],'phone')
  const current = await preview('Autumn appeal, reviewed')
  const competing = await preview('Other appeal from the same postal pass')
  const approval = await submit('appeal.approveRouted',{appealId:current.id})
  assert.equal(approval.status,303,await approval.text())
  assert.equal(approval.headers.get('location'),current.path)
  const usedPass = await command('appeal.approveRouted',{appealId:competing.id},{...clock,status:409})
  assert.equal(usedPass.error,'ROUTED_APPEAL_CHANGED')
  const approvedPage = await (await request(current.path,clock)).text()
  const files = {
   email:['name,email','Recent Email,recent.email@example.org'],
   mail:['name,address_line1,address_line2,city,state,zip,country,ask_amount','Paper Donor,32 Oak Street,,Springfield,IL,62701,US,75.00'],
   phone:['name,phone,last_gift,ask_amount','Lapsed Caller,2175550133,2025-06-03,100.00'],
  }
  for (const [channel,expected] of Object.entries(files)) {
   const path = current.path+'/'+channel+'.csv'
   assert.ok(approvedPage.includes(path))
   const output = await request(path,clock)
   assert.equal(output.status,200)
   assert.match(output.headers.get('content-disposition'),/attachment/)
   assert.deepEqual(csvRows(await output.text()),expected,channel)
  }
  await err(current.api+'/email.csv','FORBIDDEN',403,{as:viewer.cookie})
  const duplicate = await command('appeal.approveRouted',{appealId:current.id},{...clock,status:409})
  assert.equal(duplicate.error,'ALREADY_APPROVED')

  await consent([email.id],'phone','withdrawn')
  for (const channel of Object.keys(files)) await err(current.api+'/'+channel+'.csv','ROUTED_APPEAL_CHANGED')
 },{verifiedMail:true,entry:'tests/advancing-clock-worker.ts'})
}
