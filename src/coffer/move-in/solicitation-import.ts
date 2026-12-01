import { all, event, sha256, sql, today, type Context, type Row, type Stmt } from '../db'
import { settings } from '../settings'
import { consentChannels, hasCrmPreferences } from './crm-preferences'
import type { Effect, Plan } from './plan'
import type { Difference } from './reconcile'
import { snapshot, type Kind } from './tables'
import type { Located, ParsedCommunicationTag, ParsedImport, ParsedWithdrawal } from './types'

type PreferenceStatus = NonNullable<ParsedWithdrawal['status']>
const preferenceStatuses = {granted:'grants',withdrawn:'withdrawals',unknown:'unknown'}

export function channelPreferenceCounts(rows:ParsedWithdrawal[], kept:ReadonlyMap<string,PreferenceStatus> = new Map()) {
 const counts:Record<string,number>={}
 for(const row of rows) {
  const key=`${row.channel}:${kept.get(row.externalId)??row.status??'withdrawn'}`
  counts[key]=(counts[key]??0)+1
 }
 return counts
}

export function channelPreferenceReconciliation(source:Record<string,number>, current:Record<string,number>):Difference[] {
 return consentChannels.flatMap(channel=>Object.entries(preferenceStatuses).map(([status,label])=>{
  const id=`${channel}:${status}`, sourceCount=source[id]??0, cofferCount=current[id]??0
  return {scope:'restriction',key:`${channel} ${label}`,sourceCount,cofferCount,sourceCents:null,cofferCents:0,matches:sourceCount===cofferCount}
 }))
}

/** Distinct source IDs may resolve to the same donor after a merge. A review
 * must resolve competing writes before any part can establish a preference. */
export function checkCommunicationWrites(plan:Plan, planned:Map<string,string>) {
 for(const effect of plan.effects) {
  if(!effect.owned||(effect.kind!=='consent'&&effect.kind!=='solicitation'))continue
  const key=JSON.stringify([effect.donorId,effect.kind,effect.row.channel]), previous=planned.get(key)
  if(previous&&(effect.kind==='solicitation'||previous!==effect.row.status)) {
   const preference=effect.kind==='consent'?`${effect.row.channel} preferences`:'solicitation restrictions'
   plan.diagnostics.push({...effect.location,severity:'error',code:'MERGED_PREFERENCE_CONFLICT',message:`These source records resolve to the same Coffer constituent and would write competing ${preference}. Review and record the current decision on that constituent, then preview these files again.`})
  }
  planned.set(key,effect.row.status??'restriction')
 }
}

