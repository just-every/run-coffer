// Exercise the emitted Worker with an isolated D1 database and ephemeral trust.
import assert from 'node:assert/strict'
import {randomBytes, randomUUID} from 'node:crypto'
import {readFileSync, readdirSync} from 'node:fs'
import {Miniflare, compileModuleRules, convertV4MiniflareOptions, testRegExps} from 'miniflare'
import {unstable_getMiniflareWorkerOptions, unstable_readConfig, unstable_splitSqlQuery} from 'wrangler'
import {freePort} from '@runeditrun/rer/adapter-settings'
import {productionModules} from '@runeditrun/rer/production-modules'
import {signJws} from '../src/modules/agent-door/conformance/crypto.mjs'

const port = await freePort()
const origin = 'https://127.0.0.1:' + port
const issuer = 'https://issuer.example.test', email = 'owner@example.test', installationId = randomUUID()
const {privateKey, publicKey} = await crypto.subtle.generateKey({name:'ECDSA', namedCurve:'P-256'}, true, ['sign', 'verify'])
const keys = {current:await crypto.subtle.exportKey('jwk', publicKey)}
const config = unstable_readConfig({config:'dist/server/wrangler.json'})
const {workerOptions:{modulesRules, ...options}, main, externalWorkers} = unstable_getMiniflareWorkerOptions(config)
const modules = await productionModules(main, modulesRules, {compileModuleRules, testRegExps})
const secret = () => randomBytes(32).toString('hex')
const bindings = {...options.bindings, AUTH_ORIGIN:origin, AUTH_LOCAL:'false', OWNER_EMAIL:email, MAIL_PROVIDER:'none',
 SESSION_SECRET:secret(), INSTALLATION_KEY:secret(), SETUP_TOKEN:secret(), RER_VERSION:{id:randomUUID()}, RER_DEPLOY_FINGERPRINT:secret()}
const runtime = () => convertV4MiniflareOptions({host:'127.0.0.1', port, workers:[
 {...options, name:config.name, ...modules, bindings:{...bindings}, outboundService:async () => { throw Error('Unexpected outbound request') }},
 ...externalWorkers,
]})
const worker = new Miniflare(runtime())
try {
 const db = await worker.getD1Database('DB')
 for (const file of readdirSync('migrations/core').filter(file => file.endsWith('.sql')).sort()) {
  const sql = unstable_splitSqlQuery(readFileSync('migrations/core/' + file, 'utf8'))
  if (sql.length) await db.batch(sql.map(text => db.prepare(text)))
 }
 const iat = Math.floor(Date.now()/1000)
 const claim = {v:1, iss:issuer, aud:origin, installationId, email, jti:randomUUID(), iat, exp:iat+300}
 const grant = {...claim, action:'owner-claim-status', jti:randomUUID()}
 const sign = fields => signJws(privateKey, 'current', 'rer-import-grant+jwt', {...grant, ...fields})
 const read = await sign({})
 const request = (path, body, bearer, method='POST') => worker.dispatchFetch(origin+path, {
  method, redirect:'manual', body:method==='POST' ? JSON.stringify(body) : undefined,
  headers:{origin, host:new URL(origin).host, 'cf-connecting-ip':'192.0.2.22', 'content-type':'application/json',
   ...(bearer ? {authorization:'Bearer '+bearer} : {})},
 })
 const status = (bearer, body={}, method) => request('/api/rer/owner-claim-status', body, bearer, method)
 async function refused(response, code) {
  const answer = await response
  assert.equal(answer.status, code)
  assert.equal(answer.headers.get('set-cookie'), null)
  await answer.arrayBuffer()
 }
 await refused(status(read), 404)
 Object.assign(bindings, {
  RER_OWNER_CLAIM_ISSUER:issuer, RER_OWNER_CLAIM_INSTALLATION_ID:installationId,
  RER_OWNER_CLAIM_APP_ORIGIN:origin, RER_OWNER_CLAIM_PUBLIC_KEYS:JSON.stringify(keys),
  RER_BUSINESS_TRUST:JSON.stringify({v:1, issuer, audience:origin, subject:installationId, email, keys}),
 })
 await worker.setOptions(runtime())
 await refused(status(), 401)
 await refused(status(read, {}, 'GET'), 405)
 await refused(status('invalid'), 403)
 for (const fields of [{email:'other@example.test'}, {installationId:randomUUID()}, {aud:'https://other.example.test'}])
  await refused(status(await sign(fields)), 403)
 await refused(status(read, {unexpected:true}), 400)
 await refused(status(read), 409)
 const token = await signJws(privateKey, 'current', 'rer-owner-claim+jwt', claim)
 const admit = () => request('/auth/owner-claim', {token, displayName:'Morgan Lee'})
 const first = await admit()
 assert.equal(first.status, 303)
 assert.ok(first.headers.has('set-cookie'))
 await refused(admit(), 409)
 delete bindings.SETUP_TOKEN
 await worker.setOptions(runtime())
 await refused(admit(), 409)
 const answer = await status(read)
 assert.equal(answer.status, 200)
 assert.equal(answer.headers.get('cache-control'), 'no-store')
 assert.equal(answer.headers.get('set-cookie'), null)
 const identity = await answer.json()
 assert.equal(identity.challenge, grant.jti)
 assert.equal(identity.installationId, installationId)
 assert.equal(identity.appOrigin, origin)
 assert.equal(identity.email, email)
 const store = await worker.getD1Database('DB')
 const owners = await store.prepare("SELECT id, role, status FROM oa_operators WHERE role='owner'").all()
 assert.deepEqual(owners.results, [identity.owner])
 assert.equal(identity.owner.status, 'active')
 console.log('Signed owner status after setup retirement, native identity, challenge, replay and refused requests passed.')
} finally {
 await worker.dispose()
}
