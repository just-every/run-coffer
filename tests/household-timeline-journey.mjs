import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {withBrowserWorker} from './browser-worker.mjs'
import {donor,run} from './harness.mjs'

const privateNote = 'Confidential discussion with Ada'
const departingPrivateNote = 'Confidential discussion with Ben'
const departingCall = 'Ben asked for the spring schedule'
const departingNote = 'Ben prefers a mailed update'
const outsideCall = 'Unrelated constituent call'
const propertyDescription = 'Donated laptop, corrected description'

export async function householdTimelineJourney() {
 await run(async h=>{
  const household = 'Rivera household'
  const ada = await donor(h,'Ada Rivera',{household})
  const ben = await donor(h,'Ben Rivera')
  const sponsor = await donor(h,'Community Giving Fund',{constituentKind:'organization'})
  const member = await h.person('timeline-entry@example.test')
  const admin = await h.person('timeline-admin@example.test','admin')
  const gift = (donorId,receivedOn,amount,fund) =>
   h.command('gift.record',{donorId,receivedOn,amount,fund,goods:'none',method:'check'})
  const log = (donorId,kind,occurredOn,notes,extra={}) =>
   h.command('interaction.record',{donorId,kind,occurredOn,notes,...extra})

  const shared = await gift(ada.id,'2025-02-01','400','Shared winter gift')
  const separate = await gift(ada.id,'2025-02-01','400','Separate winter gift')
  await h.command('tribute.record',{giftId:separate.id,kind:'honor',honoree:'Ben Rivera',donorId:ben.id,notificationDonorId:ada.id})
  await h.command('softCredit.record',{giftId:shared.id,donorId:ben.id,amount:'400'})
  const daf = await gift(sponsor.id,'2025-01-01','250','Sponsor ledger gift')
  await h.command('softCredit.record',{giftId:daf.id,donorId:ada.id,amount:'250'})
  await h.command('softCredit.record',{giftId:daf.id,donorId:ben.id,amount:'150'})
  const tribute = await gift(sponsor.id,'2025-03-01','60','Tribute ledger gift')
  await h.command('tribute.record',{giftId:tribute.id,kind:'memory',honoree:'Ada Rivera',donorId:ada.id,notificationDonorId:ada.id})
  const property = {donorId:ada.id,description:'Donated laptop',quantity:'1',statedValue:'850',receivedOn:'2025-01-15',goods:'none'}
  const laptop = await h.command('inKind.save',property)
  await h.command('inKind.save',{...property,inKindId:laptop.id,version:laptop.version,description:propertyDescription,correctionReason:'Corrected the description'})
  const bookDrive = await gift(ben.id,'2025-04-01','75','Ben’s book drive')
  const call = await log(ben.id,'call','2025-05-03',departingCall)
  await h.command('gift.acknowledge',{giftId:bookDrive.id,version:0,acknowledgedOn:'2025-05-03',method:'phone call',interactionId:call.id})
  await log(ben.id,'note','2025-05-02',departingNote)
  await log(ada.id,'note','2025-05-01',privateNote,{confidential:true})
  await log(ben.id,'note','2025-05-04',departingPrivateNote,{confidential:true})
  await log(sponsor.id,'call','2025-06-01',outsideCall)

  const {donor:joining} = await h.get('/api/coffer/donors/'+ben.id)
  await h.command('donor.update',{donorId:ben.id,version:joining.version,name:joining.name,email:joining.email,household})

  const route = '/app/donors/'+ada.id
  async function timeline(as) {
   const response = await h.request(route,{as})
   assert.equal(response.status,200)
   const html = await response.text()
   const section = html.match(/<section id="household-timeline"[^>]*>([\s\S]*?)<\/section>/)
   assert.ok(section,'The native donor page has a combined timeline')
   assert.ok(!section[1].includes(outsideCall))
   return section[1]
  }

  const initial = await timeline(h.owner)
  assert.match(initial,new RegExp(privateNote))
  assert.match(initial,new RegExp(departingNote))
  assert.ok(initial.includes(departingPrivateNote))
  assert.equal(initial.split('Shared winter gift').length,2)
  assert.equal(initial.split(departingCall).length,2,'A thank-you call appears once, on its occurrence date')
  assert.equal(initial.split('Donated laptop').length,2,'Corrected property appears once')
  assert.ok(initial.includes(propertyDescription))
  assert.ok(initial.indexOf(departingCall)<initial.indexOf('Shared winter gift'))
  assert.ok(initial.indexOf('Shared winter gift')<initial.indexOf(propertyDescription))
  assert.ok((await timeline(admin.cookie)).includes(departingPrivateNote))
  const restricted = await timeline(member.cookie)
  assert.match(restricted,new RegExp(departingNote))
  for(const note of [privateNote,departingPrivateNote])assert.ok(!restricted.includes(note))

  if(process.env.COFFER_TIMELINE_BROWSER) {
   await householdTimelineBrowser(h,{ben,member,route},process.env.COFFER_TIMELINE_BROWSER)
  }else{
   const {donor:current} = await h.get('/api/coffer/donors/'+ben.id)
   const {household:record} = await h.get('/api/coffer/households/'+current.household_id)
   await h.command('donor.update',{donorId:ben.id,version:current.version,name:current.name,email:current.email,household:'',householdVersion:record.version})
  }

  const after = await timeline(h.owner)
  for(const removed of [departingCall,departingNote,departingPrivateNote,'Ben Rivera','Ben’s book drive'])assert.ok(!after.includes(removed),removed)
  assert.match(after,/Shared winter gift/)
  assert.match(after,/Separate winter gift/)
  assert.match(after,/In honor · Family contact /)
  assert.match(after,/Soft credit/)
  assert.match(after,/Confidential discussion with Ada/)
  assert.match((await h.get('/api/coffer/donors/'+ben.id)).depth.interactions[0].notes,new RegExp(departingCall))
 })
}

