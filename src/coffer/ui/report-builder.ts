import { manager } from '../auth'
import { all, choice, type Context, type Row } from '../db'
import { BUILDER_TYPES, builderFields, type Definition, type BuilderField } from '../report-builder/definition'
import { groupColumn, readBuilderResults, type GiftEntry } from '../report-builder/read'
import { savedReport, savedReports } from '../report-builder/store'
import { EXPORT_TYPES } from '../exports-records'
import { SOLICITATION_FILTERS } from '../solicitation-filter'
import { acknowledgmentFilterFields } from './acknowledgment-filters'
import { area, box, e, field, form, select } from './common'

const label=(key:string)=>key.replace(/_/g,' ')
const comparisons:[string,string][]=[['eq','Equals'],['neq','Does not equal'],['contains','Contains'],['gt','Greater than'],['gte','At least'],['lt','Less than'],['lte','At most'],['empty','Not set'],['notEmpty','Is set']]
const entryLabels:Record<string,string>={received_on:'ledger date',month:'ledger month',fund:'allocation fund'}
type Filter=Definition['filters'][number]
const isLedgerDateFilter=(f:Filter)=>f.field==='received_on'||f.field==='month'
function describeFilter(f:Filter) {
 const comparison=comparisons.find(([op])=>op===f.operator)![1].toLowerCase()
 return [entryLabels[f.field]??label(f.field),comparison,f.value].join(' ').trim()
}
function dateScope(d:Definition) {
 const dates:string[]=[]
 if(d.from&&d.through)dates.push(d.from+' through '+d.through)
 else if(d.from)dates.push('From '+d.from)
 else if(d.through)dates.push('Through '+d.through)
 dates.push(...d.filters.filter(isLedgerDateFilter).map(describeFilter))
 if(d.acknowledgment?.ackFrom)dates.push('Thank-you from '+d.acknowledgment.ackFrom)
 if(d.acknowledgment?.ackThrough)dates.push('Thank-you through '+d.acknowledgment.ackThrough)
 return dates.map(e).join('<br>')||'All dates'
}
function savedItem(report:{id:string;name:string;definition:Definition},current:string) {
 const {id,name,definition:d}=report
 const link=`/app/reports/builder?id=${e(id)}`
 if(d.recordType!=='gifts')return `<li><a href="${link}">${e(name)}</a> · ${e(d.recordType)}</li>`
 const days=d.columns.includes('received_on')?'exact dates':d.columns.includes('month')?'month only':'no dates'
 return `<li><a href="${link}#report-results"${id===current?' aria-current="page"':''}>${e(name)}</a>${id===current?' (open)':''} · gifts
  <span class="muted">· ${d.columns.includes('id')?'ID':'no ID'} · ${days}</span><br>${dateScope(d)}</li>`
}
function choices(title:string,name:string,fields:BuilderField[],selected:string[]) {
 return `<fieldset><legend>${e(title)}</legend><div class="fields">${fields.map(f=>`<label><input type="checkbox" name="${e(name)}" value="${e(f.key)}"${selected.includes(f.key)?' checked':''}> ${e(f.label)}</label>`).join('')}</div></fieldset>`
}
function editor(d:Definition,fields:BuilderField[],name:string,id='',version=0) {
 const filterRows=[...d.filters,{field:'',operator:'eq',value:''},{field:'',operator:'eq',value:''}]
 const entryFields=d.recordType==='gifts'?fields.map(f=>({...f,label:entryLabels[f.key]??f.label})):fields
 const ack=new URL('https://coffer.invalid');ack.search=new URLSearchParams(d.acknowledgment).toString()
 return form('report.save',`${field('Report name','name','text',name,'required maxlength="120"')}
 <div class="fields">${field('From','from','date',d.from)}${field('Through','through','date',d.through)}${select('Solicitation restriction','solicitation',SOLICITATION_FILTERS,d.solicitation)}</div>
 ${d.recordType==='gifts'?'<p>Both dates count. A reversal falls on its own ledger date. <strong>Received on</strong> keeps the original gift date. Include <strong>month</strong> to see the selected ledger months in your download.</p>':''}
 <details open><summary>Columns</summary>${choices('Included columns','columns',fields,d.columns)}</details>
 <details><summary>Grouping and totals</summary>${choices('Group by','groupBy',entryFields,d.groupBy)}${choices('Total numeric fields','totals',fields.filter(f=>f.numeric),d.totals)}</details>
 <details><summary>Record filters</summary><p>All filters must match. Money comparisons use exact cents. Custom values use their recorded types.</p>
 ${d.recordType==='gifts'?'<p>Ledger date (YYYY-MM-DD), ledger month (YYYY-MM) and allocation fund select entries first. Filter by <strong>amount cents</strong> to compare their sum for each gift. Use a minus sign for a negative amount.</p>':''}
 ${filterRows.map((f,i)=>`<div class="fields">${select('Filter '+(i+1)+' field','filterField',[['','No filter'],...entryFields.map(f=>[f.key,f.label] as [string,string])],f.field)}${select('Filter '+(i+1)+' comparison','filterOperator',comparisons,f.operator)}${field('Filter '+(i+1)+' value','filterValue','text',f.value)}</div>`).join('')}</details>
 ${d.recordType==='gifts'?`<details><summary>Gift thank-you filters</summary><div class="fields">${acknowledgmentFilterFields(ack)}</div></details>`:''}
 <p>Changing the definition clears member sharing and pauses its schedules. Review each disclosure again.</p>`,id?'Save definition':'Create report',{reportId:id,version,recordType:d.recordType})
}
const calendarDay=(day:string)=>`<time datetime="${e(day)}" style="white-space:nowrap">${e(day)}</time>`
function entryNote(lines:GiftEntry[],showAmount:boolean) {
 if(!lines.some(line=>line.kind!=='gift'&&line.kind!=='in_kind'))return ''
 return lines.map(line=>{
  const kind=line.kind==='reversal'?'Reversal':line.kind==='gift'?'Gift':'Adjustment'
  return `<br>${kind} on ${calendarDay(line.day)}${showAmount?` (${e(line.cents)} cents)`:''}`
 }).join('')
}
function table(columns:string[],rows:Row[],titles:Record<string,string>={},entries?:GiftEntry[][]) {
 if(!rows.length)return '<p>No matching records.</p>'
 const title=(key:string)=>e(titles[key]??label(key))
 const cell=(row:Row,i:number,key:string)=>{
  const value=row[key]
  if(entries&&key==='received_on'){
   const note=entryNote(entries[i],columns.includes('amount_cents'))
   return `<td data-label="${title(key)}"><strong>${calendarDay(value)}</strong>${note}</td>`
  }
  return `<td data-label="${title(key)}">${e(typeof value==='object'&&value!==null?JSON.stringify(value):value)}</td>`
 }
 return `<div class="scroll"><table class="stack"><thead><tr>${columns.map(k=>`<th>${title(k)}</th>`).join('')}</tr></thead><tbody>${rows.map((row,i)=>`<tr>${columns.map(k=>cell(row,i,k)).join('')}</tr>`).join('')}</tbody></table></div>`
}
function groups(d:Definition,rows:Row[]) {
 if(!d.groupBy.length||!rows.length)return ''
 const gifts=d.recordType==='gifts',titles:Record<string,string>=gifts?{...entryLabels}:{}
 const keys=d.groupBy.map(key=>{
  const column=groupColumn(d,key)
  if(column!==key){
   titles[column]=label(key)+(gifts?' per gift':' per record')
   titles[key]='total '+label(key)
  }
  return column
 })
 const note=gifts&&d.groupBy.some(k=>entryLabels[k])?'<p>Amounts follow each dated allocation. One gift can appear in several groups, so use the overall gift count. Gross and adjustment figures can also repeat.</p>':''
 return `<h3>Groups</h3>${note}${table([...keys,'count',...d.totals],rows,titles)}`
}
function giftScope(d:Definition,count:number) {
 const filters=d.filters.filter(f=>!isLedgerDateFilter(f)).map(f=>e(describeFilter(f)))
 return `<p><strong>${dateScope(d)}</strong> · ${count} original ${count===1?'gift':'gifts'}</p>
  ${filters.length?`<p>Record filters · ${filters.join(' · ')}</p>`:''}
  <p>${d.from&&d.through?'From and Through include both days. ':''}A reversal reduces the total on its own date. The gift stays on its original date. Lifetime giving includes both entries. Property values are separate.</p>`
}
function dateGuide(d:Definition) {
 const days=d.columns.includes('received_on'),ids=d.columns.includes('id')
 const monthly=d.columns.includes('month')||d.groupBy.includes('month')||d.filters.some(f=>f.field==='month')
 const hint=monthly?'A ledger month alone cannot tell you the day. ':''
 const match=ids?'Match the full ID in <a href="#original-gifts">Original gifts</a>.':'Rows in <a href="#original-gifts">Original gifts</a> have no ID to match.'
 const other=days&&ids?'<a href="#saved-reports">Compare saved reports</a>':'Look in <a href="#saved-reports">Saved reports</a> for the same filters with ID and exact dates.'
 return `<p>${hint}${match} ${other}</p>`
}
function originalGifts(d:Definition,count:number) {
 const heading='<h3 id="original-gifts">Original gifts</h3>'
 if(!count)return `${heading}<p>All filters apply together. Check the entry date against the period and any month or day filters.</p>`
 const detail=d.columns.includes('received_on')
  ?'The original gift date can fall outside the period. Selected reversals and adjustments show their own dates below it.'
  :'These rows omit the original and correction dates.'
 return `${heading}<p>${detail} <a href="#report-results">Check report filters</a></p>`
}
function totals(d:Definition,values:Row) {
 return Object.entries(values).map(([key,value])=>{
  if(d.recordType!=='gifts'||key!=='amount_cents')return `${e(label(key))} <strong>${e(value)}</strong>`
  // Keep the dollar label exact even at the integer-cent limit.
  const cents=BigInt(Math.abs(value))
  const amount=(value<0?'-':'')+'$'+(cents/100n).toLocaleString('en-US')+'.'+String(cents%100n).padStart(2,'0')
  return `Period total <strong>${amount}</strong> (<strong>${e(value)}</strong> cents)`
 }).join(' · ')
}
export async function builderPage(c:Context,url:URL) {
 const boss=manager(c.actor),reports=await savedReports(c),id=url.searchParams.get('id')||'',r=id?await savedReport(c,id):null
 const type=r?.definition.recordType??choice(url.searchParams.get('recordType')||'gifts',BUILDER_TYPES,'record type'),fields=await builderFields(c,type)
 const list=box('Saved reports',reports.length?`
  ${r?.definition.recordType==='gifts'?`<p><a href="#report-results">Go to ${e(r.name)}</a></p>`:''}
  <ul class="list">${reports.map(r=>savedItem(r,id)).join('')}</ul>`:'<p>No saved reports have been shared with you yet.</p>','saved-reports')
 if(!r){
  const d:Definition={schemaVersion:1,recordType:type,columns:type==='gifts'?['id','received_on','fund','amount_cents','month']:['id',fields.some(f=>f.key==='name')?'name':'donor_id'],groupBy:type==='gifts'?['fund','month']:[],totals:type==='gifts'?['amount_cents']:[],filters:[],from:'',through:'',acknowledgment:{},solicitation:''}
  return `${list}${boss?box('Build a report',`<form method="get" action="/app/reports/builder"><div class="fields">${select('Record type','recordType',BUILDER_TYPES.map(t=>[t,label(t)] as [string,string]),type)}</div><button>Choose record type</button></form>${editor(d,fields,'')}`)+box('Import a definition',`<form method="post" action="/app/actions" enctype="multipart/form-data"><input type="hidden" name="command" value="report.import">${field('Imported report name','name','text','','required maxlength="120"')}<label>Report JSON file<input type="file" name="definitionFile" accept="application/json,.json" required></label><button>Import report</button></form>`):''}`
 }
 const {report:data,entries}=await readBuilderResults(c,url),query=new URLSearchParams({report:'builder',id:r.id})
 const gifts=type==='gifts',d=data.definition
 const results=box(r.name,`${gifts?giftScope(d,data.count):`<p>${data.count} ${e(type)}</p>`}
  <p>${totals(d,data.totals)}</p>
  <p>Version ${data.version} · As of ${e(data.asOf)} · ${e(data.timezone)} · ${e(data.withheld.statement)}.</p>
  ${gifts?`<p>Bookmark this report to return. Results are live, so recheck the version, <strong>As of</strong> time and filters.</p>
  ${data.count?dateGuide(d):''}`:''}
  ${groups(d,data.groups)}
  ${gifts?originalGifts(d,data.count):''}
  ${table(d.columns,data.rows,gifts?{received_on:'original gift date',month:'ledger month'}:{},gifts?entries:undefined)}
  ${gifts?'<p><a href="#report-results">Back to report filters</a> · <a href="#saved-reports">Saved reports</a></p>':''}`,gifts?'report-results':'')
 if(!boss)return list+results
 const shares=await all(c,'SELECT s.*,o.display_name FROM cf_report_shares s LEFT JOIN oa_operators o ON o.id=s.operator_id WHERE report_id=?',r.id),members=await all(c,"SELECT id,display_name FROM oa_operators WHERE status='active' AND role IN ('owner','admin','member') ORDER BY display_name")
 const recordLink=(t:string)=>`<a href="/api/coffer/exports/${t}.csv?${e(query.toString())}">${e(t)} CSV</a>`
 const downloads=box('Download report records',`
  <p><a href="?id=${e(r.id)}&download=csv">Download CSV</a> · <a href="?id=${e(r.id)}&download=xlsx">Download Excel</a> · <a href="?id=${e(r.id)}&download=json">Export JSON definition</a></p>
  ${gifts?`<p>CSV and Excel use the selected columns, one row per original gift. Keep the filename for the report version and download time. A month alone cannot identify a reversal day. ${d.columns.includes('received_on')?'Check the dates under <a href="#original-gifts">Original gifts</a>.':'Look in <a href="#saved-reports">Saved reports</a> for matching filters with <strong>received on</strong> (exact dates).'}</p>
  <p>${recordLink('gifts')} uses the same period and filters with all standard gift columns. ${recordLink('constituents')} lists the distinct constituents behind them.</p>
  <p>Sum <strong>amount_cents</strong> for the period. <strong>adjustment_cents</strong> is that amount minus the original gross. Adding it again counts the difference twice. <strong>refunded_cents</strong> covers imported refunds only. A list export shows lifetime gift balances.</p>`:''}
  <p>${gifts?'Lifetime records for those constituents':'Record types'} · ${EXPORT_TYPES.filter(t=>!gifts||!['gifts','constituents'].includes(t)).map(recordLink).join(' · ')}.</p>
  <p>${gifts?'':'Other record types include lifetime history for the report’s constituents. '}Downloads exclude confidential notes, credentials and payment details.</p>
  <p><a href="/app/report-exports">Export records from other reports</a></p>`)
 const settings=box('Report settings',form('report.share',select('Member','operatorId',members.map(o=>[o.id,o.display_name] as [string,string]),'','aria-label="Member"')+'<label><input type="checkbox" name="reviewed" value="yes" required> I approve disclosure of this definition and its current report to this member.</label>','Share report',{reportId:r.id,version:r.version})+shares.map(s=>`<p>Shared with ${e(s.display_name??'Former member')}.</p>${form('report.revoke','','Revoke sharing',{reportId:r.id,version:r.version,operatorId:s.operator_id})}`).join('')+`<p><a href="/app/report-schedules?reportPath=${encodeURIComponent('/app/reports/builder?id='+r.id)}">Schedule this report</a></p>`,'report-settings')
 return `${list}${results}${downloads}${box('Edit definition',editor(r.definition,fields,r.name,r.id,r.version))}${settings}`
}
