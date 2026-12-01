import { all, choice, date, fail, type Context } from '../db'
import { batchDeposit, batchJournal } from './batch-deposits'
import { journalsCsv, journalsIif, payoutJournal, type JournalDeposit } from './exports'
import type { PaymentsEnv } from './pantry'
import { payoutDetail } from './payouts'

/** Select the whole period, independently of the latest-100 on-screen list.
 * Every selected deposit passes the same balanced-journal checks as a single
 * export; an unmatched deposit refuses the download rather than vanishing. */
export async function periodJournal(c: Context, env: PaymentsEnv, url: URL) {
 let from: string, to: string
 try {
  from = date(url.searchParams.get('from'), 'From')
  to = date(url.searchParams.get('to'), 'To')
 } catch { fail('INPUT', 'Choose valid From and To dates for the journal.', 400) }
 if (from > to) fail('INPUT', 'From must be on or before To.', 400)
 const format = choice(url.searchParams.get('format') ?? 'csv', ['csv', 'iif'] as const, 'CSV or IIF')
 const sources = await all<{ kind: 'payout' | 'batch'; id: string }>(c, `
  SELECT 'payout' AS kind, id, arrival_on AS deposit_on FROM cf_payouts WHERE arrival_on BETWEEN ? AND ?
  UNION ALL
  SELECT 'batch' AS kind, id, received_on AS deposit_on FROM cf_gift_batches
  WHERE status='closed' AND received_on BETWEEN ? AND ?
  ORDER BY deposit_on,kind,id`, from, to, from, to)
 const deposits: JournalDeposit[] = []
 for (const { kind, id } of sources) {
  if (kind === 'batch') deposits.push({ id: `batch:${id}`, journal: batchJournal(await batchDeposit(c, id), env) })
  else deposits.push({ id, journal: payoutJournal(await payoutDetail(c, id), env) })
 }
 const body = await (format === 'csv' ? journalsCsv(deposits, env) : journalsIif(deposits, env))
 return new Response(body, { headers: {
  'content-type': format === 'csv' ? 'text/csv; charset=utf-8' : 'text/plain; charset=utf-8',
  'content-disposition': `attachment; filename="coffer-journal-${from}-${to}.${format}"`,
  'cache-control': 'no-store',
 } })
}
