import { platformTables, platformRow } from './platform-export'
import { importSourceNames } from './sources'
import { reviewedCustomMappings, mapCustomColumns } from './custom-fields'
import { reviewedSpreadsheet } from './spreadsheet-mapping'
import { includeMatchedDonors } from './spreadsheet-matches'
import { creditChecks, sharedEmails } from './checks'
import { inferHouseholds, validateHouseholdHeads } from './households'
import { pledgeChecks } from './pledge-checks'
import { readExports } from './parse-input'
import { columnFields, normalizeLabel } from './source-columns'
import { mapRow } from './source-mapping'
import { SourceRow, valueText } from './source-rows'
import { archiveMoneyRows, controlRow, emptyTotals, sourceTotals, validateImport } from './source-totals'
import type { ParsedImport, ParseInput } from './types'
export type { ParsedImport, ParseInput } from './types'

/** A bounded, pure preview: malformed rows remain visible as structured diagnostics. */
export async function parseExports(input: ParseInput): Promise<ParsedImport> {
 const out: ParsedImport = { source: input.source, solicitations: [], channelWithdrawals: [], solicitCodes: input.solicitCodes, donors: [], gifts: [], households: [], relationships: [], softCredits: [], pledges: [], installments: [], notes: [], unmapped: [], diagnostics: [], sourceTotals: emptyTotals(), mappedTotals: emptyTotals(), controlTotals: [], files: [] }
 if (!Object.hasOwn(importSourceNames,input.source)) {
  out.diagnostics.push({ severity: 'error', code: 'SOURCE', message: 'Choose a supported CRM or spreadsheet source.' }); return out
 }
 if(input.source==='spreadsheet')out.spreadsheet=reviewedSpreadsheet(input.spreadsheet,out)
 reviewedCustomMappings(input,out)
 const tables = platformTables(await readExports(input.files, out, input.source==='lgl'),out), rows: SourceRow[] = []
 const aliases = columnFields(input.source)
 for (const table of tables) {
  if (table.archive && !table.rows.some(row=>row.some(v=>valueText(v))) && !/(^|\/)constituent_overview\.csv$/i.test(table.file)) continue
  if (!table.rows.length || !table.rows[0].some(v => valueText(v))) {
   out.diagnostics.push({ file: table.file, sheet: table.sheet, severity: 'error', code: 'HEADERS', message: 'The first row must contain unique column labels.' }); continue
  }
  const headers=table.rows[0].map(valueText)
  if (!table.archive) for (let i = 0; i < headers.length; i++) {
   const column = headers[i]
   if (!aliases.has(normalizeLabel(column)) && !table.rows.slice(1).some(row => valueText(row[i]))) out.unmapped.push({ file: table.file, sheet: table.sheet, row: 1, column: column || `Column ${i + 1}`, value: '', reason: 'Unsupported column, including its empty values.' })
  }
  for (let i = 1; i < table.rows.length; i++) if (table.rows[i].some(v => valueText(v))) rows.push(new SourceRow(table, table.rows[i], i + 1, out, headers, aliases))
 }
 const eligible = out.archiveCoverage ? archiveMoneyRows(rows, out) : rows
 sourceTotals(eligible, out.sourceTotals)
 for (const row of eligible) {
  if (row.table.archive && row.kind()==='unsupported') continue
  if (platformRow(row,out)) continue
  mapRow(row,out,input)
  if (row.kind()==='control') controlRow(row,out)
 }
 if(out.source==='spreadsheet')includeMatchedDonors(input,out)
 if(out.spreadsheet?.donorMatches)for(const donor of out.donors)if(Object.hasOwn(out.spreadsheet.donorMatches,donor.externalId))donor.match=out.spreadsheet.donorMatches[donor.externalId]
 if(out.spreadsheet?.donorMatches)for(const id of Object.keys(out.spreadsheet.donorMatches))if(!out.donors.some(d=>d.externalId===id))out.diagnostics.push({severity:'error',code:'DONOR_MATCH',message:`Source constituent ${id} has no mapped constituent row. Include its identity before choosing a match.`})
 mapCustomColumns(eligible.filter(r=>!r.table.archive||r.kind()!=='unsupported'),out,input.deferCustomValues===true)
 for(const r of out.recurringReferences??[])if(!out.donors.some(d=>d.externalId===r.donorExternalId))out.diagnostics.push({...r.location,severity:'error',code:'MISSING_REFERENCE',message:'Source plan needs its contact row.'})
 inferHouseholds(out)
 validateHouseholdHeads(out)
 sharedEmails(out)
 creditChecks(out)
 validateImport(out)
 pledgeChecks(out)
 if(out.archiveCoverage) {
  const members = new Map(tables.map(t=>[t.file,{file:t.file,source:0,mapped:0,omitted:0}]))
  const mapped = new Set([out.donors,out.gifts,out.pledges,out.softCredits,out.installments,out.relationships,out.notes].flatMap(records=>records.map(r=>JSON.stringify(r.location))))
  const errors = new Set(out.diagnostics.filter(d=>d.severity==='error'&&d.row!==undefined).map(d=>JSON.stringify({file:d.file,sheet:d.sheet,row:d.row})))
  for(const row of rows) {
   const member=members.get(row.location.file)!
   member.source++
   const key=JSON.stringify(row.location)
   if (mapped.has(key) && !errors.has(key)) {member.mapped++;continue}
   member.omitted++
   if (errors.has(key)) continue
   const kind=row.kind(), id=['giftId','installmentId','noteId','relationshipId','donorId'].map(f=>row.peek(f)).find(v=>/^\d{1,30}$/.test(v))
   const identity=id?` (LGL ID ${id})`:''
   const memberName=member.file.split('/').at(-1)!.toLowerCase()
   const reason=row.table.outsideArchiveReports?'This row is outside the directory holding the constituent overview.':
    memberName==='gift_in_kind.csv'?'The archive importer cannot establish an in-kind gift and its valuation.':
    /memberships\.csv$/.test(memberName)?'A dated source membership does not establish a Coffer paid term or renewal authorization.':
    /documents\.csv$/.test(memberName)?'A source document link does not supply the file or its access rights.':
    kind==='unsupported'?'Coffer does not map this Comprehensive Export record type.':'Repeated constituent rows share one source identity.'
   out.diagnostics.push({...row.location,severity:'warning',code:'LGL_ARCHIVE_ROW',message:`This row${identity} adds no separate Coffer record. ${reason}`})
  }
  out.archiveCoverage.push(...members.values())
  for (const {file,sheet,row,column} of out.unmapped) out.diagnostics.push({file,sheet,row,column,severity:'warning',code:'LGL_ARCHIVE_FIELD',message:'This field has no reviewed mapping and will be left out.'})
 }
 if (!rows.length) out.diagnostics.push({ severity: 'error', code: 'EMPTY', message: 'No source records were found.' })
 return out
}
