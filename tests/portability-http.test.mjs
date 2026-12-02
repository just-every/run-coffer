import {test} from 'node:test'
import assert from 'node:assert/strict'
import {request as httpRequest} from 'node:http'
import {setTimeout as delay} from 'node:timers/promises'
import {installation,archive,donor} from './harness.mjs'
import {makePart} from '@runeditrun/rer/modules/portability'
import {ArchiveVerifier} from '@runeditrun/rer/modules/portability/format'
import {downloadOneShotBackup} from '../src/coffer/portability/http.mjs'

// Exercise the deployed HTTP ownership chain, using real D1 staging. The only
// direct SQL below injects a storage corruption, then restores the exact bytes.
test('hosted restore preserves gaps, authenticates fragments and retries, and verifies durable bytes before publication',async()=>{
 const source=await installation();let lines
 try{for(const name of ['Ada 🌱','Bea','Cora'])await donor(source,name);lines=await archive(source)}finally{await source.close()}
 const items=lines.filter(x=>x.kind==='part').flatMap(x=>x.items)
 assert.ok(items.length>=3)
 const parts=await Promise.all(Array.from({length:3},(_,i)=>makePart(i,items.slice(Math.floor(i*items.length/3),Math.floor((i+1)*items.length/3)))))
 const manifest={...lines[0],partCount:parts.length},verifier=new ArchiveVerifier(manifest)
 for(const part of parts)verifier.add(part)
 const closing={archiveHash:verifier.digest(),contentHash:lines.at(-1).contentHash}
 const target=await installation()
 try {
  const refused=await target.request('/api/portability/imports/missing/parts/0',{method:'PUT',as:'',raw:'x'.repeat(100_000)})
  assert.equal(refused.status,401,'large refused request keeps the authentication status')
  const {id}=await target.api('/api/portability/imports',{confirmed:true,manifest},{status:201})
  const path=`/api/portability/imports/${id}`,put=(index,body,options={})=>target.api(`${path}/parts/${index}`,body,{method:'PUT',...options})
  const gap=await put(2,parts[2]);assert.deepEqual(gap.received,[2]);assert.equal(gap.completed,0)
  assert.deepEqual((await target.get(path)).received,[2])
  await put(2,parts[2])
  const changed=await makePart(2,[...parts[2].items,parts[2].items[0]])
  const conflict=await put(2,changed,{status:409});assert.equal(conflict.error,'part_conflict');assert.match(conflict.message,/different part/i)
  await put(0,parts[0]);assert.deepEqual((await target.get(path)).received,[0,2])
  const bytes=Buffer.from(JSON.stringify(parts[1])),split=Math.floor(bytes.length/2)
  const fragment=(offset,end)=>({kind:'fragment',offset,total:bytes.length,sha256:parts[1].sha256,data:bytes.subarray(offset,end).toString('base64')})
  const latter=fragment(split,bytes.length)
  await put(1,latter);await put(1,latter)
  assert.deepEqual((await target.get(path)).received,[0,2],'incomplete fragments are not received parts')
  const changedBytes={...latter,data:Buffer.from(bytes.subarray(split)).fill(120).toString('base64')}
  assert.equal((await put(1,changedBytes,{status:409})).error,'fragment_conflict')
  await put(1,fragment(0,split));assert.deepEqual((await target.get(path)).received,[0,1,2])
  await put(0,parts[0])
  // A valid changed same-index part is refused after the native cursor advanced.
  assert.equal((await put(0,await makePart(0,[...parts[0].items,parts[0].items[0]]),{status:409})).error,'part_conflict')
  const db=await target.mf.getD1Database('DB')
  const stored=await db.prepare('SELECT data FROM rer_portability_segments WHERE job=? AND part=0 AND segment=0').bind(id).first()
  const corrupt=JSON.parse(stored.data);corrupt.sha256='0'.repeat(64)
  await db.prepare('UPDATE rer_portability_segments SET data=? WHERE job=? AND part=0 AND segment=0').bind(JSON.stringify(corrupt),id).run()
  assert.equal((await target.api(`${path}/finalize`,closing,{status:400})).error,'part_checksum')
  assert.equal((await target.get('/api/coffer/donors')).total,0,'invalid durable bytes never publish product rows')
  await db.prepare('UPDATE rer_portability_segments SET data=? WHERE job=? AND part=0 AND segment=0').bind(stored.data,id).run()
  assert.equal((await target.api(`${path}/finalize`,closing)).phase,'complete')
  assert.equal((await target.api(`${path}/finalize`,closing)).phase,'complete','lost final acknowledgement is safe to repeat')
  assert.equal((await target.get('/api/coffer/donors')).total,3)
  assert.deepEqual((await target.get(path)).received,[0,1,2])
  const staging=await db.prepare("SELECT name FROM sqlite_master WHERE name GLOB 'rer_portability_stage_*'").all()
  assert.equal(staging.results.length,0,'successful finalize releases staging tables')
 }finally{await target.close()}
})

