import { normalizeLabel } from './source-columns'
import type { RowKind, SourceRow } from './source-rows'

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
 if (['ik', 'inkind', 'noncash', 'st', 'stock', 'securities', 're', 'realestate'].includes(normalizeLabel(row.peek('method')))) {
  row.error('NONCASH_GIFT', 'This DonorPerfect Gift Type is noncash. Keep it separate from the received cash export.', 'method')
 }
 if (/^(y|yes|true|1)$/i.test(row.get('pledgePayment')) && !row.peek('parentId') && !row.peek('pledgeId')) {
  row.error('PLEDGE_ID', 'Export PLink with the parent pledge’s Gift ID for this pledge payment.', 'parentId')
 }
}

// The payment code is separate from Record Type and can be customized in DonorPerfect.
export const donorPerfectPaymentMethods: ReadonlyMap<string, string> = new Map([
 ['ca', 'cash'], ['ck', 'check'], ['cc', 'card'], ['eft', 'bank transfer'],
])
