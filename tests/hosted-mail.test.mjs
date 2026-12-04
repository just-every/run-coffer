import test from 'node:test'
import assert from 'node:assert/strict'
import { MAIL_PROOF_PATH, MAIL_PROOF_PROTOCOL, mailProofSignature } from '../src/modules/operator-auth/mail-proof.mjs'
import {randomBytes} from 'node:crypto'
import {run,donor,reviewed} from './harness.mjs'
import {ownerSigninDigest} from '../src/modules/operator-auth/owner-signin-grant.mjs'

const relay='https://relay.example.test/send'
const bindings={MAIL_PROVIDER:'rer',MAIL_RELAY_URL:relay,MAIL_API_KEY:'synthetic-coffer-3001',MAIL_FROM:'receipts@example.test',RER_INSTALLATION_ID:'synthetic-coffer-3002',RER_MANAGEMENT_ORIGIN:'https://runeditrun.com'}
async function approved(h) {
 await reviewed(h)
 const d=await donor(h,'Synthetic Mail',{email:'synthetic-coffer-3003@example.test'})
 await h.command('gift.record',{donorId:d.id,amount:'250',receivedOn:'2025-08-10',method:'check',goods:'none'})
 const b=await h.command('ack.prepare');await h.command('ack.approve',{batchId:b.id,version:1})
 return {d,b}
}

test('hosted receipt submission uses the selected provider once and retains its acceptance without claiming delivery',async()=>{
 for(const provider of ['rer','sendgrid','resend','cloudflare']) {
  const messages=[]
  await run(async h=>{
   const {b}=await approved(h)
   const sent=await h.command('ack.send',{batchId:b.id,version:2})
   assert.equal(sent.submitted,1);assert.equal(sent.delivered,0)
   const detail=await h.get('/api/coffer/letters/'+b.id),letter=detail.letters[0]
   assert.equal(letter.delivery_status,'submitted');assert.ok(letter.message_id)
   await h.command('ack.send',{batchId:b.id,version:sent.version})
   const wire=provider==='resend'?h.messages:messages
   assert.equal(wire.length,1)
   assert.ok(JSON.stringify(wire[0]).includes('250.00'))
   if(provider==='rer')assert.equal(wire[0].messageKey,letter.attempt_id)
   if(provider!=='sendgrid') {
    await h.command('ack.checkDelivery',{batchId:b.id,version:sent.version+1},{status:503})
    assert.equal(wire.length,1,'Delivery lookup never sends another provider credential to SendGrid')
   }
  },{bindings:{...bindings,MAIL_PROVIDER:provider,MAIL_ACCOUNT_ID:'0123456789abcdef0123456789abcdef'},outbound:async request=>{
   const url=new URL(request.url),body=await request.json();messages.push(body)
   if(provider==='rer') {assert.equal(request.url,relay);return Response.json({messageId:'<synthetic-coffer-3004@relay.example.test>'},{status:202})}
   if(provider==='sendgrid') {assert.equal(url.hostname,'api.sendgrid.com');return new Response(null,{status:202,headers:{'x-message-id':'synthetic-coffer-3005'}})}
   assert.equal(url.hostname,'api.cloudflare.com')
   return Response.json({success:true,errors:[],result:{message_id:'synthetic-coffer-3006',delivered:[],queued:body.to,permanent_bounces:[]}})
  }})
 }
})

test('Managed receipt refusal and uncertain acceptance never retry or claim delivery',async()=>{
 for(const [response,status] of [[()=>new Response(null,{status:429}),'rejected'],[()=>new Response(null,{status:503}),'uncertain'],[()=>Response.json({},{status:202}),'uncertain']]) {
  let calls=0
  await run(async h=>{
   const {b}=await approved(h)
   const sent=await h.command('ack.send',{batchId:b.id,version:2})
   assert.equal((await h.get('/api/coffer/letters/'+b.id)).letters[0].delivery_status,status)
   await h.command('ack.send',{batchId:b.id,version:sent.version});assert.equal(calls,1)
  },{bindings,outbound:async request=>{assert.equal(request.url,relay);calls++;return response()}})
 }
})