test('one-click owner downloads release their temporary snapshots', async () => {
 const h = await installation()
 try {
  await donor(h, 'Cedar River Reader')
  const db = await h.mf.getD1Database('DB')
  const snapshotCount = async () => (await db.prepare("SELECT COUNT(*) AS count FROM sqlite_schema WHERE name GLOB 'rer_portability_snap_*'").first()).count
  const {id: resumableId} = await h.api('/api/portability/exports', {}, {status: 201})
  const resumableSnapshots = await snapshotCount()
  assert.ok(resumableSnapshots > 0)
  for (let attempt = 0; attempt < 2; attempt++) {
   const response = await h.request('/app/backup', {method: 'POST'})
   assert.equal(response.status, 200)
   assert.match(response.headers.get('content-disposition'), /attachment; filename="coffer.rer"/)
   const lines = (await response.text()).trim().split('\n').map(line => JSON.parse(line))
   const manifest = lines[0], closing = lines.at(-1)
   assert.equal(manifest.kind, 'manifest')
   assert.equal(manifest.tables.find(table => table.name === 'cf_donors').count, 1)
   assert.equal(closing.kind, 'closing')
   const verifier = new ArchiveVerifier(manifest)
   for (const part of lines.slice(1, -1)) verifier.add(part)
   assert.equal(verifier.digest(), closing.archiveHash)
   assert.equal(await snapshotCount(), resumableSnapshots)
   const jobs = await db.prepare("SELECT id, phase FROM rer_portability_jobs WHERE kind='export'").all()
   assert.deepEqual(jobs.results, [{id: resumableId, phase: 'building'}])
  }
 } finally { await h.close() }
})

test('disconnecting a one-click HTTP download releases its D1 job and snapshot', async () => {
 const h = await installation()
 try {
  const db = await h.mf.getD1Database('DB')
  const files = await h.mf.getR2Bucket('FILES')
  // A large archive keeps the Worker blocked on the client after headers arrive.
  await files.put('disconnect-fixture', new Uint8Array(8 * 1024 * 1024))
  await db.prepare('INSERT INTO cf_file_objects VALUES (?)').bind('disconnect-fixture').run()
  const path = '/app/backup'
  const worker = await h.mf.ready
  const response = await new Promise((resolve, reject) => {
   const request = httpRequest(new URL(path, worker), {
    method: 'POST', agent: false,
    headers: {origin: h.origin, cookie: h.owner, 'MF-Original-URL': h.origin + path, 'accept-encoding': 'identity'},
   }, response => {
    response.once('error', reject)
    response.once('data', () => {response.pause(); resolve(response)})
   })
   request.once('error', reject)
   request.setTimeout(60_000, () => request.destroy(new Error('Timed out waiting for backup')))
   request.end()
  })
  assert.equal(response.statusCode, 200)
  const jobs = db.prepare("SELECT COUNT(*) AS count FROM rer_portability_jobs WHERE kind='export'")
  assert.equal((await jobs.first()).count, 1)
  const snapshots = db.prepare("SELECT COUNT(*) AS count FROM sqlite_schema WHERE name GLOB 'rer_portability_snap_*'")
  assert.ok((await snapshots.first()).count > 0)
  response.socket.resetAndDestroy()
  const deadline = Date.now() + 5000
  while (Date.now() < deadline && (await jobs.first()).count !== 0) await delay(50)
  assert.deepEqual({
   phases: (await db.prepare("SELECT phase FROM rer_portability_jobs WHERE kind='export'").all()).results,
   snapshots: (await snapshots.first()).count,
  }, {phases: [], snapshots: 0})
 } finally { await h.close() }
})

test('a request aborted during backup preparation stops advancing the snapshot', async () => {
 const started = Promise.withResolvers(), part = Promise.withResolvers()
 const controller = new AbortController()
 const reason = new Error('client disconnected')
 const events = [], background = []
 const exporter = {
  async create() {return 'backup'},
  async advance() {
   assert.equal(events.length, 0, 'an aborted request must not advance another part')
   events.push('advance')
   started.resolve()
   return part.promise
  },
  async abort(id) {events.push(['abort',id])},
 }
 const result = downloadOneShotBackup(exporter, 'owner', {
  signal: controller.signal,
  waitUntil(work) {background.push(work)},
 })
 await started.promise
 controller.abort(reason)
 part.resolve({phase:'building',completed:1})
 await assert.rejects(result, error => error === reason)
 await Promise.all(background)
 assert.deepEqual(events,['advance',['abort','backup']])
})

