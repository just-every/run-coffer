import assert from 'node:assert/strict'
import {chromium} from '@playwright/test'
import {mkdir,readFile} from 'node:fs/promises'
import {join} from 'node:path'

// A development lead's first week, through the real pages: review the letter
// wording, move a year of Stripe gifts in, record consent, send letters and an
// appeal, hand an agent a key and erase a donor on request.
export async function browserJourney(openUrl,{directory='.cache/browser',fixtures='tests/fixtures/stripe'}={}) {
 await mkdir(directory,{recursive:true})
 const browser=await chromium.launch({headless:true,args:['--use-mock-keychain','--password-store=basic']})
 let stage='open app'
 try {
  const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true})
  const page=await context.newPage()
  const {origin}=new URL(openUrl)
  assert.equal((await context.request.get(origin+'/auth/session')).status(),401)
  assert.equal((await context.request.get(origin+'/auth/dev/enter?as=owner',{maxRedirects:0})).status(),404)
  assert.equal((await context.request.post(origin+'/__dev/key',{data:{key:'invalid'}})).status(),404)
  const exchanges=[]
  page.on('response',response=>{
   const path=new URL(response.url()).pathname
   if(path==='/__dev/key'||path==='/auth/dev/enter')exchanges.push([path,response.status()])
  })
  await page.goto(openUrl)
  await page.waitForURL(url=>['/setup','/app'].includes(url.pathname))
  if(new URL(page.url()).pathname==='/setup') {await page.getByRole('checkbox').check();await page.getByRole('button',{name:'Finish setup'}).click()}
  await page.waitForURL('**/app')
  assert.ok(exchanges.some(([path,code])=>path==='/__dev/key'&&code===204))
  assert.ok(exchanges.some(([path,code])=>path==='/auth/dev/enter'&&code===303))
  const session=await context.request.get(origin+'/auth/session')
  assert.equal(session.status(),200)
  const {operator}=await session.json()
  assert.equal(operator.role,'owner')
  assert.equal(operator.status,'active')
  console.log('Native Open admitted the active owner and refused anonymous and invalid entry.')
  const shot=async name=>{
   stage=name
   for(const width of [1440,390]) {
    await page.setViewportSize({width,height:1000})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),`${name} fits ${width}px`)
    await page.screenshot({path:join(directory,`${name}-${width}.png`),fullPage:true,...(name==='13-agent-key'?{mask:[page.locator('pre')]}:{})})
   }
   await page.setViewportSize({width:1440,height:1000})
  }
  const click=async name=>{await page.getByRole('button',{name,exact:true}).click();await page.waitForLoadState('domcontentloaded')}
  const go=async label=>{await page.getByRole('navigation',{name:'Main'}).getByRole('link',{name:label}).click();await page.waitForLoadState('domcontentloaded')}
  await shot('01-today')

  stage='settings'
  await go('More');await page.getByRole('link',{name:/Letter settings/}).click()
  await page.getByLabel('Organization name',{exact:true}).fill('Riverbend Literacy Project')
  await page.getByLabel('EIN',{exact:true}).fill('12-3456789')
  await click('Save settings');await page.getByText('Settings saved.').waitFor();await shot('02-settings')

  stage='move in'
  await go('More');await page.getByRole('link',{name:/Move in from Stripe/}).click()
  await page.getByText('Advanced: upload saved Stripe JSON',{exact:true}).click()
  await page.getByLabel('Customer pages (.json)',{exact:true}).setInputFiles(join(fixtures,'customers.json'))
  await page.getByLabel('Charge pages (.json)',{exact:true}).setInputFiles([join(fixtures,'charges-2025-q4.json'),join(fixtures,'charges-2026.json')])
  await page.locator('form[action="/app/move-in/preview"]').getByLabel(/These payments were donations/).check()
  await click('Preview saved files')
  const review=page.locator('section').filter({has:page.getByRole('heading',{name:'Gifts to add',exact:true})})
  await review.waitFor()
  // Saved uploads retain the fully refunded charge as a zero-net gift. The
  // fixture has 16 matched USD gifts, including that charge, and eight Stripe customers.
  assert.equal(await review.locator('tbody tr').count(),16)
  const donorReview=page.locator('section').filter({has:page.getByRole('heading',{name:'Donors to add',exact:true})})
  const donorList=donorReview.getByRole('list')
  assert.equal(await donorReview.getByText('Review 8 donors',{exact:true}).count(),1)
  assert.equal(await donorList.count(),1)
  assert.equal(await donorList.getByRole('listitem').count(),8)
  assert.equal(await donorList.getByText('Maya Okafor',{exact:true}).count(),2)
  const cents=value=>Math.round(Number(value.replace(/[$,]/g,''))*100)
  const netCells=await review.locator('tbody tr td:nth-child(5)').allTextContents()
  assert.equal(netCells.reduce((total,value)=>total+cents(value),0),1387500)
  const refunded=review.locator('tbody tr').filter({hasText:'ch_3RbLpCharge0013'})
  assert.deepEqual((await refunded.locator('td').allTextContents()).slice(2,5).map(cents),[20000,20000,0])
  const partial=review.locator('tbody tr').filter({hasText:'ch_3RbLpCharge0014'})
  assert.deepEqual((await partial.locator('td').allTextContents()).slice(2,5).map(cents),[60000,10000,50000])
  await shot('03-move-in-preview')
  await page.getByLabel('I approve adding exactly these donors, gifts and monthly plans.',{exact:true}).check()
  await click('Apply the move-in');await page.getByText('Applied').first().waitFor();await shot('04-move-in-journal')
  const jobId=new URL(page.url()).searchParams.get('id')
  assert.ok(jobId,'Applying the reviewed import opens its journal')
  const journalResponse=await context.request.get(new URL(`/api/coffer/imports/journal?id=${encodeURIComponent(jobId)}`,page.url()).href)
  assert.equal(journalResponse.status(),200)
  const journal=await journalResponse.json()
  assert.equal(journal.job.state,'completed')
  assert.deepEqual(journal.totals,{expectedCount:16,expectedCents:1387500,actualCount:16,actualCents:1387500,matches:true})
  const {data:customers}=JSON.parse(await readFile(join(fixtures,'customers.json'),'utf8'))
  const donors=journal.plan.entries.flatMap(entry=>entry.effects).filter(effect=>effect.targetKind==='donor').map(effect=>effect.value)
  assert.deepEqual(donors.map(donor=>donor.sourceRef).sort(),customers.map(customer=>customer.id).sort())
  assert.equal(new Set(donors.map(donor=>donor.id)).size,8)

  stage='consent'
  await go('Donors');await page.getByRole('heading',{name:'8 donors',exact:true}).waitFor()
  // The two Mayas share a name and email; select the original customer by native donor ID.
  const maya=donors.find(donor=>donor.sourceRef==='cus_RbLp0001')
  await page.getByLabel('Select Maya Okafor',{exact:true}).and(page.locator(`input[value="${maya.id}"]`)).check()
  for(const name of ['Daniel Reyes','Priya Shah'])await page.getByLabel(`Select ${name}`,{exact:true}).check()
  await page.getByLabel('Evidence',{exact:true}).fill('Ticked “Keep me posted by email” on the 2026 gala RSVP card (office file)')
  await click('Record consent');await page.getByText('Consent recorded for 3 donors.').waitFor();await shot('05-donors')

  stage='donor history'
  await page.getByRole('link',{name:'Priya Shah'}).click();await page.waitForLoadState('domcontentloaded')
  await page.getByLabel('Amount (USD)',{exact:true}).first().fill('500')
  await page.getByLabel('Check number or reference',{exact:true}).fill('Check 1042')
  await page.getByLabel('No goods or services',{exact:true}).first().check()
  await click('Record gift');await page.getByRole('cell',{name:'$500.00'}).first().waitFor();await shot('06-donor-history')

  stage='letters'
  await go('Letters');await shot('07-letters-due')
  await page.getByRole('button',{name:/^Prepare \d+ letters$/}).click();await page.waitForLoadState('domcontentloaded')
  await page.getByText('Waiting for approval').first().waitFor();await shot('08-letters-prepared')
  await click('Approve these letters');await click('Export letters (CSV)')
  const download=page.waitForEvent('download');await page.getByRole('link',{name:'Download letters (CSV)'}).click()
  assert.match((await download).suggestedFilename(),/^coffer-letters-.*\.csv$/)
  await click('Record all letters as printed');await page.getByText(/Printed /).first().waitFor();await shot('09-letters-printed')

  stage='appeal'
  await go('Appeals');await page.getByLabel('Appeal name',{exact:true}).fill('Fall 2026 reading appeal')
  await click('Prepare audience');await page.getByText('3 recipients').first().waitFor();await shot('10-appeal-prepared')
  await click('Approve this audience');await click('Export audience');await click('Record as sent')
  await page.getByText(/^Sent on/).waitFor();await shot('11-appeal-sent')

  stage='data and access'
  await go('More');await page.getByRole('link',{name:/Data & access/}).click();await shot('12-data-access')
  await page.getByLabel('What the agent is for',{exact:true}).fill('Weekly letters assistant');await click('Create key')
  await page.getByText('It will not be shown again').waitFor();await shot('13-agent-key')

  stage='erase'
  await go('Donors');await page.getByRole('link',{name:'Samuel Ortiz'}).click();await page.waitForLoadState('domcontentloaded')
  await page.getByLabel('Type ERASE to confirm',{exact:true}).fill('ERASE');await click('Erase donor')
  await page.getByText(/This donor was erased on/).waitFor();await shot('14-donor-erased')
  console.log('Fresh clone completed donor reconciliation, consent, letters, appeals, access and erasure at 1440 and 390.')
  return {origin:new URL(page.url()).origin}
 } catch(error) {error.message=`Browser journey failed at ${stage}: ${error.message}`;throw error}
 finally{await browser.close()}
}
