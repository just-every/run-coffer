import { constituentReportNames } from './report-builder/constituent-names'
import { acknowledgmentPredicate } from './acknowledgment-filters'
import { one, today, type Context } from './db'
import { exportRecords } from './exports-records'
import type { ExportSelection } from './exports-selection'
import { solicitationFilterSql } from './solicitation-filter'
import { dateField, fieldSql } from './report-builder/definition'
import { savedReport } from './report-builder/store'

// Project each original once, *before* applying record filters. A single gift can
// have several dated entries, each split across several funds. Keep the original
// received_on and gross, but use only selected movements for the money and splits.
function periodGifts(base:string) {
 const fields:Record<string,string>={
  amount_cents:'p.amount_cents',
  adjustment_cents:'p.amount_cents-b.gross_cents',
  allocations:'p.allocations',
  fund:'COALESCE(p.single_fund,b.fund)',
 }
 const columns=exportRecords.gifts.columns.map(k=>fields[k]?`${fields[k]} AS ${k}`:`b.${k}`)
 return `SELECT ${columns.join(',')} FROM (${base}) b JOIN (
  SELECT gift_id,SUM(cents) AS amount_cents,CASE WHEN MIN(fund)=MAX(fund) THEN MIN(fund) END AS single_fund,
   json_group_array(json_object('fund',fund,'campaign_id',campaign_id,'amount_cents',cents,'net_cents',cents)) AS allocations
  FROM (SELECT gift_id,fund,campaign_id,SUM(amount_cents) AS cents FROM builder_period_entries GROUP BY gift_id,fund,campaign_id)
  GROUP BY gift_id
 ) p ON p.gift_id=b.id`
}

export async function savedBuilderRecordSelection(c:Context,url:URL):Promise<ExportSelection> {
 const report=await savedReport(c,url.searchParams.get('id')||''),d=report.definition
 const timezone=String((await one(c,'SELECT timezone FROM cf_settings WHERE id=1'))!.timezone),day=today(timezone,new Date(c.now))
 const names=d.recordType==='constituents'?await constituentReportNames(c):null
 const params:unknown[]=[report.id,report.version,...(names?.params??[])],clauses:string[]=[],periodClauses:string[]=[],periodParams:unknown[]=[],recordParams:unknown[]=[]
 const gift=d.recordType==='gifts',donor=d.recordType==='constituents'?'r.id':'r.donor_id'
 const dated=gift?'l.received_on':`substr(r.${dateField[d.recordType]},1,10)`
 const dateClauses=gift?periodClauses:clauses,dateParams=gift?periodParams:recordParams
 if(d.from){dateClauses.push(dated+'>=?');dateParams.push(d.from)}
 if(d.through){dateClauses.push(dated+'<=?');dateParams.push(d.through)}
 const operators:Record<string,string>={eq:'=',neq:'<>',gt:'>',gte:'>=',lt:'<',lte:'<='}
 for(const f of d.filters){
  const movement=gift&&['fund','received_on','month'].includes(f.field),target=movement?periodClauses:clauses,values=movement?periodParams:recordParams
  const column=movement?`l.${f.field}`:fieldSql(f.field)
  if(f.operator==='empty'||f.operator==='notEmpty')target.push(`COALESCE(${column},'')${f.operator==='empty'?'=':'<>'}''`)
  else if(f.operator==='contains'){target.push(`instr(lower(CAST(${column} AS TEXT)),lower(?))>0`);values.push(f.value)}
  else{target.push(`${typeof f.value==='number'?`CAST(${column} AS NUMERIC)`:column}${operators[f.operator]}?`);values.push(f.value)}
 }
 if(d.solicitation)clauses.push(solicitationFilterSql(donor,`'${d.solicitation}'`,`'${day}'`))
 if(gift){const u=new URL(url);u.search=new URLSearchParams(d.acknowledgment).toString();const ack=acknowledgmentPredicate(u,'l.gift_id');clauses.push(ack.sql);recordParams.push(...ack.params)}
 params.push(...periodParams,...recordParams)
 const spec=exportRecords[d.recordType],query=spec.query.replaceAll('JOIN members m','JOIN builder_population m'),base=names?names.project(query):query
 const records=gift?periodGifts(base):`SELECT base.*,substr(base.${dateField[d.recordType]},1,7) AS month${d.recordType==='constituents'?',base.id AS donor_id':''} FROM (${base}) base`
 const periodEntries=`SELECT l.* FROM (SELECT f.id,f.gift_id,f.donor_id,f.kind,f.received_on,f.fund,f.campaign_id,f.amount_cents,substr(f.received_on,1,7) AS month FROM cf_fund_ledger f UNION ALL SELECT id,id,donor_id,'in_kind',received_on,fund,NULL,0,substr(received_on,1,7) FROM cf_in_kind_current) l WHERE ${periodClauses.join(' AND ')||'1'}`
 const entries=gift?`SELECT l.* FROM builder_period_entries l JOIN builder_records r ON r.id=l.gift_id WHERE ${clauses.join(' AND ')||'1'}`:`SELECT r.* FROM builder_records r WHERE ${clauses.join(' AND ')||'1'}`
 return {source:'report',savedId:null,timezone,year:0,through:d.through,scoreCurrentSql:'1',reportType:d.recordType,
  ctes:`config AS (SELECT timezone,name_defaults,EXISTS(SELECT 1 FROM cf_saved_reports WHERE id=? AND version=?)${names?' AND '+names.guard:''} AS selection_current FROM cf_settings WHERE id=1),
   ${names?.ctes??''}
   selected_list AS (SELECT NULL AS name,NULL AS version),filters AS (SELECT '{}' AS definition),
   builder_population AS MATERIALIZED (SELECT id FROM cf_donors d WHERE erased_at IS NULL AND NOT EXISTS(SELECT 1 FROM cf_donor_merges m WHERE m.donor_id=d.id)),
   ${gift?`builder_period_entries AS MATERIALIZED (${periodEntries}),`:''}
   builder_records AS MATERIALIZED (${records}),report_entries AS MATERIALIZED (${entries}),
   members AS MATERIALIZED (SELECT DISTINCT donor_id AS id FROM report_entries)`,params,
  selection:{source:'report',report:'builder',parameters:{id:report.id,version:report.version,recordType:d.recordType,from:d.from,through:d.through}},
  reportRecordQuery:gift?'SELECT * FROM builder_records WHERE id IN(SELECT gift_id FROM report_entries)':undefined,
  reportTotalsSql:gift?"(SELECT json_object('amount_cents',COALESCE(SUM(amount_cents),0),'count',COUNT(DISTINCT gift_id)) FROM report_entries)":undefined}
}
