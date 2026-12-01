import test from 'node:test'
import assert from 'node:assert/strict'
import {createHmac} from 'node:crypto'
import {archive,run} from './harness.mjs'
import {withBrowserWorker} from './browser-worker.mjs'

const email='staff@example.test'
const settingsPath='/auth/settings/authenticator'
const instant=new Date(Math.floor(Date.now()/900000)*900000)
const at=seconds=>({'x-test-now':new Date(instant.getTime()+seconds*1000).toISOString()})
const enrollmentTime=610, signInTime=640, concurrentTime=670

// Generate app codes independently of the Worker implementation.
function appCode(setupKey,seconds){
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
 const bits=Array.from(setupKey,char=>alphabet.indexOf(char).toString(2).padStart(5,'0')).join('')
 const secret=Buffer.from(bits.match(/.{8}/g).map(byte=>parseInt(byte,2)))
 const counter=Buffer.alloc(8)
 counter.writeBigUInt64BE(BigInt(Math.floor((instant.getTime()+seconds*1000)/30000)))
 const mac=createHmac('sha1',secret).update(counter).digest()
 return String((mac.readUInt32BE(mac.at(-1)&15)&0x7fffffff)%1000000).padStart(6,'0')
}
const wrongCode=(key,seconds)=>{
 const valid=new Set([-30,0,30].map(offset=>appCode(key,seconds+offset)))
 return ['000000','000001','000002','000003'].find(code=>!valid.has(code))
}
async function assertNotEnrolled(h,options,message){
 const state=await h.get(settingsPath,options)
 assert.ok(state.enabled===false&&!Object.hasOwn(state,'setupKey'),message)
}
function mailLink(message){
 const link=message.text.match(/https?:\/\/[^\s<>]+\/auth\/confirm\?token=[^\s<>]+/)
 assert.ok(link,'The mail edge received a sign-in link')
 return new URL(link[0])
}

