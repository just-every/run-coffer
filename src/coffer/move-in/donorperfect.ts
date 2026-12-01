import { normalizeLabel } from './source-columns'
import type { RowKind, SourceRow } from './source-rows'
import type { ParsedImport } from './types'

export function donorPerfectRowKind(row: SourceRow): RowKind {
 if (row.has('giftId') || row.has('type') || (row.has('date') && row.has('amount'))) {
  switch (normalizeLabel(row.peek('type'))) {
   case 'g': case 'gift': return 'gift'
   case 'p': case 'pledge': return 'pledge'
   case 's': case 'softcredit': return 'softCredit'
   default: return 'unsupported'
  }
 }
 return row.has('donorId') ? 'donor' : 'unsupported'
}

export function checkDonorPerfectTransaction(row: SourceRow, kind: RowKind) {
 const currency = row.get('currency')
 if (currency && currency.toUpperCase() !== 'USD') {
  row.error('CURRENCY', 'DonorPerfect move-in accepts USD only. Export other currencies separately.', 'currency')
 }
 if (kind !== 'gift') return
 if (['ik', 'inkind', 'giftinkind', 'giftsinkind', 'noncash', 'st', 'stock', 'securities', 're', 'realestate'].includes(normalizeLabel(row.peek('method')))) {
  row.error('NONCASH_GIFT', 'This DonorPerfect Gift Type is noncash. Keep it separate from the received cash export.', 'method')
 }
 if (donorPerfectFlag(row, 'excludedFromTotals')) {
  row.error('EXCLUDED_GIFT', 'This source row is excluded from DonorPerfect totals. Keep it separate from the received cash export.', 'excludedFromTotals')
 }
 if (donorPerfectFlag(row, 'pledgePayment') && !row.peek('parentId') && !row.peek('pledgeId')) {
  row.error('PLEDGE_ID', 'Export PLink with the parent pledge’s Gift ID for this pledge payment.', 'parentId')
 }
}

export function donorPerfectFlag(row: SourceRow, field: string) {
 const raw = row.get(field).toLowerCase()
 if (['y', 'yes', 'true', '1'].includes(raw)) return true
 if (raw && !['n', 'no', 'false', '0'].includes(raw)) row.error('DONORPERFECT_FLAG', 'Export this DonorPerfect field as a yes/no flag.', field)
 return false
}

export function donorPerfectWithdrawals(row: SourceRow, out: ParsedImport) {
 const donorExternalId = row.peek('donorId')
 if (!donorExternalId) return
 const withdrawals = out.channelWithdrawals ??= []
 for (const [field, channel, code] of [['noMail', 'mail', 'No Mail'], ['noEmail', 'email', 'No Email']] as const) {
  if (!donorPerfectFlag(row, field)) continue
  const externalId = `withdrawal:${channel}:${donorExternalId}`
  if (!withdrawals.some(prior => prior.externalId === externalId)) {
   withdrawals.push({ location: row.location, externalId, donorExternalId, channel, sourceOn: '', codes: [code] })
  }
 }
}

// The payment code is separate from Record Type and can be customized in DonorPerfect.
export const donorPerfectPaymentMethods: ReadonlyMap<string, string> = new Map([
 ['ca', 'cash'], ['ck', 'check'], ['cc', 'card'], ['eft', 'bank transfer'],
])
