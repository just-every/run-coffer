import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createServer} from 'node:http'
import {archive, restore, reviewed, run} from './harness.mjs'
import {withBrowserWorker} from './browser-worker.mjs'
import {givingFormEdge} from './giving-form-edge.mjs'

const path = '/give/forms/community-library'
const createPath = '/app/settings/giving-forms/standalone/new'
const fund = 'Community library'
const giftFund = 'Mobile library'
const name = 'Give books to every neighborhood'
const email = 'standalone-form-donor@example.test'
const receiptBody = 'Dear {{donor_name}}, thank you for {{amount}} on {{gift_date}} for {{fund}}. {{goods_statement}} {{organization}} EIN {{ein}}'

export async function standaloneFormJourney() {
 const edge = givingFormEdge(), webhookSecret = 'synthetic-coffer-standalone-webhook'
 await run(async h => {
  await reviewed(h)
  await h.command('fund.define',{name:fund,restriction:'unrestricted'})
  await h.command('fund.define',{name:giftFund,restriction:'purpose',detail:'Books for the mobile library'})
  const admin = await h.person('standalone-form-admin@example.test','admin')
  const member = await h.person('standalone-form-member@example.test')
  const formPost = values => ({method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},raw:new URLSearchParams(values).toString()})
  const create = formPost({name,slug:'community-library',fund})
  assert.equal((await h.request(createPath,{...create,as:member.cookie})).status,403)
  const signedOut = await h.request(createPath,{...create,as:''})
  assert.equal(signedOut.status,303)
  assert.match(signedOut.headers.get('location'),/^\/signin/)
  assert.equal((await h.request(createPath,{...create,as:admin.cookie,headers:{...create.headers,origin:'https://unrelated.example.test'}})).status,403)

  const {formId, template, session} = await withBrowserWorker({...h,owner:admin.cookie}, async (context,origin) => {
   const page = await context.newPage()
   await page.route('https://checkout.stripe.com/**',route=>route.fulfill({contentType:'text/plain',body:'Stripe payment boundary'}))
   await page.goto(origin+'/app/settings')
   await page.getByRole('link',{name:'Donation forms',exact:true}).click()
   await page.getByRole('link',{name:'Create standalone form'}).click()
   await page.getByLabel('Form name').fill(name)
   await page.getByLabel('Public slug').fill('community-library')
   await page.getByLabel('Default fund').selectOption(fund)
   await page.getByRole('button',{name:'Create draft'}).click()
   await page.getByRole('heading',{name:name+' donation form'}).waitFor()
   const formId = new URL(page.url()).pathname.split('/').at(-1)
   const settingsURL = page.url()
   for (const suffix of ['', '/embed.js', '/media/image']) assert.equal((await h.request(path+suffix,{as:''})).status,404)
   assert.equal((await h.request(path+'/checkout',{...formPost({}),as:''})).status,404)

   await page.getByLabel('Form copy').fill('Your gift puts books in the hands of local readers.')
   await page.getByLabel('Button color').fill('#254f3f')
   await page.getByLabel('Page background').fill('#f3f6ee')
   await page.getByLabel('Suggested amounts (USD, comma separated)').fill('25, 50, 100')
   await page.getByLabel('Designations (one fund per line)').fill(fund+'\n'+giftFund)
   await page.getByLabel('Upload logo').setInputFiles('tests/fixtures/campaign-page/story.png')
   await page.getByLabel('Logo description').fill('Community Library logo')
   await page.getByLabel('Publish the uploaded logo to everyone').check()
   await page.getByLabel('Offer optional donor fee cover').check()
   await page.getByLabel(/Estimated rate/).fill('290')
   await page.getByLabel(/Estimated fixed/).fill('30')
   await page.getByRole('button',{name:'Save donation form'}).click()
   await page.getByRole('status').filter({hasText:'Saved'}).waitFor()
   assert.equal((await h.request(path+'/media/image',{as:''})).status,404)

   await page.goto(origin+'/app/settings')
   await page.getByText('Add a template',{exact:true}).click()
   await page.getByLabel('Template kind').selectOption('form')
   await page.getByLabel('Standalone form (standalone donation form templates only)').selectOption(formId)
   await page.getByLabel('Template name').fill('Library donor receipt')
   await page.getByLabel('Subject',{exact:true}).fill('Library gift v1')
   await page.getByLabel('Letter',{exact:true}).fill(receiptBody)
   await page.getByRole('button',{name:'Add template',exact:true}).click()
   await page.getByText('Library donor receipt',{exact:true}).click()
   const templateEditor = page.locator('details').filter({has:page.getByText('Library donor receipt',{exact:true})})
   await templateEditor.getByLabel('Subject',{exact:true}).fill('Library gift v2')
   await templateEditor.getByRole('button',{name:'Save template',exact:true}).click()
   const [template] = (await h.get('/api/coffer/letter-templates')).templates
   assert.deepEqual([template.kind,template.form_id,template.version],['form',formId,2])
   await h.command('letterTemplate.save',{kind:'first_gift',name:'First gift',subject:'First gift',body:receiptBody})

   await page.goto(settingsURL)
   await page.getByRole('button',{name:'Publish donation form',exact:true}).click()
   const embedMarkup = (await page.getByLabel('Embed script',{exact:true}).inputValue()).replace(h.origin,origin)
   await page.getByRole('link',{name:'Open hosted form'}).click()
   await page.getByRole('heading',{name,exact:true}).waitFor()
   assert.equal(await page.getByRole('img',{name:'Community Library logo'}).getAttribute('src'),path+'/media/image')
   assert.equal(await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(243, 246, 238)')
   assert.equal(await page.getByRole('region',{name:'Campaign progress'}).count(),0)

   await page.setViewportSize({width:390,height:844})
   const host = createServer((request,response)=>{
    response.writeHead(200,{'content-type':'text/html'})
    response.end(`<!doctype html><html lang="en"><head><title>Community Library</title><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${embedMarkup}</body></html>`)
   })
   await new Promise(resolve=>host.listen(0,'127.0.0.1',resolve))
   try {
    await page.goto('http://127.0.0.1:'+host.address().port)
    const frame = page.frameLocator('iframe')
    await frame.getByRole('heading',{name,exact:true}).waitFor()
    assert.equal(await frame.locator('[name=frequency]').inputValue(),'once')
    assert.equal(await frame.getByLabel('Gift frequency').count(),0)
    assert.equal(await frame.locator('body').evaluate(el=>el.scrollWidth <= el.ownerDocument.defaultView.innerWidth),true)
    await frame.getByRole('button',{name:'$50.00',exact:true}).click()
    assert.equal(await frame.getByLabel('Gift amount (USD)',{exact:true}).inputValue(),'50.00')
    const cover = frame.getByLabel(/Add optional fee cover/)
    await cover.check()
    await frame.getByText(/Total charged: \$51\.81/).waitFor()
    await cover.uncheck()
    await frame.getByLabel('Designation',{exact:true}).selectOption(giftFund)
    await frame.getByLabel('Full name').fill('Library Donor')
    await frame.getByLabel('Email address').fill(email)
    const checkout = await frame.locator('.donation form').evaluate(el=>Object.fromEntries(new FormData(el)))
    assert.equal((await h.request(path+'/checkout',{...formPost({...checkout,requestId:randomUUID(),frequency:'monthly'}),as:''})).status,400)
    assert.equal(edge.sessions.size,0)
    await frame.getByRole('button',{name:'Continue to secure checkout'}).click()
    await page.waitForURL('https://checkout.stripe.com/**')
    const [session] = edge.sessions.values()
    assert.equal(session.amount_total,5000)
    await edge.paidBeforeReturn(h,session,webhookSecret)
    await page.goto(origin+'/giving/thanks?session_id='+session.id)
    await page.getByRole('heading',{name:'Thank you for your gift'}).waitFor()
    await page.goto(settingsURL)
    await page.getByText('Library Donor',{exact:true}).waitFor()
    return {formId,template,session}
   } finally { await new Promise(resolve=>host.close(resolve)) }
  })

  const receipt = async () => {
   const contact = (await h.get('/api/coffer/donors')).donors.find(d=>d.email===email)
   const history = await h.get('/api/coffer/donors/'+contact.id)
   assert.equal(history.gifts.length,1)
   assert.deepEqual([history.gifts[0].amount_cents,history.gifts[0].fund,history.gifts[0].source],[5000,giftFund,'stripe'])
   return (await h.get('/api/coffer/letters/'+history.letters[0].batch_id)).letters[0]
  }
  const letter = await receipt()
  assert.deepEqual([letter.amount_cents,letter.template_kind,letter.template_id,letter.template_version],[5000,'form',template.id,2])
  assert.equal(letter.subject,'Library gift v2')
  assert.match(letter.body,/\$50\.00/)
  assert.ok(h.messages.some(m=>m.subject===letter.subject && m.text.includes(giftFund)))
  await h.command('letterTemplate.save',{templateId:template.id,version:2,name:'Library donor receipt',subject:'Library gift v3',body:receiptBody})
  assert.equal((await h.request('/giving/thanks?session_id='+session.id,{as:''})).status,200)
  assert.equal((await receipt()).template_version,2)
  assert.equal(h.messages.filter(m=>m.subject===letter.subject).length,1)

  await h.api('/api/coffer/payments/sync',{payoutId:'po_form'})
  const fees = await h.get('/api/coffer/payments/fees?payoutId=po_form')
  const totals = {gross_cents:5000,fee_cents:179,net_cents:4821}
  assert.deepEqual(fees.totals,totals)
  assert.deepEqual(fees.byForm,[{id:formId,name,...totals}])
  assert.deepEqual(fees.byFund,[{id:giftFund,name:giftFund,...totals}])
  assert.deepEqual(fees.byCampaign,[{id:null,name:'No campaign',...totals}])
  assert.equal(fees.payouts[0].difference_cents,0)
  assert.deepEqual((await h.get('/api/coffer/giving/campaigns')).campaigns,[])
  const dashboard = '/api/coffer/reports/dashboard'
  const report = await h.get(dashboard)
  assert.equal(report.dimensions.form.find(row=>row.key===formId).currentCents,5000)
  const {entries} = await h.get(dashboard+'/entries?dimension=form&key='+formId)
  assert.deepEqual(entries.map(row=>[row.gift_id,row.fund,row.form_id,row.campaign_id,row.amount_cents]),[[letter.gift_id,giftFund,formId,null,5000]])
  const backup = await archive(h,{maxParts:16})
  await run(async restored=>{
   await restore(restored,backup)
   assert.equal((await restored.request(path,{as:''})).status,200)
   assert.deepEqual((await restored.get(dashboard+'/entries?dimension=form&key='+formId)).entries,entries)
   assert.equal((await restored.get('/api/coffer/letters/'+letter.batch_id)).letters[0].template_version,2)
  })
 },{bindings:{STRIPE_SECRET_KEY:'synthetic-coffer-standalone-stripe',STRIPE_WEBHOOK_SECRET:webhookSecret},outbound:edge.outbound})
}
