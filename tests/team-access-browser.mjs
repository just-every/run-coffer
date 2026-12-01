import assert from 'node:assert/strict'
import {mkdir} from 'node:fs/promises'
import {withBrowserWorker} from './browser-worker.mjs'

async function signInAs(context,person){
 await context.clearCookies()
 await context.addCookies(person.cookie.split('; ').map(value=>{const at=value.indexOf('=');return {name:value.slice(0,at),value:value.slice(at+1),domain:'127.0.0.1',path:'/',httpOnly:true,secure:true,sameSite:'Lax'}}))
}

export async function teamAccessBrowser(h,{member,donor},directory){
 await mkdir(directory,{recursive:true})
 await withBrowserWorker(h,async(context,origin)=>{
  const page=await context.newPage()
  const shot=async(name)=>{
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' fits 1440')
    assert.deepEqual(await page.locator('button,a,[role=button]').evaluateAll(nodes=>nodes.filter(n=>n.checkVisibility()&&!(n.innerText||'').trim()).map(n=>n.outerHTML)),[],'All changed controls have visible labels')
   for(const width of [1440,390]){
    await page.setViewportSize({width,height:1000})
    await page.screenshot({path:`${directory}/TEAM-001-${name}-${width}.png`,fullPage:true})
   }
   await page.setViewportSize({width:1440,height:1000})
  }
  await page.goto(origin+'/app/settings/team-access')
  const memberCard=page.locator('section.card').filter({has:page.getByRole('heading',{name:'synthetic-coffer-1',exact:true})}).last()
  await memberCard.getByLabel('Coffer access').selectOption('read-only')
  // The form redirects back to the same URL. Finish that navigation before
  // reloading to check persistence, so the reload cannot detach its own page.
  const [saved]=await Promise.all([
   page.waitForNavigation({waitUntil:'load'}),
   memberCard.getByRole('button',{name:'Save member access'}).click(),
  ])
  assert.equal(saved.status(),200,'The native access form returns to its saved settings')
  await page.reload()
  assert.equal(await memberCard.getByLabel('Coffer access').inputValue(),'read-only')
  await shot('assignment')
  await signInAs(context,member)
  await page.goto(origin+'/app/donors/'+donor.id)
  await page.getByRole('heading',{name:donor.name,exact:false}).count()
  await page.getByText('Ordinary timeline fact',{exact:true}).waitFor()
  assert.equal(await page.getByText('Private research fact',{exact:true}).count(),0)
  assert.equal(await page.getByRole('link',{name:'Record gift',exact:true}).count(),0)
  await shot('constituent')
  for(const path of ['gifts','pledges','tasks','opportunities']){
   await page.goto(origin+'/app/'+path)
   await page.getByRole('status').filter({hasText:'Read-only access'}).waitFor()
   assert.ok((await page.locator('main .list li').allTextContents()).some(text=>text.includes(donor.name)),'Seeded '+path+' is visible')
   await shot(path)
  }
  const refused=await page.goto(origin+'/app/settings/team-access')
  assert.equal(refused.status(),403)
  await shot('refusal')
 })
}

export async function fundraiserAccessBrowser(h,{admin,fundraiser,portfolios,target,other,opportunity},directory){
 await withBrowserWorker(h,async(context,origin)=>{
  const page=await context.newPage()
  const shot=async(name)=>{
   for(const width of [1440,390]){
    await page.setViewportSize({width,height:1000})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name+' fits '+width)
    await page.screenshot({path:`${directory}/TEAM-001-fundraiser-${name}-${width}.png`,fullPage:true})
   }
  }
  await signInAs(context,admin)
  assert.equal((await page.goto(origin+'/app/settings/team-access')).status(),200)
  const memberCard=page.locator('section.card').filter({has:page.getByRole('heading',{name:'synthetic-coffer-5',exact:true})}).last()
  await memberCard.getByLabel('Coffer access').selectOption('fundraiser')
  for(const portfolio of portfolios)await memberCard.getByRole('checkbox',{name:portfolio.name,exact:true}).check()
  const [saved]=await Promise.all([page.waitForNavigation(),memberCard.getByRole('button',{name:'Save member access'}).click()])
  assert.equal(saved.status(),200)
  assert.equal(await memberCard.getByLabel('Coffer access').inputValue(),'fundraiser')
  for(const portfolio of portfolios)assert.ok(await memberCard.getByRole('checkbox',{name:portfolio.name,exact:true}).isChecked())
  await shot('assignment')
  await signInAs(context,fundraiser)
  await page.goto(origin+'/app/pipeline')
  await page.getByRole('status').filter({hasText:'Assigned portfolios'}).waitFor()
  assert.equal(await page.locator('main a[href="/app/opportunities/'+opportunity.id+'"]').count(),1)
  assert.equal(await page.getByText(other.name,{exact:true}).count(),0)
  assert.equal(await page.getByRole('link',{name:'Record gift',exact:true}).count(),0)
  await shot('opportunities')
  await page.locator('main a[href="/app/opportunities/'+opportunity.id+'"]').click()
  await page.getByText('Next step: Discuss the library',{exact:true}).waitFor()
  await page.goto(origin+'/app/donors/'+target.id)
  await page.getByText('Ordinary timeline fact',{exact:true}).waitFor()
  assert.equal(await page.getByText('Private research fact',{exact:true}).count(),0)
  await page.getByText('Log a call',{exact:true}).click()
  await page.getByLabel('Call or meeting notes').fill('Call saved from the fundraiser page')
  await Promise.all([page.waitForNavigation(),page.getByRole('button',{name:'Save call'}).click()])
  await page.locator('#timeline').getByText('Call saved from the fundraiser page',{exact:true}).waitFor()
  await shot('call')
  assert.equal((await page.goto(origin+'/app/donors/'+other.id)).status(),404)
  assert.equal(await page.getByText(other.name,{exact:true}).count(),0)
 })
}
