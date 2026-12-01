import assert from 'node:assert/strict'
import {createHash,createHmac,generateKeyPairSync,randomUUID,sign} from 'node:crypto'
import {run,donor,reviewed,settings,archive,restore,installation} from './harness.mjs'
import {exportsBrowser} from './exports-browser.mjs'

const types=['constituents','gifts','pledges','plans','consent','interactions','tasks','opportunities']
const key='synthetic-coffer-90',secret='synthetic-coffer-91',researchKey='synthetic-coffer-92'
const headers={'x-test-now':'2026-10-18T16:00:00Z'}

// Parse quoted records, including multiline notes and embedded JSON allocations.
export function parseCsv(input){
 const rows=[],row=[];let field='',quoted=false
 for(let i=0;i<input.length;i++){
  const ch=input[i]
  if(ch==='"'){if(quoted&&input[i+1]==='"'){field+='"';i++}else quoted=!quoted}
  else if(ch===','&&!quoted){row.push(field);field=''}
  else if(ch==='\r'&&input[i+1]==='\n'&&!quoted){row.push(field);rows.push([...row]);row.length=0;field='';i++}
  else field+=ch
 }
 assert.equal(quoted,false,'CSV quotes are balanced')
 const [columns,...records]=rows
 return records.map(values=>Object.fromEntries(columns.map((column,i)=>[column,values[i]])))
}

async function download(h,type,query,options={}){
 const response=await h.request(`/api/coffer/exports/${type}.csv?${query}`,{...options,headers:{...headers,...options.headers}})
 const body=await response.text();assert.equal(response.status,200,`${type} export: ${body}`)
 const rows=parseCsv(body);assert.equal(Number(response.headers.get('x-coffer-row-count')),rows.length)
 assert.ok(Date.parse(response.headers.get('x-coffer-as-of')))
 return {response,body,rows}
}

