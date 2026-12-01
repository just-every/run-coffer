import { requireRole } from './auth'
import { commit, event, fail, type Context, type Row } from './db'
import { csv } from './csv'
import { personNames } from './person-names'
import { reportGiftRecords } from './exports-report'
import { exportSelection } from './exports-selection'
import { dashboardGiftRecords, EXPORT_TYPES, exportRecords, recordJson, type ExportType } from './exports-records'

export { EXPORT_TYPES }
export type { ExportType }
const MAX_ROWS = 10000, MAX_BYTES = 4 * 1024 * 1024

export function exportType(value: string): ExportType {
 if (!EXPORT_TYPES.includes(value as ExportType)) fail('INPUT','Choose a supported export record type.',400)
 return value as ExportType
}

/** D1 counts every expansion of a view toward its statement limit. Group the
 * dashboard ledger once, then count and size the projected rows with windows. */
function dashboardGiftSnapshot(ledger:string,calendarCurrent:string) {
 return `WITH gifts AS MATERIALIZED (${dashboardGiftRecords(ledger)}),
  records AS (
   SELECT g.donor_id,g.amount_cents,g.identified,
    CASE WHEN g.identified THEN json_array(${exportRecords.gifts.columns.map(k=>'g.'+k).join(',')}) END AS data,
    ROW_NUMBER() OVER (PARTITION BY g.donor_id ORDER BY g.id) AS donor_position,
    ROW_NUMBER() OVER (ORDER BY g.donor_id,g.id) AS output_position
   FROM gifts g
  ), metadata AS (
   SELECT r.data,r.output_position,c.timezone,c.name_defaults,? AS as_of,c.timezone=? AS calendar_current,
    ${calendarCurrent} AS selection_current,0 AS gift_filtered,NULL AS list_version,NULL AS list_name,NULL AS report_totals,
    COUNT(r.data) OVER () AS row_count,COALESCE(SUM(length(CAST(r.data AS BLOB))) OVER (),0) AS byte_count,
    COALESCE(SUM(r.amount_cents) OVER (),0) AS report_cents,
    SUM(CASE WHEN r.identified=0 THEN r.amount_cents ELSE 0 END) OVER () AS report_excluded_cents,
    SUM(CASE WHEN r.identified AND r.donor_position=1 THEN 1 ELSE 0 END) OVER () AS member_count,
    SUM(CASE WHEN r.identified AND r.donor_position=1 THEN
     (SELECT COUNT(*) FROM cf_donor_notes n WHERE n.donor_id=r.donor_id AND n.confidential=1) ELSE 0 END) OVER () AS withheld
   FROM cf_settings c LEFT JOIN records r ON 1 WHERE c.id=1
  ), bounded AS (SELECT *,row_count<=? AND byte_count<=? AS fits FROM metadata)
  SELECT as_of,timezone,name_defaults,calendar_current,selection_current,gift_filtered,list_version,list_name,report_totals,
   row_count,byte_count,report_cents,report_excluded_cents,member_count,withheld,CASE WHEN fits THEN data END AS data FROM bounded
  WHERE COALESCE(output_position,1)=1 OR (fits AND data IS NOT NULL) ORDER BY output_position`
}

/** There is one data read: membership, records, counts and withheld notes all
 * come from this statement's snapshot, including a saved definition's version.
 * Oversize reads return metadata only, never a silently shortened file. */