test('TEAM-002: staff enroll and only a fresh authenticator code opens Coffer after an email link',async()=>{
 await run(async h=>{
  const staff=await h.person(email)
  const guest={as:'',headers:at(10)}
  assert.equal((await h.request(settingsPath,guest)).status,401)
  assert.equal((await h.request(settingsPath+'/start',{...guest,method:'POST',body:{}})).status,401)
  assert.equal((await h.request(settingsPath,{...guest,method:'POST',body:{code:'123456'}})).status,401)
  assert.equal((await h.request(settingsPath+'/start',{as:staff.cookie,method:'POST',body:{},headers:{...at(10),origin:'https://other.example.test'}})).status,403)

  await withBrowserWorker(h,async(context,origin)=>{
   // Age the invitation session past the existing ten-minute freshness window.
   await context.setExtraHTTPHeaders(at(enrollmentTime))
   // Replace the harness owner cookie with the member's real invitation session.
   const [cookie]=await context.cookies()
   await context.addCookies([{...cookie,value:staff.cookie.slice(staff.cookie.indexOf('=')+1)}])
   const page=await context.newPage()
   await page.goto(origin+'/app/more')
   await page.getByRole('link',{name:/Account security/}).click()
   await page.getByRole('button',{name:'Set up authenticator'}).click()
   await page.getByRole('alert').filter({hasText:'Confirm your identity by email'}).waitFor()
   await assertNotEnrolled(h,{as:staff.cookie,headers:at(enrollmentTime)},'A stale session cannot generate a setup key')
   const beforeConfirmation=h.messages.length
   await page.getByRole('button',{name:'Email a confirmation link'}).click()
   await page.getByRole('status').filter({hasText:'A confirmation link is on its way'}).waitFor()
   assert.equal(h.messages.length,beforeConfirmation+1)
   const confirmation=mailLink(h.messages.at(-1))
   await page.goto(origin+confirmation.pathname+confirmation.search)
   await page.getByRole('button',{name:'Confirm',exact:true}).click()
   await page.waitForURL(origin+settingsPath)
   await page.getByRole('button',{name:'Set up authenticator'}).click()
   const setupKey=await page.locator('code[aria-label="Setup key"]').innerText()
   assert.ok(/^[A-Z2-7]{32}$/.test(setupKey),'A standard Base32 setup key is shown')
   await assertNotEnrolled(h,{headers:at(enrollmentTime)},'Another account cannot read pending enrollment')
   await page.getByLabel('Authenticator code').fill(wrongCode(setupKey,enrollmentTime))
   await page.getByRole('button',{name:'Enable authenticator'}).click()
   await page.getByRole('alert').filter({hasText:'That code did not work'}).waitFor()
   await page.getByLabel('Authenticator code').fill(appCode(setupKey,enrollmentTime))
   await page.getByRole('button',{name:'Enable authenticator'}).click()
   await page.getByRole('status').filter({hasText:'Authenticator codes are on'}).waitFor()
   assert.equal(await page.locator('code[aria-label="Setup key"]').count(),0)
   await assertNotEnrolled(h,{headers:at(enrollmentTime)},'Enrollment is per account')
   const audit=await h.get('/api/coffer/audit?action=auth.settings.authenticator&person='+encodeURIComponent(staff.id))
   assert.equal(audit.rows.length,1,'Only successful enrollment is audited as a settings change')
   assert.equal(audit.rows[0].subject_id,staff.id)
   assert.ok(!JSON.stringify(audit.rows[0]).includes(setupKey),'The audit event does not expose the setup key')
   const browserCookie=async()=>{
    const session=(await context.cookies()).find(value=>value.name===cookie.name)
    return session ? session.name+'='+session.value : ''
   }
   async function signOut(){
    const response=await h.request('/auth/signout',{as:await browserCookie(),method:'POST',body:{}})
    assert.equal(response.status,204)
    await context.clearCookies()
   }
   await signOut()
   await context.setExtraHTTPHeaders(at(signInTime))

   async function requestLink(){
    const count=h.messages.length
    await page.goto(origin+'/signin?returnTo=%2Fapp%2Fdonors')
    await page.getByLabel('Email',{exact:true}).fill(email)
    await page.getByRole('button',{name:'Email a sign-in link'}).click()
    await page.getByRole('status').filter({hasText:'a sign-in link is on its way'}).waitFor()
    assert.equal(h.messages.length,count+1)
    return mailLink(h.messages.at(-1))
   }
   async function openLink(link) {
    await page.goto(origin+link.pathname+link.search)
    await page.getByRole('button',{name:'Confirm',exact:true}).click()
    await page.getByRole('heading',{name:'Enter your authenticator code'}).waitFor()
   }
   async function protectedRoutesRefuse() {
    for(const path of ['/auth/session','/api/coffer/donors']){
     assert.equal((await h.request(path,{as:await browserCookie(),headers:at(signInTime)})).status,401,path)
    }
    const probe=await context.newPage()
    try {
     await probe.goto(origin+'/app/donors')
     await probe.getByRole('heading',{name:'Sign in to Coffer'}).waitFor()
    } finally { await probe.close() }
   }
   async function submit(code){
    await page.getByLabel('Authenticator code').fill(code)
    await page.getByRole('button',{name:'Sign in',exact:true}).click()
   }

   const link=await requestLink()
   await openLink(link)
   await protectedRoutesRefuse()
   await submit(wrongCode(setupKey,signInTime))
   await page.getByRole('alert').filter({hasText:'That code did not work'}).waitFor()
   await protectedRoutesRefuse()
   const fresh=appCode(setupKey,signInTime)
   await submit(fresh)
   await page.waitForURL(origin+'/app/donors')
   await page.getByRole('heading',{name:'Donors',exact:true}).waitFor()
   const signedIn={as:await browserCookie(),headers:at(signInTime)}
   assert.equal((await h.request('/api/coffer/donors',signedIn)).status,200)
   assert.equal((await h.get('/auth/session',signedIn)).operator.id,staff.id)

   await signOut()
   await openLink(await requestLink())
   await submit(fresh)
   await page.getByRole('alert').filter({hasText:'That code did not work'}).waitFor()
   await protectedRoutesRefuse()

   const raceMailStart=h.messages.length
   await Promise.all([1,2].map(async()=>{
    const response=await h.request('/auth/magic-link',{as:'',headers:at(concurrentTime),method:'POST',body:{email}})
    assert.equal(response.status,202)
   }))
   assert.equal(h.messages.length,raceMailStart+2)
   const code=appCode(setupKey,concurrentTime)
   const responses=await Promise.all(h.messages.slice(raceMailStart).map(message=>h.request('/auth/confirm',{
    as:'',headers:at(concurrentTime),method:'POST',body:{token:mailLink(message).searchParams.get('token'),code},
   })))
   assert.deepEqual(responses.map(response=>response.status).sort(),[303,400],'Two email links cannot spend the same code')
   assert.equal(responses.filter(response=>response.headers.has('set-cookie')).length,1)
  })
  const [manifest]=await archive(h)
  assert.ok(manifest.tables.every(table=>table.name!=='oa_authenticators'),'The product archive excludes authenticator credentials')
 },{entry:'tests/advancing-clock-worker.ts',bindings:{COFFER_TEST_NOW:instant.toISOString()}})
})
