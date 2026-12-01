import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {withBrowserWorker} from './browser-worker.mjs'
import {donor} from './harness.mjs'
import {prepareVerifiedMail} from './verified-mail-edge.mjs'

const route='/api/coffer/move-in'
const rules={
 'No text outreach':{type:'withdraw',channels:['sms']},
 'Volunteer legacy':{type:'tag'},
 'Old export marker':{type:'ignore'},
 'Annual appeal only':{type:'limit',maxAsks:1},
}
const mappingLines='No text outreach = withdraw sms\nVolunteer legacy = tag\nOld export marker = skip\nAnnual appeal only = limit 1'
const answers=rows=>Object.fromEntries(rows.map(row=>[row.channel,row.status]))

export async function moveInPreferencesJourney(h,source) {
 const csv=await readFile(`tests/fixtures/move-in/preferences/${source}.csv`)
 const input={source,files:[{name:'constituents.csv',base64:csv.toString('base64')}]}
 const post=(action,body,options)=>h.api(route+'/'+action,body,options)
 const preview=await post('preview',input)
 assert.equal(preview.canApply,false)
 assert.deepEqual(preview.unmappedSolicitCodes.sort(),Object.keys(rules).sort())
 assert.equal(preview.counts.channelPreferences,36)
 assert.deepEqual(answers(preview.channelWithdrawals.filter(r=>r.donorExternalId==='unknown')),{email:'unknown',mail:'unknown',sms:'unknown',phone:'unknown'})
 assert.deepEqual(answers(preview.channelWithdrawals.filter(r=>r.donorExternalId==='phone-out')),{email:'granted',mail:'granted',sms:'unknown',phone:'withdrawn'})
 await post('apply',{id:preview.id,fingerprint:preview.fingerprint},{status:409})
 const invalid=await post('preview',{...input,solicitCodes:{...rules,'No text outreach':{type:'withdraw',channels:['fax']}}})
 assert.equal(invalid.canApply,false)
 assert.ok(invalid.diagnostics.some(d=>d.code==='SOLICITATION_MAPPING'))
 const overridden=await post('preview',{...input,solicitCodes:{...rules,'Do Not Mail':{type:'ignore'}}})
 assert.equal(overridden.canApply,false)
 assert.ok(overridden.diagnostics.some(d=>d.code==='SOLICITATION_MAPPING'&&d.message.includes('fixed meaning')))

 const ready=await post('preview',{...input,solicitCodes:rules})
 assert.equal(ready.canApply,true,JSON.stringify(ready.diagnostics))
 assert.equal(ready.needsAcceptance,false,JSON.stringify(ready.unmapped))
 const reconciliation=(result,key)=>result.reconciliation.find(row=>row.key===key)
 const counts=row=>[row.sourceCount,row.cofferCount,row.matches]
 assert.deepEqual(counts(reconciliation(ready,'sms withdrawals')),[1,1,true])
 const page=await (await h.request('/app/move-in/crm/review?id='+ready.id)).text()
 assert.match(page,/<th>Email<\/th><th>Postal mail<\/th><th>SMS<\/th><th>Phone<\/th>/)
 assert.match(page,/Imported Preference Unknown Preferences · unknown<\/td><td data-label="Email">Unknown<\/td><td data-label="Postal mail">Unknown<\/td><td data-label="SMS">Unknown<br>2025-02-03<\/td><td data-label="Phone">Unknown<\/td>/)
 assert.match(page,/No text outreach = withdraw sms/)
 assert.equal((await h.get('/api/coffer/donors')).total,0)
 if(process.env.COFFER_CRM_PREFERENCES_BROWSER)await nativeReview(h,source,csv)
 const apply=async review=>{
  let job=await post('apply',{id:review.id,fingerprint:review.fingerprint,acknowledged:'no'})
  while(job.state==='applying')job=await post('continue',{id:review.id})
  assert.equal(job.state,'completed')
  return job
 }
 await apply(ready)
 const names=new Map(csv.toString().trimEnd().split('\n').slice(1).map(row=>{const [id,name]=row.split(',');return [name,id]}))
 names.set('Imported Preference Second','second')
 const group=async()=>Object.fromEntries((await h.get('/api/coffer/donors?q=Imported%20Preference')).donors.map(d=>[names.get(d.name),d.id]))
 const donors=await group()
 const detail=donor=>h.get('/api/coffer/donors/'+donors[donor])
 const consent=async(donor,channel)=>(await detail(donor)).consents.find(c=>c.channel===channel)
 const {timezone}=await h.get('/api/coffer/settings')
 const organizationDate=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'})
 const appliedOn=organizationDate.format(new Date((await detail('unknown')).consents[0].recorded_at))
 for(const [donor,channel,status,on] of [
  ['email-out','email','withdrawn',source==='bloomerang'?'2025-02-06':appliedOn],
  ['mail-out','mail','withdrawn',appliedOn],
  ['unknown','sms','unknown','2025-02-03'],
  ['unknown','phone','unknown',appliedOn],
  ['yes','email','granted','2025-02-06'],
  ['local','sms','withdrawn','2025-02-08'],
  ['flag','mail','withdrawn',appliedOn],
  ['phone-out','phone','withdrawn','2025-02-04'],
 ]) {
  const row=await consent(donor,channel)
  assert.deepEqual([row.status,row.method,row.captured_on],[status,source+' export',on])
  assert.ok(row.recorded_at)
 }
 assert.match((await consent('local','sms')).evidence,/No text outreach; yes/)
 assert.match((await consent('flag','mail')).evidence,/yes; mail opt-out: yes/)
 const stop=(await detail('stop')).solicitation
 assert.deepEqual([stop.type,stop.source_ref,stop.source_on],['stop',source+':stop',appliedOn])
 const limit=(await detail('limit')).solicitation
 assert.deepEqual([limit.type,limit.max_asks],['limit',1])
 assert.deepEqual((await detail('local')).ruleTags.map(r=>r.tag),['Volunteer legacy'])
 assert.deepEqual(answers((await detail('yes')).consents),{email:'granted',mail:'granted',sms:'granted',phone:'granted'})
 assert.equal((await apply(ready)).unchanged,true)
 assert.equal((await detail('yes')).consents.length,4)
 const otherSource=source==='lgl'?'bloomerang':'lgl'
 const other=await readFile(`tests/fixtures/move-in/preferences/${otherSource}.csv`)
 const separate=await post('preview',{source:otherSource,files:[{name:'constituents.csv',base64:other.toString('base64')}]})
 assert.deepEqual(separate.unmappedSolicitCodes.sort(),Object.keys(rules).sort(),'Each CRM has its own reviewed code meanings')

 const list=await h.command('list.save',{name:'Imported preference donors',filters:{q:'Imported Preference'}})
 async function firstAppeal(channel,eligible,withdrawn) {
  const appeal=await h.command('appeal.prepare',{name:'First imported '+channel+' appeal',channel,listId:list.id,onePiecePer:'constituent'})
  assert.deepEqual([appeal.excluded['no consent recorded'],appeal.excluded['consent withdrawn'],appeal.excluded['do not solicit']],[1,withdrawn,1])
  const saved=await h.get('/api/coffer/appeals/'+appeal.id)
  assert.deepEqual(saved.recipients.map(r=>r.donor_id).sort(),eligible.map(id=>donors[id]).sort())
 }
 await firstAppeal('email',['mail-out','yes','phone-out','local','flag','limit'],1)
 await prepareVerifiedMail(h)
 await firstAppeal('mail',['email-out','yes','phone-out','local','limit'],2)

 const staff=(id,channel,status)=>h.command('consent.record',{donorId:donors[id],channel,status,method:'paper form',evidence:'Staff reviewed the donor’s latest request',capturedOn:appliedOn})
 await staff('email-out','email','granted')
 await h.command('solicitation.set',{donorId:donors.stop,version:stop.version,type:'none',startsOn:appliedOn})
 const local=csv.toString().split('\n').find(row=>row.startsWith('local,'))
 const extra=local.replace('local,Imported Preference Local Codes,local@example.test,207','second,Imported Preference Second,second@example.test,299')
 const rerun=await post('preview',{source,files:[{name:'constituents.csv',base64:Buffer.from(csv.toString()+extra+'\n').toString('base64')}]})
 assert.equal(rerun.canApply,true,JSON.stringify(rerun.diagnostics))
 assert.deepEqual(rerun.solicitCodes,rules,'The next upload reuses this CRM’s completed review')
 assert.ok(rerun.diagnostics.some(d=>d.code==='PREFERENCE_KEPT'&&d.message.includes('email-out')))
 assert.ok(rerun.diagnostics.some(d=>d.code==='PREFERENCE_KEPT'&&d.message.includes('solicitation')))
 assert.deepEqual(counts(reconciliation(rerun,'email withdrawals')),[1,0,false])
 assert.deepEqual(counts(reconciliation(rerun,'Solicitation restrictions')),[2,1,false])
 await staff('yes','mail','withdrawn')
 const edited={email:(await detail('email-out')).consents,mail:(await detail('yes')).consents,stop:(await detail('stop')).solicitation}
 await apply(rerun)
 const checked=(await h.get(route+'/journal?id='+rerun.id)).job.check_report
 assert.deepEqual(counts(checked.rows.find(row=>row.key==='mail withdrawals')),[2,3,false])
 assert.deepEqual(counts(checked.rows.find(row=>row.key==='email grants')),[8,9,false])
 assert.deepEqual((await detail('email-out')).consents,edited.email)
 assert.deepEqual((await detail('yes')).consents,edited.mail)
 assert.deepEqual((await detail('stop')).solicitation,edited.stop)
 const second=await h.get('/api/coffer/donors/'+(await group()).second)
 assert.equal(second.consents.find(c=>c.channel==='sms').status,'withdrawn')
 assert.deepEqual(second.ruleTags.map(r=>r.tag),['Volunteer legacy'])
 await post('undo',{id:rerun.id})
 assert.deepEqual(await group(),donors)
 assert.deepEqual((await detail('email-out')).consents,edited.email)
 await post('undo',{id:ready.id},{status:409})

 // Give two records the legacy references that an older import could have
 // left before this preference workflow existed. Merge through the native door.
 const original=await donor(h,'Legacy original',{email:'original@example.test'})
 const copy=await donor(h,'Legacy duplicate',{email:'duplicate@example.test'})
 const db=await h.mf.getD1Database('DB')
 await db.batch([
  db.prepare('UPDATE cf_donors SET source_ref=? WHERE id=?').bind(source+':original',original.id),
  db.prepare('UPDATE cf_donors SET source_ref=? WHERE id=?').bind(source+':duplicate',copy.id),
 ])
 const compared=await h.get(`/api/coffer/duplicates/compare?source=${copy.id}&target=${original.id}`)
 await h.command('donor.merge',{sourceDonorId:copy.id,donorId:original.id,sourceVersion:compared.source.version,version:compared.target.version,reason:'duplicate_record'})
 const legacyInput=(originalAnswer,duplicateAnswer)=>({
  source,files:[{name:'legacy.csv',base64:Buffer.from([
   source==='lgl'?'LGL Constituent ID,Name,Email Preference,Communication Tags':'Account Number,Name,Email Preference,Communication Restrictions',
   'original,Legacy original,'+originalAnswer+',Do Not Solicit',
   'duplicate,Legacy duplicate,'+duplicateAnswer+',Annual appeal only',
  ].join('\n')).toString('base64')}],
 })
 for(const [first,last] of [['no','yes'],['yes','no']]) {
  const conflict=await post('preview',legacyInput(first,last))
  assert.equal(conflict.canApply,false)
  assert.ok(conflict.diagnostics.some(d=>d.code==='MERGED_PREFERENCE_CONFLICT'&&d.message.includes('email')))
  assert.ok(conflict.diagnostics.some(d=>d.code==='MERGED_PREFERENCE_CONFLICT'&&d.message.includes('solicitation')))
  await post('apply',{id:conflict.id,fingerprint:conflict.fingerprint},{status:409})
 }
 await h.command('consent.record',{donorId:original.id,channel:'email',status:'withdrawn',method:'paper form',evidence:'Staff confirmed the merged donor’s request',capturedOn:appliedOn})
 await h.command('solicitation.set',{donorId:original.id,version:0,type:'stop',startsOn:appliedOn})
 const resolved=await post('preview',legacyInput('no','yes'))
 assert.equal(resolved.canApply,true,JSON.stringify(resolved.diagnostics))
 await apply(resolved)
 const merged=await h.get('/api/coffer/donors/'+original.id)
 assert.equal(merged.consents.find(row=>row.channel==='email').status,'withdrawn')
 assert.equal(merged.solicitation.type,'stop')
}

