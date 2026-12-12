// A published backup must cross the actual CLI and migration boundary.
// Each checkout owns its own store. Only synthetic household data travels.
import assert from 'node:assert/strict'
import {execFileSync, spawnSync} from 'node:child_process'
import {chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'

const work = mkdtempSync(join(tmpdir(), 'coffer-upgrade-'))
const previous = join(work, 'published'), current = join(work, 'candidate')
const env = {...process.env, CI:'true', GIT_TERMINAL_PROMPT:'0', WRANGLER_SEND_METRICS:'false'}
delete env.RER_LOCAL_OPERATION
delete env.RER_ONBOARDING_PROCESS_OWNER
const run = (cwd, command, ...args) => execFileSync(command, args, {cwd, env, encoding:'utf8', maxBuffer:32*1024*1024})
const rer = (cwd, ...args) => run(cwd, 'pnpm', 'exec', 'rer', ...args, '--non-interactive')
const migrate = cwd => run(cwd, 'pnpm', 'exec', 'wrangler', 'd1', 'migrations', 'apply', 'foundation',
 '--local', '--persist-to', '.wrangler/state', '--config', 'wrangler.jsonc')
function database(cwd, check) {
 const directory = join(cwd, '.wrangler/state/v3/d1/miniflare-D1DatabaseObject')
 const files = readdirSync(directory).filter(name => /^[0-9a-f]{64}\.sqlite$/.test(name))
 assert.equal(files.length, 1)
 const db = new DatabaseSync(join(directory, files[0]))
 try { check(db) } finally { db.close() }
}
const household = db => db.prepare("SELECT name FROM cf_households WHERE id='river'").get()?.name
const expires = Math.floor(Date.now()/1000) + 3600
const deny = db => db.prepare(`INSERT INTO agent_door_access_revocations VALUES
 ('https://issuer.example.test','https://coffer.example.test','foundation','trial','retired',?)`).run(expires)
function checkDenial(db) {
 const row = db.prepare("SELECT * FROM agent_door_access_revocations WHERE token_id='retired'").get()
 assert.deepEqual({...row}, {issuer:'https://issuer.example.test', origin:'https://coffer.example.test',
  business:'foundation', installation_id:'trial', token_id:'retired', token_exp:expires})
 assert.ok(row.token_exp > Date.now()/1000)
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM agent_door_installer_grants').get().n, 0)
 assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
}
try {
 run(work, 'git', 'clone', '--quiet', '--depth=1', '--no-recurse-submodules', '--branch', 'v0.1.3',
  'https://github.com/just-every/run-coffer.git', previous)
 // Check the signed tag's source before running its installer.
 if (run(previous, 'git', 'rev-parse', 'HEAD').trim() !== '7779f10a0496a48d057ea7bde11fa5e4c8d4d5e9')
  throw Error('Unexpected source for the historical backup')
 run(work, 'git', 'clone', '--quiet', '--no-local', process.cwd(), current)
 for (const dir of [previous, current]) {
  run(dir, 'pnpm', 'install', '--frozen-lockfile')
  mkdirSync(join(dir, 'exports'), {recursive:true})
 }
 migrate(previous)
 database(previous, db => db.exec("INSERT INTO cf_households(id,name,created_at) VALUES ('river','Riverbend Family',CURRENT_TIMESTAMP)"))
 rer(previous, 'export', '--output', 'exports/published.rer')
 const input = 'exports/published.rer'
 copyFileSync(join(previous, input), join(current, input))
 chmodSync(join(current, input), 0o600)
 rer(current, 'import', '--input', input, '--yes')
 database(current, db => {
  assert.equal(household(db), 'Riverbend Family')
  deny(db)
  db.exec(`INSERT INTO agent_door_installer_grants
   (id,token_hash,request_jti,kid,agent,agent_name,job,scopes,sponsor,issued_at,expires_at)
   VALUES ('local','synthetic-grant-digest','request','test','agent','Reader','job','[]','owner',unixepoch(),unixepoch()+3600)`)
 })
 rer(current, 'export', '--output', 'exports/current.rer')
 const text = readFileSync(join(current, 'exports/current.rer'), 'utf8')
 assert.ok(!text.includes('synthetic-grant-digest'))
 const manifest = JSON.parse(text.split('\n')[0])
 assert.ok(!manifest.tables.some(t => t.name === 'agent_door_installer_grants'))
 assert.equal(manifest.tables.find(t => t.name === 'agent_door_access_revocations').count, 1)
 renameSync(join(current, '.wrangler'), join(work, 'upgraded'))
 rer(current, 'import', '--input', 'exports/current.rer', '--yes')
 database(current, db => {
  assert.equal(household(db), 'Riverbend Family')
  checkDenial(db)
 })
 // A destination containing only a newer denial must not be overwritten.
 renameSync(join(current, '.wrangler'), join(work, 'restored'))
 migrate(current)
 database(current, deny)
 const refused = spawnSync('pnpm', ['exec','rer','import','--input',input,'--yes','--non-interactive'],
  {cwd:current, env, encoding:'utf8'})
 assert.equal(refused.status, 4)
 assert.match(refused.stdout + refused.stderr, /target_not_empty/)
 database(current, db => {
  checkDenial(db)
  assert.equal(household(db), undefined)
 })
 console.log('Published household upgraded and restored. Local grant omitted, active denial retained, older overwrite refused.')
} finally {
 rmSync(work, {recursive:true, force:true})
}