type Add=(kind:Kind,entity:Located&{externalId:string},row:Row,match?:string,donorId?:string|null,relatedId?:string|null)=>Promise<string>
type Read=(c:Context,plan:Plan,query:string,params?:unknown[])=>Promise<Row[]>
export async function planSolicitationImports(c:Context,parsed:ParsedImport,plan:Plan,existing:Map<string,Row>,add:Add,read:Read) {
 const restrictions=parsed.solicitations??[], withdrawals=parsed.channelWithdrawals??[]
 if(!restrictions.length&&!withdrawals.length)return
 const preserve=hasCrmPreferences(parsed.source)
 const ids=[...new Set([...restrictions,...withdrawals].map(r=>plan.donorIds.get(r.donorExternalId)).filter(Boolean))]
 const [current,consents,sequence]=await Promise.all([
  read(c,plan,`SELECT ${snapshot('solicitation')} AS snapshot FROM cf_solicitation n WHERE donor_id IN (SELECT value FROM json_each(?)) ORDER BY donor_id`,[JSON.stringify(ids)]),
  read(c,plan,`SELECT ${snapshot('consent')} AS snapshot FROM cf_consents n WHERE donor_id IN (SELECT value FROM json_each(?)) AND id=(SELECT MAX(id) FROM cf_consents WHERE donor_id=n.donor_id AND channel=n.channel) ORDER BY id`,[JSON.stringify(ids)]),
  read(c,plan,"SELECT json_object('id',COALESCE(MAX(id),0)) AS snapshot FROM cf_consents"),
 ])
 const day=today((await settings(c)).timezone,new Date(c.now))
 const previous=new Map([...existing.values()].map(r=>[`${r.kind}:${r.native_id}`,r.snapshot]))
 const currentRestrictions=new Map(current.map(r=>[r.donor_id,r]))
 const currentConsents=new Map(consents.map(r=>[`${r.donor_id}:${r.channel}`,r]))
 const conflict=(row:Located,message:string)=>plan.diagnostics.push({...row.location,severity:'error',code:'SOLICITATION_CHANGED',message})
 const kept=(row:Located,message:string)=>plan.diagnostics.push({...row.location,severity:'warning',code:'PREFERENCE_KEPT',message})
 for(const r of restrictions) {
  const donorId=plan.donorIds.get(r.donorExternalId)??'', held=currentRestrictions.get(donorId)
  if(held) {
   const fromSource=JSON.stringify(held)===previous.get(`solicitation:${donorId}`)
   if(preserve) {
    if(held.type==='none')plan.clearedRestrictions.add(r.donorExternalId)
    if(!fromSource)kept(r,`Constituent ${r.donorExternalId}: keeping the current solicitation decision recorded in Coffer.`)
    else if(held.type!==r.type||held.channels!==JSON.stringify(r.channels)||held.max_asks!==r.maxAsks)conflict(r,`Constituent ${r.donorExternalId}: the source solicitation restriction changed. Review and record the current restriction on the constituent in Coffer.`)
    continue
   }
   if(!fromSource)conflict(r,`Constituent ${r.donorExternalId} has a staff-edited or separately recorded restriction. The import cannot replace it; resolve the source and current restriction explicitly.`)
  }
  await add('solicitation',r,{donor_id:donorId,version:1,type:r.type,period:'rolling-12-months',starts_on:r.sourceOn||day,ends_on:null,channels:JSON.stringify(r.channels),max_asks:r.maxAsks,source:'import',source_ref:`${parsed.source}:${r.donorExternalId}`,source_on:r.sourceOn||day,recorded_at:c.now,recorded_by_id:c.actor.id,recorded_by_name:c.actor.name},undefined,donorId)
 }
 let next=Number(sequence[0].id)
 for(const r of withdrawals) {
  const donorId=plan.donorIds.get(r.donorExternalId)??''
  const held=currentConsents.get(`${donorId}:${r.channel}`), status=r.status??'withdrawn'
  if(held) {
   const fromSource=JSON.stringify(held)===previous.get(`consent:${held.id}`)
   if(preserve) {
    if(held.status!==status)plan.keptPreferences.set(r.externalId,held.status)
    if(!fromSource)kept(r,`Constituent ${r.donorExternalId}: keeping the current ${r.channel} decision recorded in Coffer.`)
    else if(held.status!==status&&status!=='unknown')conflict(r,`Constituent ${r.donorExternalId}: the source ${r.channel} preference changed. Review and record the current preference on the constituent in Coffer.`)
    continue
   }
   if(!fromSource)conflict(r,`Constituent ${r.donorExternalId} has a newer or separately recorded ${r.channel} preference. The import cannot overwrite it.`)
  }
  await add('consent',r,{id:++next,donor_id:donorId,channel:r.channel,status,method:`${parsed.source} export`,evidence:`Imported source preference: ${r.codes.join('; ')}${r.sourceOn?'':' (source date unknown)'}`,captured_on:r.sourceOn||day,recorded_at:c.now,recorded_by:c.actor.name},undefined,donorId)
 }
}

export function solicitationImportHistory(c:Context,effects:Effect[],source:string,jobId:string):Stmt[] {
 const history:unknown[][]=[], audit:unknown[][]=[]
 for(const e of effects) {
  if(!e.owned||(e.kind!=='solicitation'&&e.kind!=='consent'))continue
  const r=e.row
  if(e.kind==='solicitation') {
   const answer={type:r.type,startsOn:r.starts_on,endsOn:r.ends_on,channels:JSON.parse(r.channels),maxAsks:r.max_asks,period:r.type==='limit'?'rolling-12-months':null,source:'import',sourceRef:r.source_ref,sourceOn:r.source_on,actorId:c.actor.id,actorName:c.actor.name,at:c.now}
   history.push([r.donor_id,r.version,JSON.stringify(answer)])
  }
  audit.push(event(c,e.kind==='solicitation'?'solicitation.import':'consent.import','donor',r.donor_id,r.donor_id,{jobId,source,version:r.version??null,channel:r.channel??null,sourceOn:r.source_on??r.captured_on,importedAt:c.now}).params)
 }
 const columns=(length:number)=>Array.from({length},(_,i)=>`json_extract(value,'$[${i}]')`).join(',')
 return [
  ...(history.length?[sql(`INSERT INTO cf_solicitation_history SELECT ${columns(3)} FROM json_each(?)`,JSON.stringify(history))]:[]),
  ...(audit.length?[sql(`INSERT INTO cf_events(at,actor_id,actor_name,actor_role,action,subject_kind,subject_id,donor_id,detail) SELECT ${columns(9)} FROM json_each(?)`,JSON.stringify(audit))]:[]),
 ]
}