export async function exportsJourney(){
 let intent='';const sent=[],keys=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
 const plan={id:'synthetic-coffer-97',customer:'synthetic-coffer-95',created:Date.parse('2026-08-01T12:00:00Z')/1000,status:'active',cancel_at_period_end:false,items:{data:[{quantity:1,price:{unit_amount:2501}}]}}
 const invoice={id:'synthetic-coffer-1101',customer:plan.customer,currency:'usd',parent:{subscription_details:{subscription:plan.id}},status:'open',amount_paid:0,attempt_count:1,next_payment_attempt:null,status_transitions:{paid_at:null}}
 const publicKey=keys.publicKey.export({type:'spki',format:'der'}).toString('base64')
 const outbound=async request=>{
  const url=new URL(request.url)
  if(url.origin==='https://api.sendgrid.com'){sent.push(await request.json());return new Response(null,{status:202,headers:{'x-message-id':'synthetic-coffer-89'}})}
  if(url.origin==='https://api.wealthengine.com'){
   const body=await request.json()
   if(url.pathname==='/v1/session/create')return Response.json({_id:'synthetic-coffer-93'},{status:201})
   return Response.json({id:94,client_id:body.client_id,locations:[],wealth:{wealth_score:{text:'synthetic-coffer-private-research',value:70}},giving:{gift_capacity:{text:'synthetic-coffer-private-capacity'}}})
  }
  assert.equal(url.origin,'https://api.stripe.com')
  if(url.pathname==='/v1/customers')return Response.json({id:'synthetic-coffer-95'})
  if(url.pathname==='/v1/checkout/sessions'){
   const params=new URLSearchParams(await request.text());intent=params.get('subscription_data[metadata][coffer_intent]')
   return Response.json({id:'synthetic-coffer-96',url:'https://checkout.stripe.com/c/pay/synthetic-coffer-96'})
  }
  if(url.pathname==='/v1/subscriptions/synthetic-coffer-97')return Response.json({...plan,metadata:{coffer_intent:intent}})
  if(url.pathname==='/v1/invoices/'+invoice.id)return Response.json(invoice)
  const charge=url.pathname.match(/^\/v1\/charges\/synthetic-coffer-(204|205)$/)
  if(charge)return Response.json({id:`synthetic-coffer-${charge[1]}`,paid:true,status:'succeeded',amount:100,currency:'usd',created:1735732800,
   billing_details:{name:`${charge[1]==='204'?'\t':'\r'}synthetic-coffer-${charge[1]}`,email:`synthetic-coffer-${charge[1]}@example.test`}})
  assert.fail(`Unexpected export fixture network edge: ${url.pathname}`)
 }
 await run(async h=>{
  const get=(path,options={})=>h.get(path,{...options,headers:{...headers,...options.headers}})
  const command=(name,input={},options={})=>h.command(name,input,{...options,headers:{...headers,...options.headers}})
  const person=async(email,role='member')=>{
   const invited=await h.request('/app/people/invite',{method:'POST',headers:{...headers,'content-type':'application/x-www-form-urlencoded'},raw:new URLSearchParams({email,role,displayName:email.split('@')[0]}).toString()})
   assert.equal(invited.status,303,await invited.text())
   const message=sent.findLast(m=>m.personalizations.some(p=>p.to.some(to=>to.email===email)))
   const link=message.content.find(c=>c.type==='text/plain').value.match(/https?:\/\/[^\s<>]+\/auth\/confirm\?token=[^\s<>]+/)[0]
   const confirmed=await h.request('/auth/confirm',{method:'POST',as:'',body:{token:new URL(link).searchParams.get('token')},headers})
   assert.equal(confirmed.status,303);const cookie=confirmed.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ')
   return {cookie,id:(await get('/auth/session',{as:cookie})).operator.id}
  }
  const provider=async(id,type,objectId,at=headers['x-test-now'])=>{
   const raw=JSON.stringify({id,type,data:{object:{id:objectId}}}),timestamp=Math.floor(Date.parse(at)/1000)
   const signature=createHmac('sha256',secret).update(`${timestamp}.${raw}`).digest('hex')
   const response=await h.request('/api/coffer/giving/webhook',{method:'POST',as:'',raw,headers:{...headers,'x-test-now':at,'stripe-signature':`t=${timestamp},v1=${signature}`}})
   assert.equal(response.status,200,await response.text())
  }
  const owner=(await get('/auth/session')).operator
  const main=await donor(h,'synthetic-coffer-1 target',{email:'synthetic-coffer-1@example.test'})
  const outside=await donor(h,'synthetic-coffer-2',{email:'synthetic-coffer-2@example.test'})
  const merged=await donor(h,'synthetic-coffer-3 target',{email:'synthetic-coffer-3@example.test'})
  const erased=await donor(h,'synthetic-coffer-4 target',{email:'synthetic-coffer-4@example.test'})
  const member=await person('synthetic-coffer-5@example.test'),admin=await person('synthetic-coffer-6@example.test','admin')
  const agent=await command('agent.create',{label:'synthetic-coffer-7'}),asAgent={as:'',headers:{authorization:`Bearer ${agent.token}`}}
  const save={name:'Autumn donor follow-up',filters:{q:'target'}}
  await command('list.save',save,{as:'',status:401});await command('list.save',save,{as:member.cookie,status:403});await command('list.save',save,{...asAgent,status:403})
  const list=await command('list.save',save,{as:admin.cookie}),query=new URLSearchParams({list:`saved:${list.id}`})
  assert.deepEqual((await get('/api/coffer/lists')).lists.find(l=>l.id===list.id).filters,{q:'target',relationship:'',relatedTo:'',volunteer:'',solicitation:''})
  await command('list.save',{...save,listId:list.id,version:0},{status:400})
  const revised=await command('list.save',{...save,listId:list.id,version:1})
  await command('list.save',{...save,listId:list.id,version:1},{status:409})
  const gift=(d,amount,receivedOn='2025-01-01',extra={})=>command('gift.record',{donorId:d.id,amount,receivedOn,method:'check',goods:'none',...extra})
  const split=await gift(main,'123.45','2024-02-01',{allocations:[{fund:'synthetic-coffer-10',amountCents:10001},{fund:'synthetic-coffer-11',amountCents:2344}]})
  await gift(main,'300.01','2025-02-01')
  const reversed=await gift(main,'10.01','2025-03-01');await command('gift.reverse',{giftId:reversed.id,reason:'synthetic-coffer-12',reversedOn:'2025-03-02'})
  const otherGift=await gift(outside,'999.99');await command('softCredit.record',{giftId:otherGift.id,donorId:main.id,amount:'999.99'})
  await gift(merged,'7.89');await gift(erased,'8.88')
  const property=await command('inKind.save',{donorId:main.id,description:'synthetic-coffer-13 property',quantity:'1',statedValue:'900.09',receivedOn:'2023-01-01',goods:'none'})
  const pledge=await command('pledge.create',{donorId:main.id,amount:'100.03',pledgedOn:'2025-01-01',fund:'Unrestricted',installments:[{dueOn:'2026-11-01',amount:'100.03'}]})
  await command('consent.record',{donorIds:[main.id],channel:'email',status:'granted',method:'paper form',evidence:'synthetic-coffer-14',capturedOn:'2025-01-01'})
  await command('consent.record',{donorIds:[main.id],channel:'email',status:'withdrawn',method:'other',evidence:'synthetic-coffer-15',capturedOn:'2026-01-01'})
  await command('interaction.record',{donorId:main.id,kind:'meeting',occurredOn:'2025-01-01',notes:'synthetic-coffer-16, a quoted "meeting"\nand a second line',openQuestion:'synthetic-coffer-17'})
  await command('interaction.record',{donorId:main.id,kind:'note',occurredOn:'2025-01-01',notes:'synthetic-coffer-18 ordinary note'})
  for(const [d,note] of [[main,'synthetic-coffer-19 confidential'],[merged,'synthetic-coffer-20 confidential']])await command('interaction.record',{donorId:d.id,kind:'note',occurredOn:'2025-01-01',notes:note,confidential:true})
  await command('task.repeatCreate',{donorId:main.id,title:'synthetic-coffer-21',ownerId:owner.id,dueOn:'2026-11-01',intervalMonths:1})
  const opportunity=await command('prospect.save',{donorId:main.id,label:'synthetic-coffer-22',ownerId:owner.id,stage:'cultivate',askAmount:'500.03',expectedAmount:'400.03',probability:50,expectedCloseOn:'2026-12-01',nextStep:'synthetic-coffer-23'})
  const template=await command('cultivation.template',{name:'synthetic-coffer-24',steps:[{offsetDays:1,title:'synthetic-coffer-25'}]})
  await command('cultivation.apply',{prospectId:opportunity.id,templateId:template.id,templateVersion:template.version,startOn:'2026-10-18',ownerId:owner.id})
  const campaign=await h.api('/api/coffer/giving/campaigns',{name:'synthetic-coffer-26',slug:'synthetic-coffer-26',description:'synthetic-coffer-26',fund:'Unrestricted',goal:'1000'})
  const checkout=await h.request('/give/synthetic-coffer-26/checkout',{method:'POST',headers:{...headers,'x-test-now':'2026-08-01T12:00:00Z','content-type':'application/x-www-form-urlencoded'},raw:new URLSearchParams({name:'synthetic-coffer-1 target',email:'synthetic-coffer-1'+String.fromCharCode(64)+'example.test',amount:'25.01',frequency:'monthly','cf-turnstile-response':'synthetic-coffer-security-token',requestId:randomUUID()}).toString()})
  assert.equal(checkout.status,303,await checkout.text());assert.ok(intent)
  await provider('synthetic-coffer-27','customer.subscription.created','synthetic-coffer-97','2026-08-01T12:00:00Z')
  // Saved Stripe history uses the provider's required source-ID grammar.
  const input={customers:[{object:'list',data:[{id:'cus_syntheticcoffer101',name:'synthetic-coffer-101 target',email:'synthetic-coffer-101@example.test',created:1735732800}]}],charges:[{object:'list',data:[{id:'ch_syntheticcoffer101',customer:'cus_syntheticcoffer101',paid:true,status:'succeeded',amount:10003,amount_refunded:2345,currency:'usd',created:1735732800}]}],noGoodsOrServices:true}
  const preview=await h.api('/api/coffer/imports/preview',input,{headers})
  let job=await h.api('/api/coffer/imports/apply',{...input,fingerprint:preview.fingerprint},{headers})
  while(job.state!=='completed')job=await h.api('/api/coffer/imports/resume',{id:job.id},{headers})
  await command('research.connect',{provider:'wealthengine',apiKey:researchKey});await command('research.screen',{donorIds:[main.id]})
  const comparison=await get(`/api/coffer/duplicates/compare?source=${merged.id}&target=${main.id}`)
  await command('donor.merge',{sourceDonorId:merged.id,donorId:main.id,sourceVersion:comparison.source.version,version:comparison.target.version,reason:'duplicate_record'})
  await command('donor.erase',{donorId:erased.id,confirm:'ERASE'})
  const annualSource=(await get('/api/coffer/reports/annual-lapses?year=2026')).groups.find(g=>g.kind==='lybunt').rows.find(r=>r.donorId===main.id)
  await command('task.generate',{sourceKey:annualSource.sourceKey,ownerId:owner.id,dueOn:'2026-10-19'})
  await command('fund.define',{name:'synthetic-coffer-30',restriction:'purpose',detail:'synthetic-coffer-31'})
  let grant=await command('grant.save',{donorId:main.id,program:'synthetic-coffer-32',requestedAmount:'50.02',loiDueOn:'2026-09-01',proposalDueOn:'2026-10-01',reportDueOn:'2026-11-01'})
  for(const [status,recordedOn]of [['loi_submitted','2026-09-01'],['proposal_submitted','2026-10-01']])grant=await command('grant.status',{grantId:grant.id,version:grant.version,status,recordedOn,evidence:'synthetic-coffer-33'})
  await command('grant.award',{grantId:grant.id,version:grant.version,awardedOn:'2026-10-02',fund:'synthetic-coffer-30',awardAmount:'50.02',evidence:'synthetic-coffer-34',ownerId:owner.id,installments:[{dueOn:'2026-11-01',amount:'50.02'}]})
  await reviewed(h)
  const batch=await command('ack.prepare');await command('ack.approve',{batchId:batch.id,version:1});await command('ack.send',{batchId:batch.id,version:2})
  const letter=(await get(`/api/coffer/letters/${batch.id}`)).letters.find(l=>l.donor_id===main.id)
  assert.equal(letter.delivery_status,'submitted')
  const replied=await h.request('/test-email',{method:'POST',headers,body:{from:'synthetic-coffer-1@example.test',to:'synthetic-coffer-36@example.test',headers:{subject:`Re: ${letter.subject}`,'message-id':'<synthetic-coffer-37@example.test>'},raw:'Content-Type: text/plain; charset=utf-8\r\n\r\nsynthetic-coffer-38 thanks'}})
  assert.equal(replied.status,200,await replied.text());assert.equal((await get('/api/coffer/replies')).length,1)
  const stamp=String(Math.floor(Date.parse(headers['x-test-now'])/1000)),bounce=JSON.stringify([{event:'bounce',sg_event_id:'synthetic-coffer-35',timestamp:Number(stamp),coffer_letter_id:letter.id,coffer_attempt_id:letter.attempt_id}])
  const bounced=await h.request('/api/coffer/mail/events',{method:'POST',as:'',raw:bounce,headers:{...headers,'x-twilio-email-event-webhook-timestamp':stamp,'x-twilio-email-event-webhook-signature':sign('sha256',Buffer.from(stamp+bounce),keys.privateKey).toString('base64')}})
  assert.equal(bounced.status,200,await bounced.text())
  const initial=await download(h,'constituents',query)
  assert.ok(!initial.rows.some(r=>r.id===outside.id))
  const updated=await get('/api/coffer/donors/'+outside.id)
  await command('donor.update',{donorId:outside.id,version:updated.donor.version,name:'synthetic-coffer-2 target',email:'synthetic-coffer-2@example.test'})
  assert.equal((await download(h,'constituents',query)).rows.length,initial.rows.length+1,'Saved membership grows without editing its filter')
  const result={};const agentHash=createHash('sha256').update(agent.token).digest('hex')
  for(const type of types){
   const file=await download(h,type,query,{as:admin.cookie});result[type]=file.rows
   assert.equal(file.response.headers.get('x-coffer-withheld'),'2 confidential staff notes withheld')
   for(const excluded of [key,secret,researchKey,agent.token,agentHash,'token_hash','customer_id','payment_method','synthetic-coffer-private-research','synthetic-coffer-private-capacity','synthetic-coffer-19 confidential','synthetic-coffer-20 confidential',merged.id,erased.id])assert.ok(!file.body.includes(excluded),`${type} excludes ${excluded.startsWith('synthetic')?excluded:'private material'}`)
   await get(`/api/coffer/exports/${type}.csv?${query}`,{as:member.cookie,status:403})
   await get(`/api/coffer/exports/${type}.csv?${query}`,{...asAgent,status:403})
   await get(`/api/coffer/exports/${type}.csv?${query}`,{as:'',status:401})
  }
  const memberIds=result.constituents.map(r=>r.id),histories=await Promise.all(memberIds.map(id=>get('/api/coffer/donors/'+id)))
  assert.equal(result.gifts.reduce((sum,r)=>sum+Number(r.amount_cents),0),histories.reduce((sum,h)=>sum+h.totals.lifetimeCents,0))
  assert.equal(result.gifts.filter(r=>r.id===split.id).length,1)
  assert.deepEqual(JSON.parse(result.gifts.find(r=>r.id===split.id).allocations).map(a=>a.amount_cents),[10001,2344])
  assert.equal(result.gifts.find(r=>r.id===reversed.id).amount_cents,'0')
  assert.deepEqual(['amount_cents','stated_value_cents'].map(k=>result.gifts.find(r=>r.id===property.id)[k]),['0','90009'])
  assert.ok(result.gifts.some(r=>r.gross_cents==='10003'&&r.amount_cents==='7658'&&r.refunded_cents==='2345'))
  assert.equal(result.pledges.length,histories.reduce((n,h)=>n+h.pledges.length,0));assert.equal(result.pledges.find(r=>r.id===pledge.id).remaining_cents,'10003')
  assert.equal(result.plans.length,histories.reduce((n,h)=>n+h.subscriptions.length,0));assert.equal(result.plans[0].amount_cents,'2501')
  assert.equal(result.consent.length,histories.reduce((n,h)=>n+['email','mail'].filter(k=>h.current[k]).length,0));assert.equal(result.consent[0].status,'withdrawn')
  assert.equal(result.interactions.length,histories.reduce((n,h)=>n+h.depth.interactions.length+h.notes.filter(r=>!r.confidential).length,0))
  assert.ok(result.interactions.some(r=>r.notes==='synthetic-coffer-18 ordinary note'));assert.ok(result.interactions.some(r=>r.notes.includes('\nand a second line')))
  assert.equal(result.tasks.length,6);assert.deepEqual(result.tasks.map(r=>r.task_kind).sort(),['call','cultivation','grant','receipt_address','recurring','reply'])
  const taskIds=[...(await get('/api/coffer/tasks')).tasks,...await get('/api/coffer/recurring-tasks'),...(await get('/api/coffer/opportunities/'+opportunity.id)).tasks,...(await get('/api/coffer/grants')).grants.flatMap(g=>g.tasks),...(await get('/api/coffer/donors/'+main.id)).receiptTasks,...await get('/api/coffer/replies')].filter(t=>!t.donor_id||memberIds.includes(t.donor_id)).map(t=>t.id)
  assert.deepEqual(result.tasks.map(t=>t.id).sort(),taskIds.sort())
  assert.equal(result.opportunities.length,1);assert.equal(result.opportunities[0].weighted_cents,'20002')
  assert.equal(result.opportunities.length,(await get('/api/coffer/prospects')).filter(p=>memberIds.includes(p.donor_id)).length)
  const audits=await get('/api/coffer/audit?action=export.csv'),entries=audits.rows.filter(r=>r.subject_id===list.id)
  for(const type of types){const event=entries.find(r=>r.actor_role==='admin'&&JSON.parse(r.detail).recordType===type);assert.ok(event);const detail=JSON.parse(event.detail);assert.equal(detail.rowCount,result[type].length);assert.equal(detail.selection.version,revised.version);assert.equal(detail.statement,'2 confidential staff notes withheld');assert.ok(Date.parse(detail.asOf));assert.ok(!event.detail.includes('target'))}
  assert.equal((await get('/api/coffer/audit?action=donor.dataRequest')).total,0)
  for(const [i,prefix]of ['=','+','-','@'].entries())await donor(h,`${prefix}synthetic-coffer-${200+i}`,{email:`synthetic-coffer-${200+i}@example.test`})
  for(const n of [204,205])await provider(`synthetic-coffer-${n+2}`,'charge.succeeded',`synthetic-coffer-${n}`)
  const escaped=await download(h,'constituents','list=search&q=synthetic-coffer-20')
  for(const [i,prefix]of ['=','+','-','@'].entries())assert.equal(escaped.rows.find(r=>r.email===`synthetic-coffer-${200+i}@example.test`).name,`'${prefix}synthetic-coffer-${200+i}`)
  for(const [n,prefix]of [[204,'\t'],[205,'\r']])assert.equal(escaped.rows.find(r=>r.email===`synthetic-coffer-${n}@example.test`).name,`'${prefix}synthetic-coffer-${n}`)
  for(let i=300;i<355;i++)await donor(h,`synthetic-coffer-${i}`,{email:`synthetic-coffer-${i}@example.test`})
  const unpaged=await download(h,'constituents','list=search&q=synthetic-coffer-3'),pages=[]
  for(let page=0;;page++){const value=await get(`/api/coffer/donors?q=synthetic-coffer-3&page=${page}`);pages.push(...value.donors.filter(d=>!d.erased_at));if(!value.more)break}
  assert.ok(unpaged.rows.length>50);assert.deepEqual(unpaged.rows.map(r=>r.id).sort(),pages.map(r=>r.id).sort())
  for(const kind of ['lybunt','sybunt']){const annual=await get('/api/coffer/reports/annual-lapses?year=2026'),file=await download(h,'constituents',`list=${kind}&year=2026`);assert.deepEqual(file.rows.map(r=>r.id).sort(),annual.groups.find(g=>g.kind===kind).rows.map(r=>r.donorId).sort())}
  await get('/api/coffer/exports/gifts.csv?list=saved:missing',{status:404});await get('/api/coffer/exports/unknown.csv',{status:400})
  await get('/api/coffer/exports/gifts.csv?list=unknown',{status:400})
  const advancePlans=async()=>{
   plan.latest_invoice=invoice.id;plan.status='past_due'
   await provider('synthetic-coffer-1102','invoice.payment_failed',invoice.id,'2026-08-15T12:00:00Z')
   invoice.attempt_count=2
   await provider('synthetic-coffer-1103','invoice.payment_failed',invoice.id,'2026-08-16T12:00:00Z')
   plan.status='active';plan.items.data[0].price.unit_amount=3501
   invoice.status='paid';invoice.amount_paid=2501;invoice.status_transitions.paid_at=Date.parse('2026-09-15T12:00:00Z')/1000
   await provider('synthetic-coffer-1104','invoice.paid',invoice.id,'2026-09-15T12:00:00Z')
   invoice.id='synthetic-coffer-1106';invoice.status='open';invoice.amount_paid=0;invoice.attempt_count=1;invoice.status_transitions.paid_at=null;plan.latest_invoice=invoice.id;plan.status='past_due'
   await provider('synthetic-coffer-1107','invoice.payment_failed',invoice.id,'2026-09-16T12:00:00Z')
   invoice.status='paid';invoice.amount_paid=3501;invoice.status_transitions.paid_at=Date.parse('2026-09-17T12:00:00Z')/1000;plan.status='active'
   await provider('synthetic-coffer-1108','invoice.paid',invoice.id,'2026-09-17T12:00:00Z')
   plan.status='canceled'
   await provider('synthetic-coffer-1105','customer.subscription.deleted',plan.id,'2026-10-01T12:00:00Z')
  }
  await reportExports(h,{main,split,reversed,property,result,member,admin,asAgent,headers,advancePlans,privateValues:[key,secret,researchKey,agent.token,agentHash,'token_hash','customer_id','payment_method','synthetic-coffer-private-research','synthetic-coffer-private-capacity','synthetic-coffer-19 confidential','synthetic-coffer-20 confidential',merged.id,erased.id]})
  const beforeBackup=await download(h,'gifts',query)
  const backup=await archive(h),fresh=await installation({entry:'tests/advancing-clock-worker.ts'})
  try{await restore(fresh,backup);assert.ok((await fresh.get('/api/coffer/lists')).lists.some(l=>l.id===list.id));const restored=await download(fresh,'gifts',query);assert.deepEqual(restored.rows,beforeBackup.rows)}finally{await fresh.close()}
  if(process.env.COFFER_EXPORTS_BROWSER)await exportsBrowser(h,{listId:list.id,headers},process.env.COFFER_EXPORTS_BROWSER)
  const longNote='synthetic-coffer-400 '+'.'.repeat(7970)
  for(let i=0;i<520;i++)await command('interaction.record',{donorId:main.id,kind:'note',occurredOn:'2026-10-18',notes:longNote})
  const tooLarge=await get(`/api/coffer/exports/interactions.csv?${query}`,{status:413})
  assert.equal(tooLarge.error,'EXPORT_TOO_LARGE');assert.equal(tooLarge.details.rowCount,result.interactions.length+520)
  assert.equal((await get('/api/coffer/audit?action=export.csv')).rows.filter(r=>JSON.parse(r.detail).rowCount===tooLarge.details.rowCount).length,0,'A refused file is never logged as a successful CSV')
 },{entry:'tests/engagement-worker.ts',bindings:{STRIPE_SECRET_KEY:key,STRIPE_WEBHOOK_SECRET:secret,MAIL_PROVIDER:'sendgrid',MAIL_API_KEY:'synthetic-coffer-39',MAIL_EVENT_PUBLIC_KEY:publicKey,COFFER_REPLY_ADDRESS:'synthetic-coffer-36@example.test'},outbound})
}

