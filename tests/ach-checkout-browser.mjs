import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {expect} from '@playwright/test'
import {withBrowserWorker} from './browser-worker.mjs'

export async function achLiveFeedBrowser(h, { bankDonor, settle, checkSettlement, replay, returnPayment }) {
 const path = '/app/gifts/live'
 const signedOut = await h.request(path+'?snapshot=1',{as:''})
 assert.equal(signedOut.status,303)
 assert.match(signedOut.headers.get('location'), /^\/signin\?/)
 const member = await h.person('appeal-night@example.test')
 const staff = {as:member.cookie}
 assert.equal((await h.request(path+'?snapshot=1',staff)).status,200)
 await h.command('team.access',{operatorId:member.id,operatorVersion:member.session.operator.version,version:0,readOnly:'1'})
 for(const url of [path,path+'?snapshot=1'])assert.equal((await h.request(url,staff)).status,403)
 await withBrowserWorker(h, async (context, origin) => {
  const page = await context.newPage()
  await page.goto(origin+'/app/gifts')
  await page.getByRole('link',{name:'Live gift feed'}).click()
  await page.getByRole('button',{name:'Pause live updates'}).waitFor()
  const total = page.locator('#live-gifts-total')
  const bank = page.getByRole('row').filter({hasText:bankDonor})
  let navigations = 0
  page.on('framenavigated',frame => { if(frame === page.mainFrame()) navigations++ })
  await expect(bank).toContainText('Bank payment pending')
  await expect(bank).toContainText('$103.30')
  await expect(bank).toContainText('No receipt')
  await expect(total).toHaveText('$0.00 received across 0 gifts')

  const checkDonor = await h.command('donor.create',{name:'Appeal Night Check'})
  const { timezone } = await h.get('/api/coffer/settings')
  const receivedOn = new Intl.DateTimeFormat('en-CA',{timeZone:timezone}).format(new Date())
  const check = await h.command('gift.record',{donorId:checkDonor.id,amount:'250.00',method:'check',reference:'4471',receivedOn,goods:'none'})
  const checkRow = page.getByRole('row').filter({hasText:'Appeal Night Check'})
  await expect(checkRow).toContainText('Check · 4471',{timeout:15000})
  await expect(checkRow).toContainText('Letter due')
  await expect(total).toHaveText('$250.00 received across 1 gift')
  await h.command('gift.acknowledge',{giftId:check.id,version:0,acknowledgedOn:receivedOn,method:'handwritten note',notes:'Thanked for the appeal gift.'})
  await expect(checkRow).toContainText('Acknowledged',{timeout:15000})
  await expect(bank).toContainText('Bank payment pending')
  await expect(total).toHaveText('$250.00 received across 1 gift')

  await settle()
  await expect(bank).toContainText('Bank payment settled',{timeout:15000})
  await expect(bank.getByRole('link',{name:'Linked letter'})).toBeVisible({timeout:15000})
  await expect(total).toHaveText('$353.30 received across 2 gifts')
  await checkSettlement()
  await replay()
  await page.waitForResponse(response => response.url()===origin+path+'?snapshot=1' && response.ok())
  await expect(bank).toHaveCount(1)
  await expect(total).toHaveText('$353.30 received across 2 gifts')
  await page.setViewportSize({width:390,height:844})
  await returnPayment()
  await expect(bank).toContainText('Bank payment returned',{timeout:15000})
  await expect(bank.getByRole('link',{name:'Receipt voided'})).toBeVisible()
  await expect(bank.getByRole('cell',{name:'$0.00 (originally $103.30)'})).toBeVisible()
  await expect(total).toHaveText('$250.00 received across 1 gift')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.getByRole('button',{name:'Pause live updates'}).click()
  await expect(page.getByRole('status')).toHaveText('Live updates paused.')
  await context.clearCookies()
  await page.getByRole('button',{name:'Resume live updates'}).click()
  await expect(page.getByRole('status')).toHaveText('Access changed. Reload the page to continue.')
  await expect(bank).toHaveCount(0)
  await expect(total).toBeEmpty()
  assert.equal(navigations,0,'The feed updated without reloading or navigating')
 })
}

export async function achBrowser(h,edge,item,{campaign,known,stage,input}){
 const directory=process.env.COFFER_ACH_BROWSER??'.cache/ach-checkout'
 await mkdir(directory,{recursive:true})
 await withBrowserWorker(h,async(context,origin)=>{
  const page=await context.newPage();page.setDefaultTimeout(15000)
  await context.route('https://checkout.stripe.com/**',route=>route.fulfill({contentType:'text/plain',body:'Synthetic provider boundary'}))
  const widths=process.env.COFFER_ACH_PROOF==='1'?[1440,390]:[1440]
  const capture=async name=>{
   for(const width of widths){
    await page.setViewportSize({width,height:1000})
    await page.evaluate(async()=>{
     await document.fonts.ready
     for(let y=0;y<document.documentElement.scrollHeight;y+=innerHeight){scrollTo(0,y);await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))}
     scrollTo(0,0)
     await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    })
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' fits '+width)
    await page.screenshot({path:`${directory}/ACH-${name}-${width}.png`,fullPage:true,timeout:60000})
   }
   await page.setViewportSize({width:1440,height:1000})
  }
  if(stage==='pending'){
   await page.goto(origin+'/give/'+campaign.slug)
   await page.getByLabel('Payment method',{exact:true}).selectOption('us_bank_account')
   await page.locator('[name=requestId]').evaluate((element,value)=>element.value=value,input.requestId)
   await page.getByLabel('Full name',{exact:true}).fill(input.name)
   await page.getByLabel('Email address',{exact:true}).fill(input.email)
   await page.locator('[name=amount]').fill('100.00');await page.locator('[name=feeCover]').check()
   await page.locator('[name=wallOptIn]').check();await page.locator('[name=recognitionName]').fill(input.recognitionName)
   await page.locator('[name="cf-turnstile-response"]').waitFor({state:'attached'})
   assert.match(await page.locator('#fee-cover-total').textContent(),/103\.30/)
   assert.equal(await page.locator('input[name*=account],input[name*=routing],input[name*=card]').count(),0)
   await capture('form')
   const before=edge.state.sessions.size
   await page.getByRole('button',{name:'Continue to secure checkout'}).click()
   await page.waitForURL('https://checkout.stripe.com/**');assert.ok(page.url().includes(item.session.id))
   assert.equal(edge.state.sessions.size,before,'Browser retries reuse the frozen checkout')
  }
  await page.goto(origin+'/giving/thanks?session_id='+item.session.id)
  await page.getByRole('heading',{name:stage==='pending'?'Payment is still processing':stage==='settled'?'Thank you for your gift':'Bank payment returned',exact:true}).waitFor()
  await capture(stage)
  if(stage==='settled'){
   await page.goto(origin+'/app/donors/'+known.id)
   assert.match(await page.locator('body').innerText(),/bank transfer/i)
   await capture('bank-gift')
  }
  if(stage==='returned'){
   await page.goto(origin+'/app/calls')
   assert.match(await page.locator('body').innerText(),/R01/)
   await capture('return-task')
  }
 })
}
