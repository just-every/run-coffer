import {test} from 'node:test'
import assert from 'node:assert/strict'
import {request as httpRequest} from 'node:http'
import {createHash} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {installation,archive,restore,donor} from './harness.mjs'
import {makePart} from '@runeditrun/rer/modules/portability'
import {ArchiveVerifier, ContentVerifier} from '@runeditrun/rer/modules/portability/format'
import {inventorySchemaIdentity, policy} from '@runeditrun/rer/modules/portability/catalogue'
import {downloadOneShotBackup} from '../src/coffer/portability/http.mjs'
import archivePolicy from '../src/coffer/archive-policy.mjs'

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

const migrationsAfterLegacyApprovals = [
 '0201_coffer_archive_approvals.sql',
 '0202_owner_mailboxes.sql',
 '0203_local_mail_authority.sql',
 '0204_agent_installer_grants.sql',
 '0205_agent_access_revocations.sql',
]
const localMailAuthorityTables = ['oa_owner_mailboxes', 'oa_local_mail_authority']

// Rebuild a pre-redaction archive with the exact approval rows from the live
// source. Verify stored bytes even when the old archive has valid checksums.
async function withLegacyApprovalRows(lines, rows) {
 const manifest = structuredClone(lines[0])
 assert.deepEqual(manifest.migrations.splice(-migrationsAfterLegacyApprovals.length), migrationsAfterLegacyApprovals)
 assert.deepEqual(manifest.migrationLedger.entries.splice(-migrationsAfterLegacyApprovals.length).map(entry => entry.name), migrationsAfterLegacyApprovals)
 const laterObjects = new Set(['cf_archive_approval_evidence', 'oa_mail_proof_owner', 'oa_owner_mailbox_address_changed',
  'agent_door_installer_grants_agent', 'agent_door_access_revocations_expiry'])
 manifest.tables = manifest.tables.filter(table => table.name !== 'agent_door_access_revocations')
 manifest.schemaObjects = manifest.schemaObjects.filter(object => !laterObjects.has(object.name))
 manifest.excludedTables = manifest.excludedTables.filter(name => name !== 'agent_door_installer_grants' && !localMailAuthorityTables.includes(name))
 const objects = [...manifest.tables.map(({name, sql}) => ({name, sql, type: 'table', tbl_name: name})),
  ...manifest.schemaObjects.map(({table, ...object}) => ({...object, tbl_name: table}))]
 manifest.schema = await inventorySchemaIdentity({objects, kinds: []}, policy(archivePolicy))
 assert.notEqual(manifest.schema, lines[0].schema)
 const archive = new ArchiveVerifier(manifest), content = new ContentVerifier(manifest)
 const parts = []
 for (const part of lines.slice(1, -1)) {
  const items = part.items.map(item => item.table === 'agent_door_approvals'
   ? {...item, row: rows.find(row => row.id === item.row.id)} : item)
  const rebuilt = await makePart(part.index, items)
  archive.add(rebuilt)
  for (const item of items) content.add(item)
  parts.push(rebuilt)
 }
 return [manifest, ...parts, {...lines.at(-1), archiveHash: archive.digest(), contentHash: content.digest()}]
}

