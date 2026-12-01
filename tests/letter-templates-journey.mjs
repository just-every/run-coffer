import {parseCsv} from './exports-journey.mjs'
import assert from 'node:assert/strict'
import {run,donor,reviewed,archive,restore} from './harness.mjs'

const householdFields=['household_addressee','household_informal_salutation','household_formal_salutation']
const householdLine='Household: {{household_addressee|Individual donor}} / {{household_informal_salutation|Individual greeting}} / {{household_formal_salutation|Individual formal greeting}}'
const body='Dear {{donor_name}}, thank you for {{amount|Amount unavailable}} on {{gift_date}} to {{fund}}. {{goods_statement}} {{organization}} · EIN {{ein}}\nEmail: {{email|No email recorded}}\nAddress: {{postal_address|No postal address recorded}}\nGiving: {{total_given}} / {{gift_count}} / {{first_gift_amount|No first gift}} / {{largest_gift_amount|No largest gift}} / {{last_gift_amount|No last gift}}\nRecognition: {{recognition_name|Supporter}}'
const gift=(h,donorId,amount,receivedOn,extra={})=>h.command('gift.record',{donorId,amount,receivedOn,method:'check',goods:'none',...extra})

export async function letterTemplatesJourney(){
 await mergePreapprovalJourney()
 await run(async h=>{
  await reviewed(h)
  const catalog=await h.get('/api/coffer/template-fields')
  assert.equal((await h.request('/api/coffer/template-fields',{as:''})).status,401)
  for(const entry of [catalog.settings,...catalog.templates]) {
   assert.ok(entry.fields.includes('email')&&entry.fields.includes('postal_address'))
   assert.ok(householdFields.every(field=>entry.fields.includes(field)))
   assert.ok(entry.required.every(field=>entry.fields.includes(field)))
  }
  const settingsVersion=(await h.get('/api/coffer/settings')).version
  const member=await h.person('templates.member@example.test')
  const save=(input,options)=>h.command('letterTemplate.save',input,options)
  // Each template is checked for the required receipt facts before it can be used.
  assert.equal((await save({kind:'first_gift',name:'First gift',subject:'Welcome',body:body.replace('{{goods_statement}} ','')},{status:400})).error,'TEMPLATE')
  assert.equal((await save({kind:'first_gift',name:'First gift',subject:'Welcome',body:body+' {{unrecognized_field}}'},{status:400})).error,'TEMPLATE')
  await save({kind:'first_gift',name:'First gift',subject:'Welcome',body},{as:member.cookie,status:403})
  await save({kind:'first_gift',name:'No cross-donor names',subject:'Thanks',body:body+' {{soft_credit_names|Supporter}}'},{status:400})
  await save({kind:'first_gift',name:'Unknown default',subject:'Welcome',body:body+' {{unknown_field|a default}}'},{status:400})
  await save({kind:'first_gift',name:'Nested default',subject:'Welcome',body:body+' {{email|{{donor_name}}}}'},{status:400})
  await save({kind:'first_gift',name:'Empty default',subject:'Welcome',body:body+' {{email| }}'},{status:400})
  await h.command('fund.define',{name:'Template fund',restriction:'unrestricted'})
  const form = await h.request('/app/settings/giving-forms/standalone/new',{
   method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},
   raw:new URLSearchParams({name:'Template form',slug:'template-form',fund:'Template fund'}).toString(),
  })
  assert.equal(form.status,303,await form.text())
  const formId = form.headers.get('location').split('/').at(-1)
  // All current RCPT-007 kinds accept household tokens without changing required receipt facts.
  for(const {kind,required} of catalog.templates) {
   const sample={kind,name:'Household fields '+kind,subject:'Thank you {{household_formal_salutation|Supporter}}',body:required.map(f=>'{{'+f+'}}').join(' ')+'\n'+householdLine,...(kind==='major_gift'?{minAmount:'1000'}:{}),...(kind==='form'?{formId}:{})}
   if(kind==='campaign')continue // The real campaign template below proves the same fields.
   const saved=await save(sample)
   const stored=(await h.get('/api/coffer/letter-templates')).templates.find(t=>t.id===saved.id)
   assert.ok(stored.body.includes('{{household_addressee|Individual donor}}'))
   await h.command('letterTemplate.retire',{templateId:saved.id,version:1})
  }
  const first=await save({kind:'first_gift',name:'First gift',subject:'Welcome, {{donor_name}}',body:'FIRST '+body})
  assert.equal(first.version,1)
  assert.equal((await save({templateId:first.id,version:1,name:'First gift',subject:'Welcome, {{donor_name}}',body:'FIRST v2 '+body})).version,2)
  await save({templateId:first.id,version:1,name:'Stale',subject:'Welcome',body},{status:409})
  assert.equal((await save({kind:'first_gift',name:'Second first-gift template',subject:'Welcome',body},{status:409})).error,'TEMPLATE_EXISTS')
  const major=await save({kind:'major_gift',name:'Major gift',minAmount:'1000',subject:'With gratitude',body:'MAJOR '+body})
  const tribute=await save({kind:'tribute',name:'Tribute',subject:'In tribute',body:'TRIBUTE '+body})
  const campaign=await h.api('/api/coffer/giving/campaigns',{name:'Spring books',slug:'spring-books-templates',description:'Books and tutoring for our spring readers.',fund:'Reading',goal:'5000'})
  const spring=await save({kind:'campaign',campaignId:campaign.id,name:'Spring books thanks',subject:'Spring thanks',body:'CAMPAIGN '+body+'\n'+householdLine+'\nCampaign: {{campaign}}; appeal: {{appeal|No appeal}}'})
  // In-kind templates never merge a value; year-end templates must carry the itemized facts.
  await save({kind:'in_kind',name:'Property',subject:'Property',body:'{{donor_name}} {{gift_date}} {{description}} {{amount}} {{goods_statement}} {{organization}} {{ein}}'},{status:400})
  const property=await save({kind:'in_kind',name:'Property thanks',subject:'Your donated {{description}}',body:'PROPERTY Dear {{donor_name}}, on {{gift_date}} we received {{description|Property contribution}} (quantity {{quantity}}). {{goods_statement}} {{organization}} EIN {{ein}}\nEmail: {{email|No email recorded}}\nAddress: {{postal_address|No postal address recorded}}'})
  await save({kind:'year_end',name:'Year end',subject:'{{year}}',body:'Dear {{donor_name}} {{gift_list}} {{goods_statement}} {{organization}} {{ein}}'},{status:400})
  const yearEnd=await save({kind:'year_end',name:'Annual statement',subject:'Your {{year}} giving',body:householdLine+'\nYEAR-END Dear {{donor_name}}, your {{year}} gifts:\n{{gift_list}}\nTotal {{total|Total unavailable}} · goods {{goods_total}} · deductible {{deductible_total}}\n{{goods_statement}}\n{{organization}} EIN {{ein}}\nEmail: {{email|No email recorded}}\nAddress: {{postal_address|No postal address recorded}}'})

  const ana=await donor(h,'Ana Template'),bo=await donor(h,'Bo Template',{email:null,addressLine1:null,city:null,region:null,postalCode:null}),cy=await donor(h,'Cy Template')
  await h.command('recognition.donor',{donorId:ana.id,version:0,recognitionName:'Reading circle',honorRollOptIn:false})
  await h.command('appealCode.define',{code:'READERS',name:'Readers appeal'})
  const a1=await gift(h,ana.id,'300','2025-08-01'),a2=await gift(h,ana.id,'400','2025-08-02'),a3=await gift(h,ana.id,'1500','2025-08-03')
  const a4=await gift(h,ana.id,'2000','2025-08-04',{fund:'Reading',campaignId:campaign.id,appeal:'READERS'}),a5=await gift(h,ana.id,'1200','2025-08-05')
  await h.command('tribute.record',{giftId:a5.id,kind:'memory',honoree:'Leela Template'})
  const b1=await gift(h,bo.id,'1000','2025-08-06'),c1=await gift(h,cy.id,'999.99','2025-08-07')
  const batch=await h.command('ack.prepare',{})
  const letters=(await h.get('/api/coffer/letters/'+batch.id)).letters,of=g=>letters.find(l=>l.gift_id===g.id)
  // Precedence: form or campaign, tribute, major gift (inclusive minimum), first gift, then the settings letter.
  assert.deepEqual([a1,a2,a3,a4,a5,b1,c1].map(g=>[of(g).template_kind,of(g).template_id,of(g).template_version]),[
   ['first_gift',first.id,2],['default',null,settingsVersion],['major_gift',major.id,1],['campaign',spring.id,1],['tribute',tribute.id,1],['major_gift',major.id,1],['first_gift',first.id,2]])
  assert.match(of(a1).body,/Recognition: Reading circle/);assert.match(of(a1).body,/Giving: \$5,400\.00 \/ 5 \/ \$300\.00 \/ \$2,000\.00 \/ \$1,200\.00/);assert.equal(of(a1).subject,'Welcome, Ana Template');assert.match(of(a1).body,/^FIRST v2 Dear Ana Template, thank you for \$300\.00 on August 1, 2025/)
  assert.match(of(a1).body,/EIN 12-3456789/);assert.match(of(a1).body,/No goods or services/)
  assert.ok(of(a1).body.includes('Email: '+(await h.get('/api/coffer/donors/'+ana.id)).donor.email))
  assert.ok(of(b1).body.includes('Email: No email recorded'))
  assert.ok(of(b1).body.includes('Address: No postal address recorded'))
  assert.ok(of(a1).body.includes('Address: 1 Main Street\nSpringfield\nIL\n62701'))
  assert.match(of(a4).body,/Campaign: Spring books; appeal: Readers appeal/);assert.doesNotMatch(of(a2).body,/^(FIRST|MAJOR|CAMPAIGN|TRIBUTE)/)
  assert.match(of(a4).body,/^CAMPAIGN /);assert.match(of(a5).body,/^TRIBUTE [\s\S]*memory of Leela Template/)
  const page=await (await h.request('/app/letters/'+batch.id)).text()
  assert.ok(page.includes('First gift template v2')&&page.includes('Settings letter template v'+settingsVersion)&&page.includes('Form or campaign template v1'))
  // A retired template stops applying; the next applicable kind takes over and its version is recorded.
  await h.command('ack.discard',{batchId:batch.id,version:1})
  await h.command('letterTemplate.retire',{templateId:spring.id,version:1},{as:member.cookie,status:403})
  assert.equal((await h.command('letterTemplate.retire',{templateId:spring.id,version:1})).version,2)
  const again=await h.command('ack.prepare',{giftIds:[a4.id]})
  assert.deepEqual((await h.get('/api/coffer/letters/'+again.id)).letters.map(l=>[l.template_kind,l.template_version]),[['major_gift',1]])
  assert.deepEqual((await h.get('/api/coffer/letter-templates')).templates.map(t=>[t.kind,t.version]),[['tribute',1],['major_gift',1],['first_gift',2],['in_kind',1],['year_end',1]])

  const laptop=await h.command('inKind.save',{donorId:ana.id,description:'Donated laptop',quantity:'2',statedValue:'600',receivedOn:'2025-09-01',goods:'none',fund:'Reading'})
  const ack=await h.command('inKind.acknowledge',{donorId:ana.id,inKindId:laptop.id,version:laptop.version,acknowledgedOn:'2025-09-02'})
  const issued=(await h.get('/api/coffer/in-kind?donorId='+ana.id)).gifts.find(g=>g.id===laptop.id).acknowledgments.find(a=>a.id===ack.acknowledgmentId)
  assert.deepEqual([issued.template_kind,issued.template_id,issued.template_version],['in_kind',property.id,1])
  assert.equal(issued.subject,'Your donated Donated laptop');assert.match(issued.body,/^PROPERTY Dear Ana Template, on September 1, 2025 we received Donated laptop \(quantity 2\)\. No goods or services/)
  assert.doesNotMatch(issued.body,/\$|600/)

  const statements=await h.command('ack.prepareStatements',{year:2025,donorId:bo.id})
  const statement=(await h.get('/api/coffer/letters/'+statements.id)).letters[0]
  assert.deepEqual([statement.template_kind,statement.template_id,statement.template_version],['year_end',yearEnd.id,1])
  assert.equal(statement.subject,'Your 2025 giving');assert.ok(statement.body.startsWith('Household: Individual donor / Individual greeting / Individual formal greeting\n'));assert.match(statement.body.split('\n').slice(1).join('\n'),/^YEAR-END Dear Bo Template, your 2025 gifts:\n1\. August 6, 2025 · [^\n]* · \$1,000\.00 · goods or services: none · deductible \$1,000\.00\nTotal \$1,000\.00 · goods \$0\.00 · deductible \$1,000\.00/)

  assert.ok(issued.body.includes('Email: '+(await h.get('/api/coffer/donors/'+ana.id)).donor.email))
  assert.ok(statement.body.includes('Email: No email recorded'))
  const recurring=await save({kind:'recurring_start',name:'Monthly receipt',subject:'Monthly thanks',body})
  await h.command('letterTemplate.retire',{templateId:recurring.id,version:1})
  const settingsPage=await (await h.request('/app/settings')).text()
  assert.ok(settingsPage.includes('Thank-you templates')&&settingsPage.includes('Annual statement')&&settingsPage.includes('$1,000.00 or more'))
  if(process.env.COFFER_RCPT007_BROWSER){const {letterTemplatesBrowser}=await import('./letter-templates-browser.mjs');await letterTemplatesBrowser(h,{batchId:again.id,statementId:statements.id,directory:process.env.COFFER_RCPT007_BROWSER})}
  // RCPT-010: report every prepared recipient with a blank, deduplicating
  // repeated tokens across subject/body; absent fields with defaults are safe.
  const dee=await donor(h,'Dee Review',{email:null,addressLine1:null,city:null,region:null,postalCode:null})
  const eli=await donor(h,'Eli Review')
  const fay=await donor(h,'Fay Review',{email:null,household:'Review household'})
  const reviewBody=body+'\nUn-defaulted contact: {{email}} / {{postal_address}}'
  await save({templateId:first.id,version:2,name:'First gift',subject:'Thanks {{email}}',body:reviewBody})
  const reviewGifts=await Promise.all([dee,eli,fay].map(d=>gift(h,d.id,'300','2025-10-01')))
  const reviewBatch=await h.command('ack.prepare',{giftIds:reviewGifts.map(g=>g.id)})
  const review=await h.get('/api/coffer/letters/'+reviewBatch.id)
  assert.deepEqual(review.mergeReview.map(r=>({donorId:r.donorId,fields:r.fields})).sort((a,b)=>a.donorId.localeCompare(b.donorId)),[
   {donorId:dee.id,fields:['email','postal_address']},{donorId:fay.id,fields:['email']},
  ].sort((a,b)=>a.donorId.localeCompare(b.donorId)))
  assert.equal(review.mergeReview.find(r=>r.donorId===dee.id).recipientName,'Dee Review')
  assert.equal(review.mergeReview.find(r=>r.donorId===dee.id).letterId,review.letters.find(l=>l.donor_id===dee.id).id)
  assert.ok(review.letters.find(l=>l.donor_id===dee.id).body.includes('Un-defaulted contact:  / '))
  if(process.env.COFFER_RCPT007_BROWSER){const {mergeReviewBrowser}=await import('./letter-templates-browser.mjs');await mergeReviewBrowser(h,{batchId:reviewBatch.id,directory:process.env.COFFER_RCPT007_BROWSER,phase:'blanks'})}
  // Later donor and template edits cannot rewrite the prepared review or text.
  await h.command('donor.update',{donorId:dee.id,version:1,name:'Dee Corrected',email:'dee.corrected@example.test'})
  await save({templateId:first.id,version:3,name:'First gift',subject:'Thanks {{email|Contact not supplied}}',body:body+'\nUn-defaulted contact: {{email|Contact not supplied}} / {{postal_address|Address not supplied}}'})
  const unchanged=await h.get('/api/coffer/letters/'+reviewBatch.id)
  assert.deepEqual(unchanged.mergeReview,review.mergeReview)
  assert.deepEqual(unchanged.letters.map(l=>l.body),review.letters.map(l=>l.body))
  await h.command('ack.discard',{batchId:reviewBatch.id,version:1})
  const fixedBatch=await h.command('ack.prepare',{giftIds:reviewGifts.map(g=>g.id)})
  const fixed=await h.get('/api/coffer/letters/'+fixedBatch.id)
  assert.deepEqual(fixed.mergeReview,[])
  assert.ok(fixed.letters.find(l=>l.donor_id===dee.id).body.includes('dee.corrected@example.test / Address not supplied'))
  assert.ok(fixed.letters.find(l=>l.donor_id===fay.id).body.includes('Contact not supplied'))
  assert.ok(fixed.letters.find(l=>l.donor_id===eli.id).body.includes('eli.review@example.org'))
  if(process.env.COFFER_RCPT007_BROWSER){const {mergeReviewBrowser}=await import('./letter-templates-browser.mjs');await mergeReviewBrowser(h,{batchId:fixedBatch.id,directory:process.env.COFFER_RCPT007_BROWSER,phase:'fixed'})}
  await h.command('ack.approve',{batchId:fixedBatch.id,version:1})
  // Both individual and household annual statements expose the same review.
  const annualTemplate=(await h.get('/api/coffer/letter-templates')).templates.find(t=>t.id===yearEnd.id)
  await save({templateId:yearEnd.id,version:1,name:annualTemplate.name,subject:annualTemplate.subject,body:annualTemplate.body+'\nContact: {{email}}\nHousehold addressee: {{household_addressee}}'})
  const annualReviewBatch=await h.command('ack.prepareStatements',{year:2025,donorId:fay.id})
  const annualReview=await h.get('/api/coffer/letters/'+annualReviewBatch.id)
  assert.deepEqual(annualReview.mergeReview.map(r=>({donorId:r.donorId,fields:r.fields})),[{donorId:fay.id,fields:['email','household_addressee']}])
  const householdId=(await h.get('/api/coffer/donors/'+fay.id)).donor.household_id
  const family=await h.get('/api/coffer/households/'+householdId)
  await h.command('household.update',{householdId,version:family.household.version,addressee_override:'The Review Family',informal_override:'Review friends',formal_override:'The Review Household'})
  const householdBatch=await h.command('ack.prepareStatements',{year:2025,householdId})
  const householdReview=await h.get('/api/coffer/letters/'+householdBatch.id)
  assert.deepEqual(householdReview.mergeReview.map(r=>r.fields),[['email']])
  const frozenHousehold=householdReview.letters[0]
  assert.ok(frozenHousehold.body.includes('Household: The Review Family / Review friends / The Review Household'))
  assert.equal(frozenHousehold.recipient_name,'The Review Family')
  if(process.env.COFFER_RCPT007_BROWSER){const {mergeReviewBrowser}=await import('./letter-templates-browser.mjs');await mergeReviewBrowser(h,{batchId:householdBatch.id,directory:process.env.COFFER_RCPT007_BROWSER,phase:'household'})}
  const householdState=await h.get('/api/coffer/households/'+householdId)
  await h.command('household.update',{householdId,version:householdState.household.version,addressee_override:'Later household name',informal_override:'Later friends',formal_override:'Later formal name'})
  assert.deepEqual((await h.get('/api/coffer/letters/'+householdBatch.id)).letters[0],frozenHousehold,'Prepared household merge fields stay frozen after name changes')
  assert.equal((await h.command('ack.approve',{batchId:householdBatch.id,version:1},{status:409})).error,'HOUSEHOLD_CHANGED')
  // RCPT-010 custom defaults are real stored values, not arbitrary template keys.
  await h.command('custom.define',{key:'board_term',label:'Board term',kind:'constituent',type:'text'})
  await h.command('custom.define',{key:'gift_reference',label:'Gift reference',kind:'gift',type:'text'})
  await h.command('custom.define',{key:'call_topic',label:'Call topic',kind:'interaction',type:'text'})
  await h.command('custom.define',{key:'board_term',label:'No permission',kind:'constituent',type:'text',version:1},{as:member.cookie,status:403})
  const customCatalog=await h.get('/api/coffer/template-fields')
  for(const entry of [customCatalog.settings,...customCatalog.templates])assert.ok(entry.fields.includes('custom.board_term'))
  await h.command('custom.define',{key:'gift_value',label:'Internal gift value',kind:'gift',type:'currency',entry:'free-form'})
  const valueCatalog=await h.get('/api/coffer/template-fields')
  for(const kind of ['stock','in_kind']){const entry=valueCatalog.templates.find(t=>t.kind===kind);assert.ok(!entry.fields.includes('custom.gift_value'));await h.command('letterTemplate.save',{kind,name:'Refused value '+kind,subject:'Property',body:entry.required.map(f=>'{{'+f+'}}').join(' ')+' {{custom.gift_value}}'},{status:400})}
  assert.ok(valueCatalog.settings.fields.includes('custom.gift_value'))
  for(const kind of ['stock','in_kind']){const entry=valueCatalog.templates.find(t=>t.kind===kind);for(const key of ['gift_count','first_gift_date','last_gift_date','largest_gift_date','consecutive_giving_years','recurring_plan_count','campaign','appeal','tribute_name'])assert.ok(entry.fields.includes(key),kind+' publishes compatible descriptive context');assert.ok(!entry.fields.includes('total_given'),'A property acknowledgment never gains a cash total')}
  const own=await donor(h,'Sage Custom'),missing=await donor(h,'Robin Custom',{email:null,addressLine1:null})
  await h.command('donor.profile',{donorId:own.id,version:1,firstName:'Sage',lastName:'Custom',formalSalutation:'Dr. Custom',informalSalutation:'',envelopeName:'Sage Custom'})
  await h.command('custom.define',{key:'membership',label:'Membership',kind:'constituent',type:'text',entry:'pick-one',choices:['Board','Volunteer']})
  await h.command('custom.define',{key:'interests',label:'Interests',kind:'constituent',type:'text',entry:'pick-many',choices:['Books','Music']})
  await h.command('custom.set',{key:'membership',recordId:own.id,value:'Unknown'},{status:400})
  await h.command('custom.set',{key:'membership',recordId:own.id,value:'Board'})
  await h.command('custom.set',{key:'interests',recordId:own.id,value:['Books','Unknown']},{status:400})
  await h.command('custom.set',{key:'interests',recordId:own.id,value:['Books','Music']})
  const customList=await h.command('list.save',{name:'Custom members',filters:{q:'Sage Custom',customKey:'membership',customValue:'Board'}})
  for(const tag of ['board','alumni'])await h.command('list.bulk',{listId:customList.id,version:1,actions:[{type:'tag.add',tag}],reason:'synthetic-coffer-1201'})
  await h.command('custom.set',{key:'board_term',recordId:own.id,value:'2025–2027',source:'Reviewed board record'})
  await h.command('custom.set',{key:'board_term',recordId:own.id,version:0,value:'Stale'},{status:409})
  await h.command('custom.set',{key:'board_term',recordId:own.id,version:1,value:'Forbidden'},{as:member.cookie,status:403})
  const preview=await h.command('person.defaultsPreview',{informal:'nickname-only',formal:'prefix-last',envelope:'initial'})
  await h.command('person.defaults',preview)
  const originalCustomTemplate=(await h.get('/api/coffer/letter-templates')).templates.find(t=>t.id===first.id)
  await h.command('custom.define',{key:'large_budget',label:'Large budget',kind:'constituent',type:'currency'})
  await h.command('custom.set',{key:'large_budget',recordId:own.id,value:'90071992547409.91'})
  const customBody=body+'\nCustom {{custom.board_term|our board}} / {{custom.gift_reference|no gift reference}}\nNames {{informal_salutation}} {{envelope_name}} {{household_addressee|Individual}}\nUnfilled {{custom.call_topic}}\nInternal gift field {{custom.gift_value|No custom value}}\nMembership {{custom.membership|Friend of the library}}\nLarge budget {{custom.large_budget|Not recorded}}'
  await save({templateId:first.id,version:originalCustomTemplate.version,name:'Custom receipt',subject:'Thank you {{informal_salutation}}',body:customBody})
  await save({kind:'recurring_start',name:'Unknown custom',subject:'Thanks',body:body+'{{custom.unregistered|unknown}}'},{status:400})
  const customGifts=await Promise.all([own,missing].map(d=>gift(h,d.id,'300','2025-09-15')))
  await h.command('custom.set',{key:'gift_reference',recordId:customGifts[0].id,value:'Reviewed reference'})
  await h.command('custom.set',{key:'gift_value',recordId:customGifts[0].id,value:'not a number'},{status:400})
  await h.command('custom.set',{key:'gift_value',recordId:customGifts[0].id,value:'125.25'})
  const customBatch=await h.command('ack.prepare',{giftIds:customGifts.map(g=>g.id)})
  const customReview=await h.get('/api/coffer/letters/'+customBatch.id)
  const customLetter=customReview.letters.find(l=>l.donor_id===own.id),defaultLetter=customReview.letters.find(l=>l.donor_id===missing.id)
  assert.ok(customLetter.body.includes('Large budget $90,071,992,547,409.91'),'Currency custom merges retain the final cent at the safe-integer boundary')
  assert.match(customLetter.body,/Custom 2025–2027 \/ Reviewed reference/);assert.match(customLetter.body,/Internal gift field \$125\.25/)
  assert.match(customLetter.subject,/Dr\. Custom/,'Empty informal salutation follows the formal fallback')
  assert.match(defaultLetter.body,/Custom our board \/ no gift reference/)
  assert.ok(customReview.mergeReview.every(r=>r.fields.includes('custom.call_topic')))
  assert.ok(customReview.mergeReview.every(r=>!r.fields.includes('custom.board_term')))
  // An interaction is explicit and belongs to the recipient; another donor's
  // fields cannot be substituted into their letter, statement or property copy.
  const ownCall=await h.command('interaction.record',{donorId:own.id,kind:'call',occurredOn:'2025-09-15',notes:'Synthetic stewardship conversation'})
  const otherCall=await h.command('interaction.record',{donorId:missing.id,kind:'call',occurredOn:'2025-09-15',notes:'Separate synthetic conversation'})
  await h.command('custom.set',{key:'call_topic',recordId:ownCall.id,value:'Board conversation'})
  await h.command('custom.set',{key:'call_topic',recordId:otherCall.id,value:'Private other conversation'})
  const majorCurrent=(await h.get('/api/coffer/letter-templates')).templates.find(t=>t.id===major.id)
  await save({templateId:major.id,version:majorCurrent.version,name:'Selected interaction',minAmount:'1',subject:'Selected conversation',body:customBody})
  const contextGift=await gift(h,own.id,'300','2025-09-16')
  assert.equal((await h.command('ack.prepare',{giftIds:[contextGift.id],interactionId:otherCall.id},{status:400})).error,'INTERACTION_CONTEXT')
  const contextBatch=await h.command('ack.prepare',{giftIds:[contextGift.id],interactionId:ownCall.id})
  const contextLetter=(await h.get('/api/coffer/letters/'+contextBatch.id)).letters[0]
  assert.match(contextLetter.body,/Unfilled Board conversation/);assert.equal(JSON.parse(contextLetter.address).interactionId,ownCall.id)
  assert.deepEqual((await h.get('/api/coffer/letters/'+contextBatch.id)).mergeReview,[])
  const annualCurrent=(await h.get('/api/coffer/letter-templates')).templates.find(t=>t.id===yearEnd.id)
  await save({templateId:yearEnd.id,version:annualCurrent.version,name:'Annual interaction',subject:'Annual',body:annualCurrent.body+'\n{{custom.call_topic}}'})
  const contextAnnual=await h.command('ack.prepareStatements',{year:2025,donorId:own.id,interactionId:ownCall.id})
  assert.match((await h.get('/api/coffer/letters/'+contextAnnual.id)).letters[0].body,/Board conversation/)
  const propertyCurrent=(await h.get('/api/coffer/letter-templates')).templates.find(t=>t.id===property.id)
  await save({templateId:property.id,version:propertyCurrent.version,name:'Property interaction',subject:'Property',body:propertyCurrent.body+'\n{{custom.call_topic}}'})
  const contextProperty=await h.command('inKind.save',{donorId:own.id,description:'Synthetic donated maps',quantity:'2',statedValue:'30',receivedOn:'2025-09-15',goods:'none'})
  const propertyInput={donorId:own.id,inKindId:contextProperty.id,version:1,acknowledgedOn:'2025-09-16',interactionId:ownCall.id}
  assert.deepEqual((await h.command('inKind.review',propertyInput)).fields,[])
  await h.command('inKind.acknowledge',propertyInput)
  await h.command('custom.set',{key:'call_topic',recordId:ownCall.id,version:1,value:'Later conversation'})
  assert.equal((await h.get('/api/coffer/letters/'+contextBatch.id)).letters[0].body,contextLetter.body,'Prepared interaction values stay frozen after editing their source')
  assert.match((await h.get('/api/coffer/letters/'+contextAnnual.id)).letters[0].body,/Board conversation/)
  assert.match((await h.get('/api/coffer/in-kind?donorId='+own.id)).gifts.find(g=>g.id===contextProperty.id).acknowledgments[0].body,/Board conversation/)
  await h.command('custom.clear',{key:'membership',recordId:own.id,version:1},{as:member.cookie,status:403})
  await h.command('custom.clear',{key:'membership',recordId:own.id,version:1,source:'synthetic-coffer-1302'})
  await h.command('custom.clear',{key:'membership',recordId:own.id,version:1},{status:409})
  assert.deepEqual((await h.get('/api/coffer/lists/'+customList.id+'/members')).donorIds,[])
  const clearedGift=await gift(h,own.id,'300','2025-09-17'),clearedBatch=await h.command('ack.prepare',{giftIds:[clearedGift.id],interactionId:ownCall.id})
  assert.match((await h.get('/api/coffer/letters/'+clearedBatch.id)).letters[0].body,/Membership Friend of the library/)
  await h.command('custom.set',{key:'membership',recordId:own.id,version:2,value:'Board'})
  assert.match((await h.get('/api/coffer/letters/'+clearedBatch.id)).letters[0].body,/Membership Friend of the library/,'Restoring a value does not rewrite an earlier default')
  if(process.env.COFFER_RCPT007_BROWSER){const {customRecordBrowser}=await import('./letter-templates-browser.mjs');await customRecordBrowser(h,{donorId:own.id,directory:process.env.COFFER_RCPT007_BROWSER})}
  if(process.env.COFFER_RCPT007_BROWSER){const {interactionMergeBrowser}=await import('./letter-templates-browser.mjs');await interactionMergeBrowser(h,{donorId:own.id,interactionId:ownCall.id,directory:process.env.COFFER_RCPT007_BROWSER})}
  // Every RCPT-007 kind accepts defined fields while retaining mandatory facts.
  for(const entry of customCatalog.templates){
   const current=(await h.get('/api/coffer/letter-templates')).templates.find(t=>t.kind===entry.kind)
   const sample={kind:entry.kind,name:'Custom '+entry.kind,subject:'Thanks {{custom.board_term|our board}}',body:entry.required.map(f=>'{{'+f+'}}').join(' ')+' {{custom.board_term|our board}}',...(entry.kind==='campaign'?{campaignId:campaign.id}:{}),...(entry.kind==='form'?{formId}:{}),...(entry.kind==='major_gift'?{minAmount:'1000'}:{}),...(current?{templateId:current.id,version:current.version}:{})}
   await save(sample)
   assert.ok((await h.get('/api/coffer/letter-templates')).templates.find(t=>t.kind===entry.kind).body.includes('{{custom.board_term|our board}}'))
  }
  const customCsv=await h.request('/api/coffer/exports/constituents.csv?q=Sage%20Custom');assert.equal(customCsv.status,200);const customRow=parseCsv(await customCsv.text())[0]
  assert.equal(JSON.parse(customRow.custom_fields).membership,'Board');assert.deepEqual(JSON.parse(customRow.custom_fields).interests,['Books','Music']);assert.deepEqual(JSON.parse(customRow.tags).sort(),['alumni','board'])
  const giftsCsv=await h.request('/api/coffer/exports/gifts.csv?q=Sage%20Custom');assert.equal(giftsCsv.status,200);const gifted=parseCsv(await giftsCsv.text()).find(g=>g.id===customGifts[0].id)
  assert.deepEqual(JSON.parse(gifted.custom_fields),{gift_reference:'Reviewed reference',gift_value:'12525'})
  const interactionsCsv=await h.request('/api/coffer/exports/interactions.csv?q=Sage%20Custom');assert.equal(interactionsCsv.status,200);const called=parseCsv(await interactionsCsv.text()).find(i=>i.id===ownCall.id)
  assert.deepEqual(JSON.parse(called.custom_fields),{call_topic:'Later conversation'})
  if(process.env.COFFER_RCPT007_BROWSER){const {customMergeBrowser}=await import('./letter-templates-browser.mjs');await customMergeBrowser(h,{batchId:customBatch.id,directory:process.env.COFFER_RCPT007_BROWSER})}
  // Templates, their versions and the recorded versions on letters travel with the archive.
  const saved=await archive(h)
  await run(async fresh=>{
   await restore(fresh,saved)
   assert.deepEqual((await fresh.get('/api/coffer/letter-templates')).templates.map(t=>[t.id,t.version]),(await h.get('/api/coffer/letter-templates')).templates.map(t=>[t.id,t.version]))
   assert.deepEqual((await fresh.get('/api/coffer/letters/'+again.id)).letters.map(l=>[l.template_id,l.template_version]),[[major.id,1]])
   assert.deepEqual((await fresh.get('/api/coffer/letters/'+reviewBatch.id)).mergeReview,review.mergeReview)
   assert.deepEqual((await fresh.get('/api/coffer/letters/'+annualReviewBatch.id)).mergeReview,annualReview.mergeReview)
   assert.deepEqual((await fresh.get('/api/coffer/letters/'+householdBatch.id)).mergeReview,householdReview.mergeReview)
   assert.equal((await fresh.get('/api/coffer/letters/'+householdBatch.id)).letters[0].body,frozenHousehold.body)
   assert.deepEqual((await fresh.get('/api/coffer/letters/'+fixedBatch.id)).mergeReview,[])
   assert.deepEqual((await fresh.get('/api/coffer/letters/'+customBatch.id)).mergeReview,customReview.mergeReview)
   assert.ok((await fresh.get('/api/coffer/template-fields')).settings.fields.includes('custom.board_term'))
   await fresh.command('donor.erase',{donorId:own.id,confirm:'ERASE'})
   assert.doesNotMatch(JSON.stringify(await archive(fresh)),/2025–2027|Reviewed reference|Board conversation|Later conversation/)

  })
 })
}

