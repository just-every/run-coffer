import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'
import { performance } from 'node:perf_hooks'

const route = '/api/coffer/move-in'
const print = value => console.log(JSON.stringify(value))
const elapsed = started => Math.round(performance.now() - started)

async function run([base, sessionFile, zip, id, fingerprint, acceptedReason, ...extra]) {
 if (!zip || Boolean(id) !== Boolean(fingerprint) || extra.length) {
  throw Error('Usage: node scripts/move-in-lgl.mjs BASE SESSION_FILE EXPORT.zip [REVIEW_ID FINGERPRINT [ACCEPTED_REASON]]')
 }
 const url = new URL(base)
 if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw Error('Supply the Coffer origin.')
 const localHttp = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
 if (url.protocol !== 'https:' && !localHttp) throw Error('Use HTTPS for a remote Coffer origin.')
 const origin = url.origin
 const cookie = (await readFile(sessionFile, 'utf8')).trim()
 // Fetch may include invalid header values in its error message.
 if (!/^[\x20-\x7e]+$/.test(cookie)) throw Error('The private session file must contain one ASCII Cookie header value.')
 const deadline = Date.now() + 180_000
 async function call(action, input) {
  const remaining = deadline - Date.now()
  if (remaining <= 0) throw Error('Move-in time limit reached. Read the journal before resuming the reviewed job.')
  const response = await fetch(origin + route + '/' + action, {
   method: input ? 'POST' : 'GET', redirect: 'error',
   headers: { origin, cookie, ...(input ? { 'content-type': 'application/json' } : {}) },
   body: input ? JSON.stringify(input) : undefined,
   signal: AbortSignal.timeout(remaining),
  })
  if (!response.ok) throw Error(`Coffer ${action.split('?')[0]} returned HTTP ${response.status}. See the review or journal in Coffer.`)
  return response.json()
 }
 let started = performance.now()
 const review = await call('preview', { source: 'lgl', files: [{ name: basename(zip), base64: (await readFile(zip)).toString('base64') }] })
 const issues = Object.groupBy(review.diagnostics, issue => issue.code)
 const reviewedFingerprint = review.prior?.fingerprint ?? review.fingerprint
 print({
  stage: 'preview', milliseconds: elapsed(started), id: review.id, fingerprint: reviewedFingerprint, state: review.prior?.state ?? 'reviewed',
  canApply: review.canApply, needsAcceptance: review.needsAcceptance, coverage: review.archiveCoverage,
  counts: review.counts, giftCents: review.sourceTotals.amountCents,
  issues: Object.fromEntries(Object.entries(issues).map(([code, rows]) => [code, rows.length])),
  findings: route + '/issues?id=' + review.id,
 })
 if (!review.canApply) throw Error('Review contains rows that must be fixed.')
 if (!id) return
 if (review.id !== id || reviewedFingerprint !== fingerprint) throw Error('The review changed. Review the new result before applying.')
 if (!review.prior && review.needsAcceptance && !acceptedReason) throw Error('Supply a reason accepting the differences in the review.')
 started = performance.now()
 let job = await call('apply', { id, fingerprint, acceptedReason, acknowledged: 'no' })
 while (job.state === 'applying') {
  print({ stage: 'applying', appliedParts: job.appliedParts, parts: job.parts })
  job = await call('continue', { id })
 }
 if (job.state !== 'completed') throw Error('Move-in did not reach completed. Read the journal.')
 const journal = await call('journal?id=' + id)
 print({
  stage: 'completed', milliseconds: elapsed(started), id, unchanged: job.unchanged, parts: job.parts,
  totalsMatch: journal.job.check_report?.matches === true, records: journal.records,
 })
 if (journal.job.check_report?.matches !== true) process.exitCode = 1
}

run(process.argv.slice(2)).catch(error => {
 console.error(error.message)
 process.exitCode = 1
})