test('owner backup and restore retain agent decisions, approval history and suppression without live authority', async () => {
 const source = await installation({trackMigrations: true})
 try {
  const tool = 'coffer.giving.profile', approvals = '/agents/api/approvals'
  const rpc = (h, credential, method, params = {}) => h.request('/mcp', {
   method: 'POST', as: '', body: {jsonrpc: '2.0', id: 1, method, params},
   headers: {authorization: `Bearer ${credential}`, 'mcp-protocol-version': '2025-11-25', accept: 'application/json, text/event-stream'},
  })
  const document = {
   schema: 'rer-agent-policy/1', catalogue: 'rer-agent-classes/1', spend: {none: true},
   rules: [{id: 'giving-owner-approval', class: 'standard', do: 'approval', approver: ['role:owner'], wait: 'P1D'}],
  }
  await source.api('/agents/api/policy', {document}, {method: 'PUT'})
  const key = await source.command('agent.create', {label: 'Giving archive assistant'})
  const hold = async () => {
   const response = await rpc(source, key.token, 'tools/call', {name: tool, arguments: {}})
   assert.equal(response.status, 200)
   const {result} = await response.json()
   const held = result._meta['com.runeditrun/error']
   assert.equal(held.code, 'approval_required')
   const view = (await source.get(`${approvals}/${held.approval.id}`)).approval
   assert.equal(view.state, 'pending')
   return {view, requestState: result.requestState}
  }
  const approve = (h, {id, revision, summary_sha256}, status = 200) =>
   h.api(`${approvals}/${id}/approve`, {revision, summary_sha256}, {status})
  const finished = await hold()
  const completed = (await approve(source, finished.view)).approval
  assert.equal(completed.state, 'executed')
  assert.equal(completed.approvals.length, 1)
  const pending = await hold()
  assert.ok(pending.requestState)
  const interrupted = await hold()

  // Supply value-free evidence of a previously retired policy reference.
  const db = await source.mf.getD1Database('DB')
  // Model an interruption after the approval claimed execution.
  await db.prepare("UPDATE agent_door_approvals SET state='executing' WHERE id=?").bind(interrupted.view.id).run()
  const retiredRef = 'person:retired-fixture'
  const digest = createHash('sha256').update('rer-agent-retired-ref/1\n' + retiredRef).digest('hex')
  const marker = 'person:erased:archive-fixture'
  await db.prepare('INSERT INTO agent_door_retired_refs(digest,marker) VALUES(?,?)').bind(digest, marker).run()

  const decisionEvidence = db => db.prepare('SELECT evidence FROM agent_door_audit WHERE id=?').bind(completed.decision_id).first('evidence')
  const evidence = await decisionEvidence(db)
  assert.ok(evidence)
  const approvalRows = async db => (await db.prepare('SELECT * FROM agent_door_approvals ORDER BY id').all()).results
  const originalRows = await approvalRows(db)
  const continuations = [finished.requestState, pending.requestState, interrupted.requestState]
  assert.ok(continuations.every(value => typeof value === 'string'))
  assert.ok(continuations.every(value => originalRows.some(row => row.saved.includes(value))), 'The source holds all three continuations')
  assert.ok(originalRows.some(row => row.result?.includes(finished.requestState)), 'The original execution result holds its continuation')
  const assertScrubbed = rows => {
   assert.equal(rows.length, originalRows.length)
   assert.ok(continuations.every(value => rows.every(row => !row.saved.includes(value) && !row.result?.includes(value))),
    'Approval rows contain none of the source continuation values')
   for (const row of rows) {
    const saved = JSON.parse(row.saved)
    const original = originalRows.find(record => record.id === row.id)
    assert.ok(original)
    const historical = JSON.parse(original.saved)
    assert.deepEqual(saved.summary, historical.summary)
    assert.deepEqual(saved.evidence, historical.evidence)
    assert.equal(row.approvals, original.approvals)
    assert.ok(!Object.hasOwn(saved.result, 'requestState') && !Object.hasOwn(JSON.parse(row.result) ?? {}, 'requestState'))
    assert.ok(['args','key','claimKey','digest','expected_revision'].every(key => !Object.hasOwn(saved, key)))
    assert.ok(['nativeProof','operationId','idempotencyKey','continuationItemId'].every(key => !Object.hasOwn(saved.principal, key)))
   }
  }
  const sourceAudit = await source.get('/agents/api/audit')
  assert.equal(sourceAudit.differs_from_policy, 0)
  assert.ok(sourceAudit.rows.some(row => row.decision_id === completed.decision_id && row.outcome === 'done' && row.approval?.id === completed.id))
  const backup = await source.request('/app/backup', {method: 'POST'})
  assert.equal(backup.status, 200)
  const text = await backup.text()
  assert.ok(!text.includes(key.token), 'The bearer credential stays out of the backup')
  assert.ok(continuations.every(value => !text.includes(value)), 'The downloaded backup contains none of the source continuation values')
  const lines = text.trim().split('\n').map(line => JSON.parse(line))
  assertScrubbed(lines.filter(line => line.kind === 'part').flatMap(line => line.items)
   .filter(item => item.table === 'agent_door_approvals').map(item => item.row))
  const tables = lines[0].tables.map(table => table.name)
  for (const name of ['agent_door_audit', 'agent_door_approvals', 'agent_door_retired_refs']) assert.ok(tables.includes(name), name)
  for (const name of ['cf_agent_keys', 'agent_door_installer_grants', 'agent_door_state', 'agent_door_agents', 'agent_door_calls', 'agent_door_replay_aliases', 'oa_sessions', ...localMailAuthorityTables]) assert.ok(!tables.includes(name), name)
  assert.equal((await source.get(`${approvals}/${pending.view.id}`)).approval.state, 'pending')

  const legacy = await withLegacyApprovalRows(lines, originalRows)
  assert.ok(continuations.every(value => JSON.stringify(legacy).includes(value)), 'The checksummed legacy archive contains the original continuations')
  for (const [input, old] of [[lines, false], [legacy, true]]) {
   const target = await installation({trackMigrations: true})
   try {
    const imported = await restore(target, input)
    assert.equal(imported.phase, 'complete')
    const expiration = {table: 'agent_door_approvals', column: 'state', value: 'expired', rows: 2}
    assert.deepEqual(imported.safetyChanges, [expiration])
    assert.ok(continuations.every(value => !JSON.stringify(imported).includes(value)), 'Restore receipts omit continuation values')
    if (old) assert.deepEqual(imported.bridged.migrations, migrationsAfterLegacyApprovals)
    const targetDb = await target.mf.getD1Database('DB')
    assertScrubbed(await approvalRows(targetDb))
    assert.deepEqual((await target.get(`${approvals}/${completed.id}`)).approval, completed)
    for (const {view} of [pending, interrupted]) {
     assert.deepEqual((await target.get(`${approvals}/${view.id}`)).approval, {...view, state: 'expired'})
     assert.equal((await approve(target, view, 409)).code, 'approval_expired')
    }
    assert.equal(await decisionEvidence(targetDb), evidence)
    assert.deepEqual(await target.get('/agents/api/audit'), sourceAudit)
    assert.equal((await rpc(target, key.token, 'tools/list')).status, 401)
    const newKey = await target.command('agent.create', {label: 'Destination giving assistant'})
    const resumed = await rpc(target, newKey.token, 'tools/call', {name: tool, arguments: {}, requestState: pending.requestState})
    assert.equal((await resumed.json()).result._meta['com.runeditrun/error'].code, 'invalid_arguments')

    const previousPolicy = structuredClone(document)
    previousPolicy.rules[0].approver = [retiredRef]
    await target.api('/agents/api/policy', {document: previousPolicy}, {method: 'PUT'})
    assert.deepEqual((await target.get('/agents/api/policy')).document.rules[0].approver, [marker])
   } finally {
    await target.close()
   }
  }
 } finally {
  await source.close()
 }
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