export async function communicationTagWrites(c:Context,tags:ParsedCommunicationTag[],donorIds:Map<string,string>,source:string,jobId:string):Promise<Stmt[]> {
 if(!tags.length)return []
 const targets=new Map(tags.map(({donorExternalId,code})=>{
  const donorId=donorIds.get(donorExternalId)!
  return [JSON.stringify([donorId,code]),{donorId,tag:code}] as const
 }))
 const rows=JSON.stringify(await Promise.all([...targets].map(async ([key,target])=>({
  ...target, key:await sha256(key), definitionKey:await sha256(target.tag),
 }))))
 // Use the same custody as custom-field tags so erasure and guarded undo cover both.
 const missing=`WITH candidates AS (
  SELECT json_extract(value,'$.donorId') AS donor_id,json_extract(value,'$.tag') AS tag,
   json_extract(value,'$.key') AS source_key,json_extract(value,'$.definitionKey') AS definition_key FROM json_each(?)
 ), missing AS (
  SELECT * FROM candidates c WHERE NOT EXISTS(SELECT 1 FROM cf_donor_tags t WHERE t.donor_id=c.donor_id AND t.tag=c.tag)
   AND NOT EXISTS(SELECT 1 FROM cf_move_in_records r WHERE r.source=? AND r.kind='customTag' AND r.source_key=c.source_key)
 )`
 return [
  sql(`${missing} INSERT INTO cf_move_in_records(source,kind,source_key,native_id,content_hash,job_id,owned,snapshot)
   SELECT DISTINCT ?,'customTagDefinition',definition_key,tag,definition_key,?,1,json_object('name',tag,'category',NULL,'version',1)
   FROM missing m WHERE NOT EXISTS(SELECT 1 FROM cf_tag_definitions d WHERE d.name=m.tag)`,rows,source,source,jobId),
  sql(`INSERT OR IGNORE INTO cf_tag_definitions(name) SELECT native_id FROM cf_move_in_records WHERE job_id=? AND kind='customTagDefinition'`,jobId),
  sql(`${missing} INSERT INTO cf_move_in_records(source,kind,source_key,native_id,content_hash,job_id,owned,donor_id,snapshot)
   SELECT ?,'customTag',source_key,donor_id,source_key,?,1,donor_id,json_object('tag',tag,'created_at',?,'created_by',?,'communicationCode',tag) FROM missing`,rows,source,source,jobId,c.now,c.actor.name),
  sql(`INSERT OR IGNORE INTO cf_donor_tags(donor_id,tag,created_at,created_by)
   SELECT r.donor_id,json_extract(r.snapshot,'$.tag'),?,? FROM cf_move_in_records r
   WHERE r.job_id=? AND r.kind='customTag' AND r.source_key IN(SELECT json_extract(value,'$.key') FROM json_each(?))`,c.now,c.actor.name,jobId,rows),
 ]
}

/** Count source-referenced identities once even when several channel flags are present. */
export async function restrictionReconciliation(c:Context,source:string,report:Row) {
 const expected=report.restrictionSource
 if(!expected)return []
 const mappings=await all(c,"SELECT source_key,native_id FROM cf_move_in_records WHERE source=? AND kind='donor'",source)
 const bySourceKey=new Map(mappings.map(row=>[row.source_key,row.native_id]))
 const resolved=new Map(await Promise.all((expected.donorIds as string[]).map(async key=>[key,bySourceKey.get(await sha256(key))] as const)))
 const ids=JSON.stringify([...new Set(resolved.values())].filter(Boolean))
 const [actual,withdrawn]=await Promise.all([
  all(c,"SELECT donor_id FROM cf_solicitation WHERE type<>'none' AND donor_id IN (SELECT value FROM json_each(?))",ids),
  all(c,"SELECT donor_id,channel FROM cf_consents n WHERE donor_id IN (SELECT value FROM json_each(?)) AND status='withdrawn' AND id=(SELECT MAX(id) FROM cf_consents WHERE donor_id=n.donor_id AND channel=n.channel)",ids),
 ])
 const restricted=new Set(actual.map(r=>r.donor_id)), channelKeys=new Set(withdrawn.map(r=>`${r.donor_id}:${r.channel}`)), anyWithdrawal=new Set(withdrawn.map(r=>r.donor_id))
 const count=(keys:string[],matches:(id:string)=>boolean)=>new Set(keys.map(key=>resolved.get(key)).filter((id):id is string=>!!id&&matches(id))).size
 const row=(key:string,count:number,actual:number)=>({scope:'restriction',key,sourceCount:count,cofferCount:actual,sourceCents:null,cofferCents:0,matches:count===actual})
 const rows=[row('Restricted constituents',expected.donorIds.length,count(expected.donorIds,id=>restricted.has(id)||anyWithdrawal.has(id))),
  row('Solicitation restrictions',expected.solicitationIds.length,count(expected.solicitationIds,id=>restricted.has(id)))]
 if(report.preferenceCounts&&Array.isArray(report.previewNativeDonors)) {
  const current=await all(c,`SELECT channel,status,count(*) AS n FROM cf_consents n
   WHERE donor_id IN (SELECT value FROM json_each(?))
   AND id=(SELECT MAX(id) FROM cf_consents WHERE donor_id=n.donor_id AND channel=n.channel)
   GROUP BY channel,status`,JSON.stringify(report.previewNativeDonors))
  return [...rows,...channelPreferenceReconciliation(report.preferenceCounts,Object.fromEntries(current.map(r=>[`${r.channel}:${r.status}`,r.n])))]
 }
 return [...rows,...consentChannels.map(channel=>{const sourceRows=expected.withdrawals.filter((r:Row)=>r.channel===channel);return row(`${channel} withdrawals`,sourceRows.length,count(sourceRows.map((r:Row)=>r.donorExternalId),id=>channelKeys.has(`${id}:${channel}`)))})]
}