// Exercise report selection through the same HTTP doors as private list exports.
async function reportExports(h,{main,split,reversed,property,result,member,admin,asAgent,headers,advancePlans,privateValues}){
 const get=(path,options={})=>h.get(path,{...options,headers:{...headers,...options.headers}})
 const query=new URLSearchParams({report:'funds',from:'2024-01-01',through:'2025-12-31',donorId:main.id})
 const report=await get('/api/coffer/reports/funds?'+query)
 const total=report.funds.reduce((n,r)=>n+r.amount_cents,0),files={}
 for(const type of types){
  const file=await download(h,type,query);files[type]=file.rows
  const meta=await get('/api/coffer/exports/preview?type='+type+'&'+query)
  assert.equal(meta.reportCents,total)
  assert.equal(meta.rowCount,file.rows.length)
  assert.equal(meta.selection.scope,type==='gifts'?'report-records':type==='constituents'?'report-constituents':'donor-lifetime')
  assert.match(file.response.headers.get('content-disposition'),/report-funds.*from.*2024-01-01.*through.*2025-12-31/)
  assert.equal(file.response.headers.get('content-disposition').includes('lifetime'),!['gifts','constituents'].includes(type))
  assert.equal(file.response.headers.get('x-coffer-withheld'),'2 confidential staff notes withheld')
  await get('/api/coffer/exports/'+type+'.csv?'+query,{as:member.cookie,status:403})
  await get('/api/coffer/exports/'+type+'.csv?'+query,{...asAgent,status:403})
  await get('/api/coffer/exports/'+type+'.csv?'+query,{as:'',status:401})
 }
 assert.deepEqual(files.constituents.map(r=>r.id),[main.id])
 assert.equal(files.gifts.reduce((n,r)=>n+Number(r.amount_cents),0),total)
 assert.equal(files.gifts.find(r=>r.id===reversed.id).amount_cents,'0')
 assert.equal(files.gifts.filter(r=>r.id===split.id).length,1)
 assert.ok(!files.gifts.some(r=>r.id===property.id),'Property is outside the monetary fund report')
 for(const type of types.filter(t=>!['gifts','constituents'].includes(t)))assert.deepEqual(files[type],result[type].filter(r=>r.donor_id===main.id))
 for(const fund of ['synthetic-coffer-10','synthetic-coffer-11']){
  const scoped=new URLSearchParams(query);scoped.set('fund',fund)
  const file=await download(h,'gifts',scoped),view=await get('/api/coffer/reports/funds?'+scoped)
  assert.equal(file.rows.length,1)
  assert.equal(Number(file.rows[0].amount_cents),view.funds[0].amount_cents)
  assert.equal(JSON.parse(file.rows[0].allocations).length,1)
  assert.equal(JSON.parse(file.rows[0].allocations)[0].net_cents,Number(file.rows[0].amount_cents))
 }
 const adjustments=new URLSearchParams(query);adjustments.set('from','2025-03-02');adjustments.set('through','2025-03-02')
 assert.equal((await download(h,'gifts',adjustments)).rows.find(r=>r.id===reversed.id).amount_cents,'-1001','An adjustment-only period exports its negative movement, not the lifetime zero')
 const refundQuery='report=funds&from=2025-01-01&through=2025-12-31'
 const refunds=await download(h,'gifts',refundQuery)
 assert.ok(refunds.rows.some(r=>r.gross_cents==='10003'&&r.amount_cents==='7658'&&r.refunded_cents==='2345'))
 for(const basis of ['calendar','fiscal']){
  const stateQuery='report=states&year=2024&basis='+basis+'&fund=synthetic-coffer-10'
  const state=await get('/api/coffer/reports/states?'+stateQuery)
  for(const type of types){
   const file=await download(h,type,stateQuery),meta=await get('/api/coffer/exports/preview?type='+type+'&'+stateQuery)
   assert.equal(meta.reportCents,state.totalCents)
   if(type==='gifts')assert.equal(file.rows.reduce((n,r)=>n+Number(r.amount_cents),0),state.totalCents)
   assert.equal(file.rows.length,type==='gifts'||type==='constituents'?1:result[type].filter(r=>r.donor_id===main.id).length)
  }
 }
 await h.command('custom.define',{key:'synthetic_coffer_1001',label:'Synthetic coffer grouping',kind:'gift',type:'text',entry:'free-form'},{headers})
 for(const [name,parameters,totalKey] of [['attribution','from=2023-01-01&to=2025-12-31','ledgerCents'],['custom-fields','from=2023-01-01&through=2025-12-31&field=synthetic_coffer_1001','totalCents']]){
  const query='report='+name+'&'+parameters,report=await get('/api/coffer/reports/'+name+'?'+parameters)
  let members=[]
  for(const type of types){
   const file=await download(h,type,query),meta=await get('/api/coffer/exports/preview?type='+type+'&'+query)
   assert.equal(meta.reportCents,report[totalKey])
   assert.equal(meta.rowCount,file.rows.length)
   if(type==='constituents')members=file.rows.map(r=>r.id)
   else assert.ok(file.rows.every(r=>members.includes(r.donor_id)))
   if(type==='gifts'){
    assert.equal(file.rows.reduce((n,r)=>n+Number(r.amount_cents),0)+meta.reportExcludedCents,report[totalKey])
    assert.equal(meta.reportExcludedCents,888,'Anonymous retained money is reported without exporting the erased identity')
    assert.equal(file.rows.filter(r=>r.id===split.id).length,1)
    assert.equal(file.rows.find(r=>r.id===reversed.id).amount_cents,'0')
    assert.equal(file.rows.some(r=>r.id===property.id),name==='custom-fields')
   }
  }
 }
 const recognition=await get('/api/coffer/reports/honor-roll?from=2023-01-01&through=2025-12-31')
 for(const type of types){
  const query='report=honor-roll&from=2023-01-01&through=2025-12-31',file=await download(h,type,query),meta=await get('/api/coffer/exports/preview?type='+type+'&'+query)
  assert.equal(meta.reportCents,recognition.totalCents)
  if(type==='gifts'){
   assert.equal(file.rows.reduce((n,r)=>n+Number(r.amount_cents),0)+meta.reportExcludedCents,recognition.totalCents)
   assert.equal(file.rows.length,recognition.rows.reduce((n,r)=>n+r.giftCount,0)-1,'The erased gift keeps its anonymous financial fact only')
   assert.ok(!file.rows.some(r=>r.id===reversed.id||r.id===property.id))
  }
 }
 const dashboard=await get('/api/coffer/reports/dashboard?year=2025')
 for(const period of ['current','prior'])for(const type of types){
  const query='report=dashboard-money&year=2025&period='+period,file=await download(h,type,query),meta=await get('/api/coffer/exports/preview?type='+type+'&'+query)
  assert.equal(meta.reportCents,dashboard.summary[period+'Cents'])
  if(type==='gifts')assert.equal(file.rows.reduce((n,r)=>n+Number(r.amount_cents),0)+meta.reportExcludedCents,meta.reportCents)
 }
 const dashboardFund='report=dashboard-money&year=2024&dimension=fund&key=synthetic-coffer-10'
 const fundFile=await download(h,'gifts',dashboardFund)
 assert.equal(Number(fundFile.rows[0].amount_cents),10001)
 await get('/api/coffer/exports/gifts.csv?report=dashboard-money&cohort=missing',{status:400})
 const retained=await get('/api/coffer/retention?year=2025')
 for(const cohort of ['all','retained','new','lapsed','recaptured','adjustments','upgraded','downgraded','unchanged']){
  const group=cohort==='all'?retained.totals:cohort==='adjustments'?retained.adjustments:retained.groups[cohort]??retained.movements[cohort]
  const ids=cohort==='all'?[...Object.values(retained.groups).flatMap(g=>g.rows),...retained.adjustments.rows].map(r=>r.donorId):group.rows.map(r=>r.donorId)
  for(const type of types){
   const query='report=retention&year=2025&cohort='+cohort,file=await download(h,type,query),meta=await get('/api/coffer/exports/preview?type='+type+'&'+query)
   assert.deepEqual(meta.reportTotals,{count:group.count,priorCents:group.priorCents,currentCents:group.currentCents})
   if(type==='constituents')assert.deepEqual(file.rows.map(r=>r.id).sort(),ids.sort())
   else {assert.match(file.response.headers.get('content-disposition'),/lifetime/);assert.ok(file.rows.every(r=>ids.includes(r.donor_id)))}
  }
 }
 const all=await download(h,'gifts','list=search&q=target')
 assert.ok(all.rows.some(r=>r.id===property.id&&r.amount_cents==='0'&&r.stated_value_cents==='90009'))
 for(const kind of ['lybunt','sybunt']){
  const annualQuery='report=annual-lapses&list='+kind+'&year=2026'
  const report=(await get('/api/coffer/reports/annual-lapses?year=2026')).groups.find(g=>g.kind===kind)
  const members=await download(h,'constituents',annualQuery)
  assert.deepEqual(members.rows.map(r=>r.id).sort(),report.rows.map(r=>r.donorId).sort())
  for(const type of types){
   const file=await download(h,type,annualQuery)
   if(type!=='constituents')assert.match(file.response.headers.get('content-disposition'),/lifetime/)
   if(type==='gifts'){
    const lifetime=await Promise.all(report.rows.map(r=>get('/api/coffer/donors/'+r.donorId)))
    assert.equal(file.rows.reduce((n,r)=>n+Number(r.amount_cents),0),lifetime.reduce((n,r)=>n+r.totals.lifetimeCents,0))
   }
  }
 }
 const verify=async(query,{own,totals,cents,ids,check}={})=>{
  const members=await download(h,'constituents',query),memberIds=members.rows.map(r=>r.id)
  if(ids)assert.deepEqual(memberIds.sort(),[...new Set(ids)].sort())
  for(const type of types){
   const file=await download(h,type,query,{as:admin.cookie}),meta=await get('/api/coffer/exports/preview?type='+type+'&'+query)
   assert.equal(meta.rowCount,file.rows.length);assert.equal(meta.memberCount,memberIds.length)
   assert.equal(meta.selection.scope,type===own?'report-records':type==='constituents'?'report-constituents':'donor-lifetime')
   assert.equal(file.response.headers.get('content-disposition').includes('lifetime'),type!==own&&type!=='constituents')
   if(type!=='constituents')assert.ok(file.rows.every(r=>memberIds.includes(r.donor_id)))
   for(const value of privateValues)assert.ok(!file.body.includes(value),'Report export withholds private material')
   if(totals)for(const [key,value]of Object.entries(totals))assert.deepEqual(meta.reportTotals[key],value,`${query}: ${key}`)
   if(cents!==undefined){assert.equal(meta.reportCents,cents);if(type==='gifts')assert.equal(file.rows.reduce((n,r)=>n+Number(r.amount_cents),0)+meta.reportExcludedCents,cents)}
   if(check)await check(type,file,meta)
   for(const options of [{as:member.cookie,status:403},{...asAgent,status:403},{as:'',status:401}])await get('/api/coffer/exports/'+type+'.csv?'+query,options)
  }
 }
 for(const basis of ['calendar','fiscal']){
  const report=await get('/api/coffer/retention?year=2025&basis='+basis)
  await verify('report=retention&year=2025&basis='+basis+'&metric=recognition',{own:'constituents',ids:report.softCredits.rows.map(r=>r.donorId),totals:{count:report.softCredits.count,priorCents:report.softCredits.priorCents,currentCents:report.softCredits.currentCents,creditCount:report.softCredits.rows.reduce((n,r)=>n+r.creditCount,0)}})
  for(const metric of ['excluded','ledger']){
   const totals=metric==='excluded'?report.excluded:report.ledgerTotals
   await verify('report=retention&year=2025&basis='+basis+'&metric='+metric,{own:'gifts',totals,cents:totals.priorCents+totals.currentCents})
  }
 }
 for(const cohort of ['all','retained','new','lapsed','recaptured','adjustments','upgraded','downgraded','unchanged']){
  const g=cohort==='all'?dashboard.cohorts.totals:cohort==='adjustments'?dashboard.cohorts.adjustments:dashboard.cohorts.groups[cohort]??dashboard.cohorts.movements[cohort]
  await verify('report=dashboard&year=2025&metric=cohorts&cohort='+cohort,{own:'constituents',totals:{count:g.count,priorCents:g.priorCents,currentCents:g.currentCents}})
 }
 await verify('report=dashboard&year=2025&metric=new-donor-money',{own:'gifts',cents:dashboard.newDonorCents})
 await verify('report=dashboard&year=2025&metric=pipeline',{own:'opportunities',totals:dashboard.pipeline.totals,ids:dashboard.pipeline.opportunities.map(r=>r.donor_id),check(type,file){if(type==='opportunities'){assert.deepEqual(file.rows.map(r=>r.id).sort(),dashboard.pipeline.opportunities.map(r=>r.id).sort());assert.equal(file.rows.filter(r=>!r.closed_on).reduce((n,r)=>n+Number(r.weighted_cents),0),dashboard.pipeline.totals.forecastCents)}}})
 for(const [dimension,rows]of Object.entries(dashboard.dimensions))for(const row of rows.filter(r=>r.currentCents||r.priorCents))for(const period of ['current','prior']){
  await verify('report=dashboard&year=2025&metric=money&dimension='+dimension+'&key='+encodeURIComponent(row.key)+'&period='+period,{own:'gifts',cents:row[period+'Cents']})
 }
 await h.command('gift.record',{donorId:main.id,amount:'5000.01',receivedOn:'2025-06-01',method:'check',goods:'none',fund:'synthetic-coffer-30'},{headers})
 await h.command('fund.spend',{fund:'synthetic-coffer-30',amount:'100.01',spentOn:'2025-06-02',reference:'synthetic-coffer-1110',note:'synthetic-coffer-1111'},{headers})
 await h.command('fund.define',{name:'synthetic-coffer-1112',restriction:'time',detail:'synthetic-coffer-1113',releaseOn:'2025-07-01'},{headers})
 await h.command('gift.record',{donorId:main.id,amount:'5.01',receivedOn:'2025-06-01',method:'check',goods:'none',fund:'synthetic-coffer-1112'},{headers})
 for(const through of ['2025-06-30','2025-07-01'])for(const fund of ['','synthetic-coffer-30','synthetic-coffer-1112']){
  const filters='through='+through+'&fund='+fund,report=await get('/api/coffer/reports/restrictions?'+filters)
  const sum=key=>report.funds.reduce((n,r)=>n+r[key],0)
  await verify('report=restrictions&'+filters,{own:'gifts',cents:sum('given_cents'),totals:{givenCents:sum('given_cents'),spentCents:sum('spent_cents'),heldCents:sum('held_cents'),releasedCents:sum('released_cents')}})
 }
 const qcd=await h.command('contribution.record',{donorId:main.id,kind:'qcd',custodian:'synthetic-coffer-1120',amount:'11.11',receivedOn:'2025-06-03',method:'check',goods:'none'},{headers})
 await h.command('gift.reverse',{giftId:qcd.id,reversedOn:'2025-06-04',reason:'synthetic-coffer-1121'},{headers})
 const sponsor=await donor(h,'synthetic-coffer-1122',{email:'synthetic-coffer-1122'+String.fromCharCode(64)+'example.test',constituentKind:'organization',organizationType:'donor-advised fund sponsor'})
 await h.command('contribution.record',{donorId:sponsor.id,kind:'daf',advisorDonorId:main.id,amount:'22.22',receivedOn:'2025-06-03',method:'check',goods:'none'},{headers})
 for(const basis of ['calendar','fiscal'])for(const year of [2023,2025]){
  const report=await get('/api/coffer/reports/tax?year='+year+'&basis='+basis)
  for(const contributionType of ['all','daf','qcd']){
   const rows=report.classifications.filter(r=>contributionType==='all'||r.kind===contributionType),monetaryCents=rows.reduce((n,r)=>n+r.monetaryCents,0)
   await verify('report=tax&year='+year+'&basis='+basis+'&paper=classifications&contributionType='+contributionType,{own:'gifts',cents:monetaryCents,totals:{ledgerEntries:rows.reduce((n,r)=>n+r.giftCount,0)}})
  }
  for(const paper of ['schedule-a','schedule-b','schedule-m']){
   const r=paper==='schedule-a'?report.scheduleA:paper==='schedule-b'?report.scheduleB:report.scheduleM
   const monetaryCents=paper==='schedule-a'?r.monetaryCents:paper==='schedule-b'?r.rows.reduce((n,r)=>n+r.monetaryCents,0):0
   const noncashStatedCents=paper==='schedule-m'?r.statedValueCents:paper==='schedule-b'?r.rows.reduce((n,r)=>n+r.noncashStatedCents,0):r.noncashStatedCents
   await verify('report=tax&year='+year+'&basis='+basis+'&paper='+paper,{own:'gifts',cents:monetaryCents,totals:{monetaryCents,noncashStatedCents},check(type,file,meta){if(type==='gifts'){assert.equal(file.rows.reduce((n,r)=>n+Number(r.stated_value_cents),0)+meta.reportTotals.excludedNoncashStatedCents,noncashStatedCents);if(paper==='schedule-m')assert.ok(file.rows.every(r=>r.kind==='in_kind'));if(paper==='schedule-a'&&year===2025){assert.equal(file.rows.filter(r=>r.id===split.id).length,1);assert.equal(file.rows.find(r=>r.id===reversed.id).amount_cents,'0');assert.ok(file.rows.some(r=>r.refunded_cents==='2345'));assert.ok(file.rows.some(r=>r.id===property.id))}}}})
  }
  for(const cohort of ['all','below','unidentified']){
   const r=report.scheduleB,monetaryCents=cohort==='all'?r.contributionTotalCents:cohort==='below'?r.belowThresholdMonetaryCents:r.unidentified?.monetaryCents??0
   await verify('report=tax&year='+year+'&basis='+basis+'&paper=schedule-b&cohort='+cohort,{own:'gifts',cents:monetaryCents})
  }
  await verify('report=tax&year='+year+'&basis='+basis+'&paper=schedule-a',{own:'gifts',check(type,file,meta){if(type==='gifts')for(const period of report.scheduleA.totals){
   const rows=file.rows.filter(r=>r.received_on>=period.start&&r.received_on<=period.through),totals=meta.reportTotals.periods.find(r=>r.year===period.year)
   assert.equal(rows.reduce((n,r)=>n+Number(r.amount_cents),0)+totals.excludedMonetaryCents,period.monetaryCents)
   assert.equal(rows.reduce((n,r)=>n+Number(r.stated_value_cents),0)+totals.excludedNoncashStatedCents,period.noncashStatedCents)
  }}})
 }
 const before=(await get('/api/coffer/reports/recurring?from=2026-08&through=2026-08')).rows[0]
 await advancePlans()
 const health=await get('/api/coffer/reports/recurring?from=2026-08&through=2026-10')
 assert.deepEqual(health.rows[0],{...before,failedPayments:1},'Later recovery and cancellation preserve earlier state and invoice deduplication')
 assert.deepEqual(health.rows.map(r=>r.mrrCents),[2501,3501,0])
 for(const row of health.rows)for(const metric of ['all','active','new','canceled','length','unknown-start','unknown-state','failed','recovered']){
  await verify('report=recurring&from=2026-08&through=2026-10&month='+row.month+'&metric='+metric,{own:'plans',totals:row,check(type,file){if(type==='plans'){
   if(metric==='active')assert.equal(file.rows.reduce((n,r)=>n+Math.round(Number(r.amount_cents)*(r.billing_interval==='week'?52/12:r.billing_interval==='day'?365/12:1)/(r.billing_interval==='year'?12*Number(r.interval_count):Number(r.interval_count))),0),row.mrrCents)
   const count={new:'newPlans',canceled:'canceledPlans',length:'lengthPlans','unknown-start':'unknownStartPlans','unknown-state':'unknownStatePlans'}[metric]
   if(count)assert.equal(file.rows.length,row[count])
   if(metric==='failed')assert.equal(file.rows.reduce((n,r)=>n+Number(r.failed_invoice_count),0),row.failedPayments)
   if(metric==='recovered')assert.equal(file.rows.reduce((n,r)=>n+Number(r.recovered_invoice_count),0),row.recoveredPayments)
   if(file.rows.length&&row.month==='2026-08')assert.equal(file.rows[0].amount_cents,'2501')
   if(metric==='length'){
    const local=at=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:health.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(at)).map(p=>[p.type,p.value]));return `${p.year}-${p.month}-${p.day}`}
    const days=file.rows.reduce((n,r)=>n+Math.max(0,(Date.parse(r.ended_at?local(r.ended_at):row.through)-Date.parse(local(r.started_at)))/86400000),0)
    assert.equal(file.rows.length?Math.round(days/file.rows.length*100)/100:null,row.averagePlanDays)
   }
  }}})
 }
 const recurringDashboard=await get('/api/coffer/reports/dashboard?year=2026')
 for(const month of ['2026-08','2026-09','2026-10'])await verify('report=dashboard&year=2026&metric=recurring&month='+month,{own:'plans',totals:recurringDashboard.recurring.rows.find(r=>r.month===month)})
 for(const query of ['report=tax&paper=missing','report=tax&paper=schedule-b&cohort=missing','report=recurring&month=1900-01','report=recurring&metric=missing','report=dashboard&metric=missing','report=retention&metric=missing'])await get('/api/coffer/exports/gifts.csv?'+query,{status:400})
 await get('/api/coffer/exports/gifts.csv?report=unknown',{status:400})
 await get('/api/coffer/exports/gifts.csv?report=annual-lapses',{status:400})
 const missing=await download(h,'gifts','report=funds&fund=synthetic-coffer-no-such-fund')
 assert.equal(missing.rows.length,0)
 for(let i=0;i<55;i++)await h.command('gift.record',{donorId:main.id,amount:'1.01',receivedOn:'2025-06-01',method:'check',goods:'none',fund:'synthetic-coffer-1000'},{headers})
 const large='report=funds&fund=synthetic-coffer-1000&from=2025-01-01&through=2025-12-31'
 const unpaged=await download(h,'gifts',large)
 assert.equal(unpaged.rows.length,55)
 const paged=await get('/api/coffer/reports/funds?'+large)
 assert.equal(paged.entries.length,50);assert.equal(paged.more,true)
 assert.equal(paged.funds[0].amount_cents,55*101)
 assert.equal(unpaged.rows.reduce((n,r)=>n+Number(r.amount_cents),0),paged.funds[0].amount_cents)
 let audit
 for(let page=0;!audit;page++){
  const events=await get('/api/coffer/audit?action=export.csv&page='+page)
  audit=events.rows.find(r=>JSON.parse(r.detail).selection.parameters?.fund==='synthetic-coffer-1000')
  if(!events.more)break
 }
 assert.ok(audit);assert.equal(JSON.parse(audit.detail).rowCount,55);assert.equal(JSON.parse(audit.detail).reportCents,5555)
 const cohortCases=await dashboardCohortExports(h,{member,admin})
 if(process.env.COFFER_EXPORTS_BROWSER){
  const {reportExportsBrowser}=await import('./exports-browser.mjs')
  await reportExportsBrowser(h,{headers,query:large,cohortCases},process.env.COFFER_EXPORTS_BROWSER)
 }
}