async function mergePreapprovalJourney(){
 const {recognitionEdges,giveRecognition}=await import('./recognition-edge.mjs'),edge=recognitionEdges()
 await run(async h=>{
  await reviewed(h)
  await h.command('custom.define',{key:'stewardship_phrase',label:'Stewardship phrase',kind:'constituent',type:'text'})
  const {settings}=await import('./harness.mjs')
  await h.command('settings.update',{...settings,version:(await h.get('/api/coffer/settings')).version,letterTemplate:settings.letterTemplate+'\n{{custom.stewardship_phrase}}'})
  await h.api('/api/coffer/giving/campaigns',{name:'Autumn reading',slug:'autumn-reading',description:'Books for readers.',fund:'Reading',goal:'1000'})
  await giveRecognition(h,{name:'Synthetic Merge Donor',email:'synthetic-coffer-1001@example.test',amount:'25.00'})
  const d=(await h.get('/api/coffer/donors?q=synthetic-coffer-1001')).donors[0],history=await h.get('/api/coffer/donors/'+d.id),g=history.gifts[0]
  const batch=await h.get('/api/coffer/letters/receipt-'+g.id)
  assert.equal(batch.batch.status,'prepared','Automatic receipt with blanks waits before any approval or outbound submission')
  assert.equal(batch.approval,null);assert.equal(edge.messages.length,0)
  assert.deepEqual(batch.mergeReview.map(r=>({donorId:r.donorId,fields:r.fields})),[{donorId:d.id,fields:['custom.stewardship_phrase']}])
  await h.command('ack.approve',{batchId:batch.batch.id,version:1});await h.command('ack.send',{batchId:batch.batch.id,version:2})
  assert.equal(edge.messages.length,1,'Only the explicit human approval permits this receipt submission')
  const template=await h.command('letterTemplate.save',{kind:'in_kind',name:'Property review',subject:'Property for {{custom.stewardship_phrase}}',body:'{{donor_name}} {{gift_date}} {{description}} {{goods_statement}} {{organization}} {{ein}} {{custom.stewardship_phrase}}'})
  const property=await h.command('inKind.save',{donorId:d.id,description:'Synthetic donated books',quantity:'2',statedValue:'30',receivedOn:'2025-08-01',goods:'none'})
  const input={donorId:d.id,inKindId:property.id,version:1,acknowledgedOn:'2025-08-02'}
  const review=await h.command('inKind.review',input)
  assert.deepEqual(review.fields,['custom.stewardship_phrase']);assert.equal(review.recipientName,'Synthetic Merge Donor')
  const refusal=await h.command('inKind.acknowledge',input,{status:409});assert.equal(refusal.error,'MERGE_BLANKS');assert.deepEqual(refusal.details.fields,review.fields)
  assert.equal((await h.get('/api/coffer/in-kind?donorId='+d.id)).gifts[0].acknowledgments.length,0)
  if(process.env.COFFER_RCPT007_BROWSER){const {propertyMergeReviewBrowser}=await import('./letter-templates-browser.mjs');await propertyMergeReviewBrowser(h,{donorId:d.id,directory:process.env.COFFER_RCPT007_BROWSER})}
  await h.command('letterTemplate.save',{templateId:template.id,version:1,name:'Property review',subject:'Property for {{custom.stewardship_phrase|our supporters}}',body:'{{donor_name}} {{gift_date}} {{description}} {{goods_statement}} {{organization}} {{ein}} {{custom.stewardship_phrase|our supporters}}'})
  assert.deepEqual((await h.command('inKind.review',input)).fields,[])
  const approved=await h.command('inKind.acknowledge',input)
  const file=await h.request('/api/coffer/in-kind-acknowledgments/'+approved.acknowledgmentId+'/download');assert.equal(file.status,200);assert.match(await file.text(),/our supporters/)
 },{bindings:{STRIPE_SECRET_KEY:'synthetic-coffer-1002',MAIL_PROVIDER:'sendgrid',MAIL_API_KEY:'synthetic-coffer-1003',MAIL_FROM:'receipts@example.test'},outbound:edge.outbound})
}