test('Managed pledge reminders retain the due consent checks and submit a durable relay attempt only once',async()=>{
 const messages=[]
 await run(async h=>{
  const {d}=await approved(h)
  await h.command('consent.record',{donorIds:[d.id],channel:'email',status:'granted',method:'paper form',evidence:'synthetic-coffer-3007',capturedOn:'2025-01-01'})
  const due=new Date(Date.now()+86400000).toISOString().slice(0,10)
  const p=await h.command('pledge.create',{donorId:d.id,amount:'100',pledgedOn:'2025-01-01',fund:'Unrestricted',installments:[{dueOn:due,amount:'100'}]})
  assert.equal((await h.command('pledge.remind',{pledgeId:p.id})).submitted,1)
  assert.equal((await h.command('pledge.remind',{pledgeId:p.id})).submitted,0)
  assert.equal(messages.length,1);assert.ok(messages[0].messageKey);assert.match(messages[0].text,/100\.00/)
 },{bindings,outbound:async request=>{assert.equal(request.url,relay);messages.push(await request.json());return Response.json({messageId:'<synthetic-coffer-3008@relay.example.test>'},{status:202})}})
})

test('mail off: no sender or key is needed, receipts are refused as mail_off, and the owner signs in with the link rer signin writes',async()=>{
 let wire=0
 await run(async h=>{
  const {b}=await approved(h)
  const refused=await h.command('ack.send',{batchId:b.id,version:2},{status:503})
  assert.match(refused.error?.message??JSON.stringify(refused),/mail_off/)
  assert.equal(wire,0,'Nothing reaches a mail edge')
  // The sign-in page offers no emailed link while mail is off.
  assert.doesNotMatch(await (await h.request('/signin',{as:''})).text(),/Email me|Send (me )?a (sign-in )?link/i)
  // What `rer signin` does: write a one-time grant into oa_owner_signins for the claimed owner, then the owner opens its link.
  const token=randomBytes(32).toString('base64url'),now=Date.now(),db=await h.mf.getD1Database('DB')
  const {id,version}=await db.prepare("SELECT id,version FROM oa_operators WHERE role='owner' AND status='active'").first()
  await db.prepare('INSERT INTO oa_owner_signins(id,token_hash,operator_id,operator_version,created_at,expires_at) VALUES(?,?,?,?,?,?)').bind('synthetic-coffer-3011',await ownerSigninDigest(token),id,version,now,now+900000).run()
  const opened=await h.request('/auth/owner-signin',{method:'POST',as:'',body:{token}})
  assert.equal(opened.status,303,await opened.text())
  const cookie=opened.headers.getSetCookie().map(x=>x.split(';')[0]).join('; ')
  assert.equal((await h.api('/auth/session',undefined,{as:cookie})).operator.id,id)
  assert.equal((await h.request('/auth/owner-signin',{method:'POST',as:'',body:{token}})).status,400,'The link works once')
 },{bindings:{MAIL_PROVIDER:'none'},outbound:async()=>{wire++;return new Response(null,{status:500})}})
})

test('hosted owner-mail proof exposes the native sender and rejects unsigned sends', async () => {
 const proof = '/auth/rer-mail-proof'
 const deployment = {AUTH_LOCAL:'false',RER_DEPLOY_VERSION:'0.1.3',RER_DEPLOY_FINGERPRINT:'a'.repeat(64),RER_VERSION:{id:'synthetic-worker-version'}}
 let submissions = 0
 await run(async h => {
  const capability = async () => {
   const response = await h.request(proof,{method:'HEAD',as:'',headers:{'rer-mail-proof':'rer-mail-proof/1'}})
   assert.equal(response.status,200)
   assert.equal(response.headers.get('rer-mail-proof'),'rer-mail-proof/1')
   return response.headers.get('rer-mail-proof-availability')
  }
  assert.equal(await capability(),'available')
  assert.equal((await h.request(proof,{method:'POST',body:{},as:''})).status,403)
  await h.replaceBindings({MAIL_PROVIDER:''})
  assert.equal(await capability(),'unverifiable')
  await h.replaceBindings({MAIL_PROVIDER:'none'})
  assert.equal(await capability(),'none')
  assert.equal(submissions,0)
 },{bindings:{...bindings,...deployment},outbound:async()=>{submissions++;return new Response(null,{status:500})}})
})