async function dashboardCohortExports(h,{member,admin}){
 const get=(path,options={})=>h.get(path,{...options,headers})
 const command=(name,input)=>h.command(name,input,{headers})
 const current=await get('/api/coffer/settings')
 await command('settings.update',{...settings,version:current.version,fiscalYearStart:'07-01'})
 const person=await donor(h,'synthetic-coffer-dashboard-cohort')
 const fund='Community Programs & Outreach',otherFund='Youth Fund'
 const gift=(amount,receivedOn,extra={fund})=>command('gift.record',{donorId:person.id,amount,receivedOn,method:'check',goods:'none',...extra})
 const acknowledge=(giftId,method='letter',acknowledgedOn='2025-06-30')=>command('gift.acknowledge',{
  giftId,version:0,acknowledgedOn,method,notes:'Thanked the donor for their contribution.',
 })
 const reverse=(giftId,reversedOn)=>command('gift.reverse',{giftId,reversedOn,reason:'Returned contribution'})
 const split=await gift('5.55','2025-06-29',{allocations:[{fund,amountCents:251},{fund:otherFund,amountCents:304}]})
 const reversed=await gift('4.01','2024-07-01',{allocations:[{fund,amountCents:177},{fund:otherFund,amountCents:224}]})
 await acknowledge(split.id)
 await acknowledge(reversed.id)
 await reverse(reversed.id,'2025-06-30')
 const regular=[]
 for(let i=0;i<50;i++){
  const record=await gift('1.01','2025-05-01')
  regular.push(record.id)
  await acknowledge(record.id)
 }
 await gift('2.01','2025-06-30')
 await acknowledge((await gift('3.01','2025-06-30')).id,'handwritten note')
 await acknowledge((await gift('4.01','2025-06-29')).id,'letter','2025-06-29')
 await acknowledge((await gift('5.01','2025-06-30')).id,'letter','2025-07-01')
 // The donor is retained the following fiscal year through a gift outside both filters.
 await gift('9.01','2025-07-01',{fund:otherFund})
 const cases=[
  {year:'2024',cohort:'new',period:'current'},
  {year:'2025',cohort:'retained',period:'prior'},
 ]
 for(const input of cases){
  const filters={ackStatus:'acknowledged',ackMethod:'letter',ackFrom:'2025-06-30',ackThrough:'2025-06-30'}
  const query=new URLSearchParams({...input,dimension:'fund',key:fund,...filters})
  const path='/api/coffer/reports/dashboard/entries?'+query
  const first=await get(path),second=await get(path+'&page=1'),pastEnd=await get(path+'&page=2')
  assert.deepEqual([first,second,pastEnd].map(page=>[page.entries.length,page.more]),[[50,true],[3,false],[0,false]])
  const entries=[...first.entries,...second.entries]
  const total=50*101+251
  for(const page of [first,second,pastEnd])assert.deepEqual([String(page.year),page.period,page.cohort,page.key,page.filters,page.count,page.totalCents],
   [input.year,input.period,input.cohort,fund,filters,53,total])
  assert.deepEqual(entries.map(e=>[e.gift_id,e.amount_cents]).sort(),
   [[split.id,251],[reversed.id,177],[reversed.id,-177],...regular.map(id=>[id,101])].sort())
  assert.ok(entries.every(e=>e.fund===fund&&e.donor_id===person.id))
  assert.equal(new Set(entries.map(e=>e.id)).size,53)
  const exportQuery=new URLSearchParams({report:'dashboard',...Object.fromEntries(query)})
  const preview=await get('/api/coffer/exports/preview?type=gifts&'+exportQuery)
  const file=await download(h,'gifts',exportQuery,{as:admin.cookie,headers:{'x-test-now':'2026-10-18T16:00:01Z'}})
  const pagedFile=await download(h,'gifts',exportQuery+'&page=1')
  assert.deepEqual(pagedFile.rows,file.rows)
  assert.equal(file.rows.length,52,'The two signed entries for the reversed gift produce one gift record')
  for(const row of file.rows){
   const selected=entries.filter(e=>e.gift_id===row.id)
   assert.ok(selected.length)
   const cents=selected.reduce((sum,e)=>sum+e.amount_cents,0)
   assert.equal(Number(row.amount_cents),cents)
   assert.deepEqual(JSON.parse(row.allocations),[{fund,campaign_id:null,amount_cents:cents,net_cents:cents}])
  }
  assert.deepEqual(file.rows.map(r=>r.id).sort(),[...new Set(entries.map(e=>e.gift_id))].sort())
  assert.equal(file.rows.reduce((sum,row)=>sum+Number(row.amount_cents),0),total)
  assert.equal(preview.reportCents,total)
  const parameters={year:Number(input.year),period:input.period,dimension:'fund',key:fund,cohort:input.cohort,...filters,metric:'money'}
  assert.deepEqual(preview.selection.parameters,parameters)
  const filename=decodeURIComponent(file.response.headers.get('content-disposition'))
  assert.ok(filename.includes('cohort='+input.cohort)&&filename.includes('period='+input.period))
  const audit=(await get('/api/coffer/audit?action=export.csv')).rows.map(event=>JSON.parse(event.detail))
   .find(event=>event.selection.parameters?.cohort===input.cohort&&event.selection.parameters.key===fund)
  assert.ok(audit)
  assert.deepEqual([audit.rowCount,audit.reportCents,audit.selection.parameters],[52,total,parameters])
  await get('/api/coffer/exports/gifts.csv?'+exportQuery,{as:member.cookie,status:403})
  const memberPage=await h.request('/app/reports/dashboard?'+query+'&view=entries',{as:member.cookie,headers})
  assert.equal(memberPage.status,200)
  assert.doesNotMatch(await memberPage.text(),/Download gifts CSV/)
  Object.assign(input,{filters,fund,expectedCsv:file.body})
 }
 const adjustmentQuery=new URLSearchParams({report:'dashboard-money',year:'2025',cohort:'retained',fund})
 await reverse(split.id,'2025-07-01')
 const adjustment=await download(h,'gifts',adjustmentQuery)
 assert.deepEqual(adjustment.rows.map(r=>[r.id,r.amount_cents]),[[split.id,'-251']])
 await run(async other=>{
  const path='/api/coffer/exports/gifts.csv?'+adjustmentQuery
  await other.get(path,{as:h.owner,headers,status:401})
  assert.deepEqual((await download(other,'gifts',adjustmentQuery)).rows,[])

  const name='dashboard-gifts.csv',body=cases[0].expectedCsv
  const columns=Object.entries({id:'giftId',donor_id:'donorId',kind:'type',received_on:'date',method:'method'})
   .map(([column,field])=>({column,field}))
  const preview=await other.api('/api/coffer/move-in/preview',{
   source:'spreadsheet',spreadsheet:{name:'Dashboard gift review',recordType:'gift',columns},
   files:[{name,base64:Buffer.from(body).toString('base64')}],
  },{headers})
  assert.equal(preview.canApply,false)
  assert.equal(preview.needsAcceptance,true)
  assert.ok(preview.diagnostics.some(d=>d.code==='AMOUNT'))
  const rows=parseCsv(body),mapped=new Set(columns.map(c=>c.column))
  for(const column of Object.keys(rows[0]).filter(key=>!mapped.has(key))){
   const count=rows.filter(row=>row[column]!=='').length
   assert.equal(preview.unmapped.filter(c=>c.file===name&&c.column===column&&c.value).length,count,column)
  }
 })
 return cases
}
