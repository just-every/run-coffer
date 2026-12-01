import type { Row } from './db'

export const receiptNumber = (letter: Row) => letter.receipt_sequence ? `${letter.receipt_year}-${letter.receipt_sequence}` : ''

// Hosted checkout and pledge payments use this immutable ledger ID prefix.
// Statements can reference an online gift as their first item.
export const isOnlineGiftReceipt = (letter: Row) => !letter.statement_gifts && typeof letter.gift_id === 'string' && letter.gift_id.startsWith('giving-')
export const receiptPdfFilename = (letter: Row) => `coffer-receipt-${receiptNumber(letter)}.pdf`

export function receiptText(letter: Row): string {
 const number = receiptNumber(letter)
 return [number ? `Receipt ${number}` : '', letter.void_reason ? `VOID — ${letter.void_reason}. This document is retained as a historical copy.` : '', letter.body].filter(Boolean).join('\n\n')
}