test('the production sender requires native confirmation of the current owner mailbox', async () => {
 const owner = 'owner@example.test'
 const secret = randomBytes(32).toString('hex')
 const fingerprint = randomBytes(32).toString('hex')
 const versionId = 'synthetic-owner-mail-worker'
 const receipt = '<coffer-owner-mail@recorder.invalid>'
 const account = '1'.repeat(32)
 for (const provider of ['rer', 'cloudflare']) {
  const messages = []
  await run(async h => {
   const requestProof = async () => {
    const input = { nonce: randomBytes(32).toString('base64url'), expiresAt: Date.now() + 45_000 }
    const signature = await mailProofSignature(secret, { ...input, origin: h.origin, fingerprint, versionId })
    return () => h.request(MAIL_PROOF_PATH, {
     method: 'POST', as: '', headers: { 'rer-mail-proof': MAIL_PROOF_PROTOCOL }, body: { ...input, signature },
    })
   }
   const checkUnverified = async () => {
    const send = await requestProof()
    const response = await send()
    assert.equal(response.status, 200)
    assert.equal((await response.json()).status, 'unverified')
   }
   await checkUnverified()
   assert.equal(messages.length, 0)
   const requested = await h.request('/auth/magic-link', { method: 'POST', as: '', body: { email: owner } })
   assert.equal(requested.status, 202)
   assert.equal(messages.length, 1)
   await checkUnverified()
   assert.equal(messages.length, 1, 'Issuing a link does not verify the mailbox')
   const link = new URL(messages[0].text.match(/https:\/\/[^\s<>]+\/auth\/confirm\?token=[^\s<>]+/)[0])
   assert.equal(link.origin, h.origin)
   const confirm = () => h.request(link.pathname, { method: 'POST', as: '', body: { token: link.searchParams.get('token') } })
   assert.equal((await confirm()).status, 303)
   assert.equal((await confirm()).status, 400)
   const send = await requestProof()
   const accepted = await (await send()).json()
   assert.deepEqual([accepted.status, accepted.mode, accepted.providerMessageId], ['accepted', provider, receipt])
   assert.equal((await send()).status, 403)
   assert.equal(messages.length, 2)
   assert.equal(messages[1].subject, 'Run Edit Run mail check')
   const db = await h.mf.getD1Database('DB')
   await db.prepare("UPDATE oa_operators SET version=version+1 WHERE role='owner'").run()
   await checkUnverified()
   assert.equal(messages.length, 2, 'An earlier owner version cannot authorize a send')
  }, {
   bindings: {
    ...bindings, AUTH_LOCAL: 'false', SESSION_SECRET: secret, MAIL_PROVIDER: provider, MAIL_ACCOUNT_ID: account,
    RER_DEPLOY_VERSION: '0.1.3', RER_DEPLOY_FINGERPRINT: fingerprint, RER_VERSION: { id: versionId },
   },
   outbound: async request => {
    const destination = provider === 'rer' ? relay : `https://api.cloudflare.com/client/v4/accounts/${account}/email/sending/send`
    assert.equal(request.url, destination)
    const message = await request.json()
    assert.deepEqual(message.to, provider === 'rer' ? owner : [owner])
    messages.push(message)
    return provider === 'rer'
     ? Response.json({ messageId: receipt }, { status: 202 })
     : Response.json({ success: true, errors: [], result: { message_id: receipt, delivered: [owner], queued: [], permanent_bounces: [] } })
   },
  })
 }
})