export async function exportSnapshot(c: Context, type: ExportType, url: URL) {
 requireRole(c.actor,['owner','admin'],'export donor records')
 const s = await exportSelection(c,url), spec = exportRecords[type]
 const reportGifts=s.reportType==='gifts'&&type==='gifts'
 const recordQuery=s.reportType===type&&s.reportRecordQuery?s.reportRecordQuery:reportGifts?reportGiftRecords(spec.query,'report' in s.selection&&s.selection.report==='honor-roll'):s.reportType===type&&type!=='constituents'?`SELECT * FROM (${spec.query}) WHERE id IN(SELECT id FROM report_entries)`:s.giftSelection&&type==='gifts'?`SELECT * FROM (${spec.query}) WHERE (SELECT filtered FROM gift_selection)=0 OR id IN(SELECT id FROM selected_gifts)`:spec.query
 const dashboardLedger=type==='gifts'?s.dashboardGiftLedger:undefined
 const query = dashboardLedger?dashboardGiftSnapshot(dashboardLedger,s.scoreCurrentSql):`WITH ${s.ctes}, records AS MATERIALIZED (${recordQuery}),
 record_json AS MATERIALIZED (SELECT ${recordJson(type)} AS data FROM records r),
 totals AS (SELECT count(*) AS row_count,COALESCE(SUM(length(CAST(data AS BLOB))),0) AS byte_count FROM record_json),
 metadata AS (SELECT t.*,? AS as_of,c.timezone,c.name_defaults,c.timezone=? AS calendar_current,c.selection_current,
  ${s.giftSelection?'(SELECT filtered FROM gift_selection)':'0'} AS gift_filtered,
  (SELECT count(*) FROM members) AS member_count,(SELECT version FROM selected_list) AS list_version,
  (SELECT name FROM selected_list) AS list_name,(SELECT definition FROM filters) AS definition,
  ${s.reportType==='gifts'?'(SELECT COALESCE(SUM(amount_cents),0) FROM report_entries)':'NULL'} AS report_cents,
  ${s.reportTotalsSql??'NULL'} AS report_totals,
  ${s.reportType==='gifts'?'(SELECT COALESCE(SUM(amount_cents),0) FROM report_entries WHERE donor_id NOT IN(SELECT id FROM members))':'NULL'} AS report_excluded_cents,
  (SELECT count(*) FROM cf_donor_notes n JOIN members m ON m.id=n.donor_id WHERE n.confidential=1) AS withheld
  FROM totals t CROSS JOIN config c)
 SELECT meta.*,r.data FROM metadata meta LEFT JOIN record_json r ON meta.row_count<=? AND meta.byte_count<=?
 ORDER BY json_extract(r.data,'$.donor_id'),json_extract(r.data,'$.id')`
 const result = (await c.db.prepare(query).bind(...s.params,c.now,s.timezone,MAX_ROWS,MAX_BYTES).all<Row>()).results
 const meta = result[0]
 if (!meta?.selection_current) fail('LIST_CHANGED','Giving or engagement facts changed. Refresh this list.',409)
 if (!meta?.calendar_current) fail('SETTINGS_CHANGED','The organization calendar changed. Refresh the export.',409)
 if (s.source === 'saved' && meta.list_version == null) fail('NOT_FOUND','That saved list does not exist.',404)
 const selection = {...s.selection,...(s.source==='saved'?{version:meta.list_version,
  filters:Object.fromEntries(Object.entries(JSON.parse(meta.definition)).map(([k,v])=>[k,k==='relationship'||k==='volunteer'?v:Boolean(v)]))}:{}),scope:meta.gift_filtered&&type==='gifts'?'matching-gifts':s.reportType===type?'report-records':s.reportType&&type==='constituents'?'report-constituents':'donor-lifetime'}
 const withheld = {confidentialStaffNotes:Number(meta.withheld),statement:`${meta.withheld} confidential staff notes withheld`}
 const metadata = {source:s.source,listId:s.savedId,listName:meta.list_name??null,listVersion:meta.list_version??null,
  type,selection,reportCents:meta.report_cents??null,reportTotals:meta.report_totals?JSON.parse(meta.report_totals):null,reportExcludedCents:meta.report_excluded_cents??null,rowCount:Number(meta.row_count),memberCount:Number(meta.member_count),asOf:meta.as_of,timezone:meta.timezone,withheld}
 if (meta.row_count>MAX_ROWS || meta.byte_count>MAX_BYTES) fail('EXPORT_TOO_LARGE',`This export contains ${meta.row_count} rows and is too large for one request. Narrow the list.`,413,metadata)
 const rows: Row[] = result.filter(r=>r.data!==null).map(r=>{
  const record=JSON.parse(r.data)
  return dashboardLedger?Object.fromEntries(spec.columns.map((key,i)=>[key,record[i]])):record
 })
 if(type==='constituents') for (const row of rows) {
  const names=personNames({...row,name_defaults:meta.name_defaults})
  row.computed_informal_salutation=names.informal;row.computed_formal_salutation=names.formal;row.computed_envelope_name=names.envelope
 }
 return {metadata,rows}
}

export async function exportCsv(c: Context, type: ExportType, url: URL) {
 const snapshot = await exportSnapshot(c,type,url), columns=exportRecords[type].columns
 const body=csv(columns,snapshot.rows.map(r=>columns.map(k=>r[k])))
 if(new TextEncoder().encode(body).length>MAX_BYTES)fail('EXPORT_TOO_LARGE',`This export contains ${snapshot.metadata.rowCount} rows and is too large for one request. Narrow the list.`,413,snapshot.metadata)
 const auditedSelection={...snapshot.metadata.selection,...(snapshot.metadata.selection.parameters?{parameters:{...snapshot.metadata.selection.parameters,...('q' in snapshot.metadata.selection.parameters?{q:Boolean(snapshot.metadata.selection.parameters.q)}:{})}}:{})}
 await commit(c,[event(c,'export.csv','list_export',snapshot.metadata.listId??snapshot.metadata.source,null,{
  source:snapshot.metadata.source,reportCents:snapshot.metadata.reportCents,reportTotals:snapshot.metadata.reportTotals,reportExcludedCents:snapshot.metadata.reportExcludedCents,recordType:type,selection:auditedSelection,rowCount:snapshot.metadata.rowCount,
  memberCount:snapshot.metadata.memberCount,asOf:snapshot.metadata.asOf,...snapshot.metadata.withheld,
 })])
 return {body,metadata:snapshot.metadata}
}