async function householdTimelineBrowser(h,{ben,member,route},directory) {
 await mkdir(directory,{recursive:true})
 await withBrowserWorker(h,async(context,origin)=>{
  const page = await context.newPage()
  const section = page.getByRole('region',{name:'Combined household timeline'})
  const rows = section.locator('ol > li')
  const kindOrder = () => rows.evaluateAll(items=>items.map(item=>item.dataset.timelineKind))
  const widthFits = () => page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)
  for(const width of [1440,390]){
   await page.setViewportSize({width,height:1000})
   await page.goto(origin+route+'#household-timeline')
   await section.getByRole('heading',{name:'Combined household timeline'}).waitFor()
   assert.deepEqual(await kindOrder(),['note','call','note','note','gift','tribute','gift','gift','gift','soft-credit'])
   await rows.nth(1).getByRole('link',{name:'Ben Rivera',exact:true}).waitFor()
   await rows.nth(3).getByRole('link',{name:'Ada Rivera',exact:true}).waitFor()
   assert.match(await rows.nth(5).textContent(),/Honoree Ada Rivera · Family contact Ada Rivera/)
   const shared = rows.filter({hasText:'Shared winter gift'})
   assert.equal(await shared.count(),1)
   assert.deepEqual(await shared.getByRole('link').allTextContents(),['Ada Rivera','Ben Rivera'])
   await rows.nth(6).getByText('Separate winter gift',{exact:false}).waitFor()
   await rows.nth(7).getByText('Shared winter gift',{exact:false}).waitFor()
   await rows.nth(8).getByText(propertyDescription,{exact:false}).waitFor()
   assert.equal(await section.getByText(departingCall,{exact:true}).count(),1)
   assert.deepEqual(await rows.last().getByRole('link').allTextContents(),['Ada Rivera','Ben Rivera'])
   assert.equal(await section.getByText(outsideCall).count(),0)
   assert.ok(await widthFits())
   await section.screenshot({path:directory+'/DONOR-004-household-'+width+'.png'})
  }

  const ownerCookies = await context.cookies()
  const memberCookies = member.cookie.split('; ').map(value=>{
   const at=value.indexOf('=')
   return {name:value.slice(0,at),value:value.slice(at+1),domain:'127.0.0.1',path:'/',httpOnly:true,secure:true,sameSite:'Lax'}
  })
  await context.clearCookies()
  await context.addCookies(memberCookies)
  await page.reload()
  await section.getByText(departingNote,{exact:true}).waitFor()
  for(const note of [privateNote,departingPrivateNote])assert.equal(await section.getByText(note,{exact:true}).count(),0)
  assert.deepEqual(await kindOrder(),['call','note','gift','tribute','gift','gift','gift','soft-credit'])

  await context.clearCookies()
  await context.addCookies(ownerCookies)
  await page.reload()
  await section.locator('a[href="/app/donors/'+ben.id+'"]').first().click()
  const edit = page.locator('details.edit').filter({has:page.getByText('Edit contact details',{exact:true})})
  await edit.getByText('Edit contact details',{exact:true}).click()
  await edit.getByLabel('Household (optional)',{exact:true}).fill('')
  await edit.getByRole('button',{name:'Save details',exact:true}).click()
  await page.getByText('No household. Use contact details to create or join one.',{exact:false}).waitFor()
  await page.goto(origin+route+'#household-timeline')
  await section.getByText(privateNote,{exact:true}).waitFor()
  assert.deepEqual(await kindOrder(),['note','tribute','gift','gift','gift','soft-credit'])
  assert.equal(await section.getByRole('link',{name:'Ben Rivera',exact:true}).count(),0)
  assert.ok(!(await section.textContent()).includes('Ben Rivera'))
  assert.deepEqual(await rows.filter({hasText:'Shared winter gift'}).getByRole('link').allTextContents(),['Ada Rivera'])
  await page.close()
 })
}