async function nativeReview(h,source,csv) {
 await withBrowserWorker(h,async(context,origin)=>{
  const page=await context.newPage(), file={name:'constituents.csv',mimeType:'text/csv',buffer:csv}
  await page.goto(origin+'/app/move-in/crm')
  const upload=page.locator('form[action="/app/move-in/crm/preview"]').filter({has:page.locator('select[name=source]')})
  await upload.locator('select[name=source]').selectOption(source)
  await upload.locator('input[name=exports]').setInputFiles(file)
  await upload.getByRole('button',{name:'Preview exports'}).click()
  await page.waitForURL('**/app/move-in/crm/review?id=*')
  const again=page.locator('#again')
  await again.getByText('Codes needing a mapping',{exact:true}).waitFor()
  const preferenceTable=page.getByRole('heading',{name:'Channel preferences',exact:true}).locator('..').locator('table')
  for(const width of [1440,390]) {
   await page.setViewportSize({width,height:950})
   assert.deepEqual(await preferenceTable.locator('thead th').allTextContents(),['Constituent','Email','Postal mail','SMS','Phone'])
   assert.equal(await preferenceTable.locator('tbody tr').filter({hasText:'Unknown Preferences'}).locator('td[data-label]:visible').count(),4)
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }
  await again.locator('input[name=exports]').setInputFiles(file)
  await again.getByLabel('Code meanings').fill(mappingLines)
  await again.getByRole('button',{name:'Check the files again'}).click()
  await page.getByRole('heading',{name:'Reviewed communication codes'}).waitFor()
  await page.locator('input[name=confirm]').check()
  await page.getByRole('button',{name:'Move these records in'}).click()
  await page.waitForURL('**/app/move-in/crm/journal?id=*')
  await page.getByText('Moved in',{exact:true}).waitFor()
  await page.close()
 })
}