test('one-click backup waits for an in-flight download to stop before discarding its snapshot', async () => {
 const reading = Promise.withResolvers()
 const stopped = Promise.withResolvers()
 let releaseCount = 0
 const reason = new Error('download cancelled')
 const backup = await downloadOneShotBackup({
  async create() { return 'backup' },
  async advance() { return {phase: 'complete'} },
  async download() {
   return new ReadableStream({
    pull() { reading.resolve() },
    cancel(value) {
     assert.equal(value, reason)
     return stopped.promise
    },
   }, {highWaterMark: 0})
  },
  async abort() { releaseCount++ },
 }, 'owner')
 const reader = backup.getReader()
 const pending = reader.read()
 await reading.promise
 const cancelled = reader.cancel(reason)
 try {
  assert.equal((await pending).done, true)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(releaseCount, 0, 'the source still owns the snapshot while cancellation is pending')
 } finally {
  stopped.resolve()
  await cancelled
 }
 assert.equal(releaseCount, 1)
})

test('one-click backup releases its snapshot when the owner session ends during preparation', async () => {
 const h = await installation()
 try {
  await donor(h, 'Cedar River Reader')
  const db = await h.mf.getD1Database('DB')
  const snapshotCount = async () => (await db.prepare("SELECT COUNT(*) AS count FROM sqlite_schema WHERE name GLOB 'rer_portability_snap_*'").first()).count
  // Revoke the session at the snapshot commit so the final authority check
  // rejects an already-built backup without relying on request timing.
  await db.prepare(`CREATE TRIGGER test_revoke_backup_session AFTER INSERT ON rer_portability_jobs
   WHEN NEW.kind='export' BEGIN
    UPDATE oa_sessions SET revoked_at=unixepoch('now')*1000 WHERE revoked_at IS NULL;
   END`).run()
  const response = await h.request('/app/backup', {method: 'POST'})
  assert.equal(response.status, 401)
  assert.equal((await response.json()).error, 'SESSION_CHANGED')
  assert.equal(await snapshotCount(), 0, 'a refused download released its snapshot tables')
 } finally { await h.close() }
})

test('a refused download audit releases the one-click snapshot before responding', async () => {
 const h = await installation()
 try {
  const db = await h.mf.getD1Database('DB')
  await db.prepare(`CREATE TRIGGER reject_backup_audit BEFORE INSERT ON cf_access_events
   WHEN NEW.subject_id = '/app/backup' BEGIN SELECT RAISE(ABORT, 'COFFER_BACKUP_AUDIT_FAILED'); END`).run()
  const response = await h.request('/app/backup', {method: 'POST'})
  assert.equal(response.status, 409)
  assert.equal(response.headers.has('content-disposition'), false)
  await response.text()
  const snapshots = await db.prepare("SELECT COUNT(*) AS count FROM sqlite_schema WHERE name GLOB 'rer_portability_snap_*'").first()
  assert.equal(snapshots.count, 0)
  const jobs = await db.prepare("SELECT COUNT(*) AS count FROM rer_portability_jobs WHERE kind='export'").first()
  assert.equal(jobs.count, 0)
 } finally { await h.close() }
})

test('one-click backup releases its job on cancellation or transfer failure', async () => {
 const failure = new Error('export failed'), abortFailure = new Error('snapshot release failed')
 const released = []
 const service = {
  async create() { return 'backup' },
  async advance() { return {phase: 'complete'} },
  async download() { return new ReadableStream() },
  async abort(id) { released.push(id) },
 }

 const cancelled = await downloadOneShotBackup(service, 'owner')
 await cancelled.cancel()
 const broken = await downloadOneShotBackup({
  ...service,
  async download() { return new ReadableStream({start(controller) { controller.error(failure) }}) },
 }, 'owner')
 await assert.rejects(new Response(broken).arrayBuffer(), error => error === failure)
 await assert.rejects(downloadOneShotBackup({
  ...service,
  async advance() { throw failure },
 }, 'owner'), error => error === failure)
 assert.deepEqual(released, ['backup', 'backup', 'backup'])

 await assert.rejects(downloadOneShotBackup({
  ...service,
  async advance() { throw failure },
  async abort() { throw abortFailure },
 }, 'owner'), error => {
  assert.ok(error instanceof AggregateError)
  assert.deepEqual(error.errors, [failure, abortFailure])
  return true
 })
})
