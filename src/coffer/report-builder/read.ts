import { all, fail, integer, type Context, type Row } from '../db'
import { recordJson } from '../exports-records'
import { personNames } from '../person-names'
import { savedBuilderRecordSelection } from '../report-builder-selection'
import { dateField, fieldSql, valueOf, type Definition } from './definition'
import { savedReport } from './store'

// The total keeps its public key even when staff group by the same field.
export const groupColumn=(d:Definition,key:string)=>d.totals.includes(key)?'group_by.'+key:key
export type GiftEntry={day:string;kind:string;cents:number}

export async function readBuilderReport(c:Context,url:URL) {
 return (await readBuilderResults(c,url)).report
}

export async function readBuilderResults(c:Context,url:URL) {
 const saved=await savedReport(c,url.searchParams.get('id')||''),d=saved.definition,s=await savedBuilderRecordSelection(c,url)
 const raw=s.reportRecordQuery??'SELECT * FROM builder_records WHERE id IN(SELECT id FROM report_entries)'
 const base=`WITH ${s.ctes},records AS MATERIALIZED (${raw})`
 const groupKeys=d.groupBy.map((key,i)=>`${d.recordType==='gifts'&&['fund','month','received_on'].includes(key)?'entry.'+key:fieldSql(key)} AS g${i}`)
 const perRecord=d.totals.map((key,i)=>`${d.recordType==='gifts'&&key==='amount_cents'?'SUM(entry.amount_cents)':`MAX(CAST(${fieldSql(key)} AS NUMERIC))`} AS v${i}`)
 const keys=d.groupBy.map((_,i)=>'g'+i)
 const groupQuery=`SELECT ${[...keys,...d.totals.map((_,i)=>`SUM(v${i}) AS t${i}`),'COUNT(*) AS record_count'].join(',')} FROM (
  SELECT r.id,${[...groupKeys,...perRecord,'1 AS included'].join(',')} FROM records r ${d.recordType==='gifts'?'JOIN report_entries entry ON entry.gift_id=r.id':'JOIN report_entries entry ON entry.id=r.id'} GROUP BY r.id${keys.length?','+keys.join(','):''}) ${keys.length?'GROUP BY '+keys.join(','):''}`
 // Combine allocations of the same ledger line. Keep distinct entries even
 // when their dates or amounts coincide. Only selected dates reach the detail.
 const dates=d.recordType==='gifts'&&d.columns.some(k=>k==='month'||k==='received_on')?`
  UNION ALL SELECT 'entry',json_object('giftId',gift_id,'day',received_on,'kind',kind,'cents',SUM(amount_cents)),NULL
  FROM report_entries GROUP BY gift_id,received_on,kind,id`:''
 const data=await all(c,`${base} SELECT 'record' AS row_kind,${recordJson(d.recordType)} AS data,(SELECT name_defaults FROM config) AS name_defaults FROM records r
  ${dates}
  UNION ALL SELECT 'group',json_object(${[...d.groupBy.flatMap((key,i)=>["'"+groupColumn(d,key)+"'",'g'+i]),...d.totals.flatMap((key,i)=>["'"+key+"'",'t'+i]),"'count'",'record_count'].join(',')}),NULL FROM (${groupQuery})
  UNION ALL SELECT 'meta',json_object('current',selection_current,'withheld',(SELECT COUNT(*) FROM cf_donor_notes n JOIN members m ON m.id=n.donor_id WHERE n.confidential=1)),NULL FROM config`,...s.params)
 if(!JSON.parse(data.find(r=>r.row_kind==='meta')?.data||'{}').current)fail('REPORT_CHANGED','The saved definition changed. Refresh the report.',409)
 const entries=new Map<string,GiftEntry[]>()
 for(const r of data)if(r.row_kind==='entry'){
  const {giftId,...line}=JSON.parse(r.data)
  const list=entries.get(giftId)??[]
  list.push(line)
  entries.set(giftId,list)
 }
 const records:Row[]=data.filter(r=>r.row_kind==='record').map(r=>{
  const row=JSON.parse(r.data)
  if(d.recordType==='gifts'){
   const selected=entries.get(row.id)??[]
   selected.sort((a,b)=>a.day.localeCompare(b.day))
   row.month=[...new Set(selected.map(line=>line.day.slice(0,7)))].join(', ')
  }else row.month=String(row[dateField[d.recordType]]??'').slice(0,7)
  if(d.recordType==='constituents'){const n=personNames({...row,name_defaults:r.name_defaults});row.computed_informal_salutation=n.informal;row.computed_formal_salutation=n.formal;row.computed_envelope_name=n.envelope}
  return row
 })
 if(records.length>10000)fail('EXPORT_TOO_LARGE',`This report contains ${records.length} records. Narrow its filters.`,413)
 const groups:Row[]=data.filter(r=>r.row_kind==='group').map(r=>JSON.parse(r.data))
 const totals:Row=Object.fromEntries(d.totals.map(key=>[key,sum(records.map(r=>valueOf(r,key)))]))
 // Every result, grouped figure and selected export comes from the same unpaged statement.
 const current=await savedReport(c,saved.id)
 if(current.version!==saved.version)fail('REPORT_CHANGED','This report changed. Refresh before reading it.',409)
 const withheld=Number(JSON.parse(data.find(r=>r.row_kind==='meta')!.data).withheld)
 const report={id:saved.id,name:saved.name,version:saved.version,definition:d,asOf:c.now,timezone:s.timezone,count:records.length,withheld:{confidentialStaffNotes:withheld,statement:`${withheld} confidential staff notes withheld`},totals,groups,rows:records.map(r=>Object.fromEntries(d.columns.map(key=>[key,valueOf(r,key)])))}
 return {report,entries:records.map(row=>entries.get(row.id)??[])}
}
function sum(values:unknown[]) {
 if(values.some(v=>v!==null&&v!==''&&!Number.isFinite(Number(v))))fail('REPORT_AMOUNT','A total contains a nonnumeric value.',400)
 const whole=values.every(v=>v===null||Number.isSafeInteger(Number(v)))
 if(whole){const n=values.reduce<bigint>((total,v)=>total+BigInt(String(v??0)),0n);return integer(Number(n),'Report total',-Number.MAX_SAFE_INTEGER)}
 const n=values.reduce<number>((total,v)=>total+Number(v??0),0);if(!Number.isFinite(n))fail('REPORT_AMOUNT','The total is outside the numeric range.',400);return n
}
