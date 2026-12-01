import { requireRole } from './auth'
import { all, CofferError, commit, date, event, fail, guard, id, newId, one, sql, text, type Context, type Row, type Stmt } from './db'
import { exportSelection } from './exports-selection'
import { listMembers } from './list-members'
import { retentionRecordSelection } from './retention'
import { askFlag, phoneHolds } from './solicitation-tasks'
import { prepareSolicitationRun, solicitationRunGuards } from './solicitation'

/** Explicit creation of ordinary owned calls, never an outbound contact. */
export async function listTasksCommand(c:Context,command:string,p:Row):Promise<Row|undefined>{
 if(command==='retention.tasks'){
  try{return await retentionTasks(c,p)}
  catch(error){
   if(!(error instanceof CofferError)||error.code!=='RETENTION_TASK_EXISTS')throw error
   return retentionTasks(c,p)
  }
 }
 if(command!=='list.tasks')return
 requireRole(c.actor,['owner','admin'],'create list call tasks')
 const listId=id(p.listId,'Saved list'),version=Number(p.version),ownerId=id(p.ownerId,'Task owner'),due=date(p.dueOn,'Due date'),reason=text(p.reason,'Call reason',1000),isAsk=askFlag(p)
 const list=await one(c,'SELECT version FROM cf_saved_lists WHERE id=?',listId)
 if(!list||list.version!==version)fail('VERSION','The saved list changed.')
 const members=await listMembers(c,listId)
 if(!members.ids.length||members.ids.length>100)fail('INPUT','Choose a live list of 1–100 constituents.',400)
 const holds=await phoneHolds(c,members.ids,isAsk),excluded:Record<string,number>={},writes:Stmt[]=[],tasks:Row[]=[]
 for(const donorId of members.ids){
  const hold=holds.get(donorId);if(hold){excluded[hold]=(excluded[hold]??0)+1;continue}
  const key='list:'+listId+':'+donorId,existing=await one(c,'SELECT id FROM cf_call_tasks WHERE source_key=?',key)
  if(existing){excluded['existing list task']=(excluded['existing list task']??0)+1;continue}
  const taskId=newId(),permission=await one(c,"SELECT id FROM cf_consents WHERE donor_id=? AND channel='phone' ORDER BY id DESC LIMIT 1",donorId)
  const classified=await prepareSolicitationRun(c,{kind:'call-task',id:taskId,channel:'phone',isAsk,donorIds:[donorId]})
  if(classified.excluded.length){const why=classified.excluded[0].reason;excluded[why]=(excluded[why]??0)+1;continue}
  writes.push(guard("EXISTS(SELECT 1 FROM cf_donors WHERE id=? AND constituent_status='active' AND erased_at IS NULL) AND NOT EXISTS(SELECT 1 FROM cf_donor_merges WHERE donor_id=?)",'DONOR_CHANGED','A list member changed.',donorId,donorId),guard("(SELECT id FROM cf_consents WHERE donor_id=? AND channel='phone' ORDER BY id DESC LIMIT 1) IS ?",'CONSENT_CHANGED','Phone consent changed. Review the list again.',donorId,permission?.id??null),...classified.statements,...await solicitationRunGuards(c,'call-task',taskId,[donorId],classified),sql("INSERT INTO cf_call_tasks(id,donor_id,source_key,source_kind,reason,amount_cents,owner_id,due_on,created_at,is_ask) VALUES(?,?,?,'saved-list',?,0,?,?,?,?)",taskId,donorId,key,reason,ownerId,due,c.now,isAsk?1:0))
  tasks.push({id:taskId,donorId})
 }
 await commit(c,[...members.guards,guard('EXISTS(SELECT 1 FROM cf_saved_lists WHERE id=? AND version=?)','VERSION','The list changed.',listId,version),guard(`(WITH ${members.selection.ctes} SELECT (SELECT COUNT(*) FROM members)=? AND NOT EXISTS(SELECT 1 FROM members WHERE id NOT IN(SELECT value FROM json_each(?))))`,'LIST_CHANGED','Live membership changed.',...members.selection.params,members.ids.length,JSON.stringify(members.ids)),guard("EXISTS(SELECT 1 FROM oa_operators WHERE id=? AND status='active' AND role IN ('owner','admin','member'))",'OWNER_CHANGED','Choose an active task owner.',ownerId),...writes,event(c,command,'saved_list',listId,null,{count:tasks.length,excluded,isAsk,ownerId,dueOn:due})])
 return {listId,tasks,created:tasks.length,excluded}
}

export const RETENTION_CALL_LIMIT = 100

async function retentionTasks(c:Context,p:Row){
 requireRole(c.actor,['owner','admin','member'],'create retention call tasks')
 if(!Array.isArray(p.donorIds)||!p.donorIds.length||p.donorIds.length>RETENTION_CALL_LIMIT)
  fail('INPUT',`Select 1–${RETENTION_CALL_LIMIT} lapsed donors.`,400)
 const donorIds=[...new Set<string>(p.donorIds.map((value:unknown)=>id(value,'Donor')))]
 const ownerId=id(p.ownerId,'Task owner'),dueOn=date(p.dueOn,'Due date')
 const url=new URL('https://coffer.invalid/app/retention')
 url.search=text(p.filters,'Retention filters',4000)
 const {scope,query,params}=await retentionRecordSelection(c,url)
 const {start,end,asOf,fund,campaignId}=scope
 const sourcePrefix=`retention:${start}:`
 // Merging a donor transfers the task without rewriting its source key.
 const existingCalls='SELECT donor_id FROM cf_call_tasks WHERE source_key GLOB ? AND donor_id IN (SELECT value FROM json_each(?))'
 const periodCalls=sourcePrefix+'*'
 const lapsed=`SELECT donorId,priorCents FROM (${query}) AS reported
  WHERE donorId IN (SELECT value FROM json_each(?)) AND priorCents>0 AND currentCents<=0
  AND (SELECT COALESCE(SUM(l.amount_cents),0) FROM cf_fund_ledger l
   WHERE l.donor_id=reported.donorId AND l.received_on>? AND l.received_on<=?
   AND (? IS NULL OR l.fund=?) AND (? IS NULL OR l.campaign_id=?))<=0`
 const lapsedParams=(ids:string[])=>[...params,JSON.stringify(ids),end,asOf,fund,fund,campaignId,campaignId]
 const [rows,existing,holds]=await Promise.all([
  all<{donorId:string;priorCents:number}>(c,lapsed,...lapsedParams(donorIds)),
  all<{donor_id:string}>(c,existingCalls,periodCalls,JSON.stringify(donorIds)),
  phoneHolds(c,donorIds,true),
 ])
 const priorGiving=new Map(rows.map(row=>[row.donorId,row.priorCents]))
 const used=new Set(existing.map(row=>row.donor_id)),excluded:Record<string,number>={}
 const exclude=(reason:string)=>{excluded[reason]=(excluded[reason]??0)+1}
 const eligible=donorIds.filter(donorId=>{
  const reason=!priorGiving.has(donorId)?'no longer lapsed in this selection':holds.get(donorId)??(used.has(donorId)?'existing retention call':null)
  if(reason)exclude(reason)
  return !reason
 })
 const runId=newId(),tasks:{id:string;donorId:string}[]=[],writes:Stmt[]=[]
 if(eligible.length){
  const kind='retention-call-list'
  const classified=await prepareSolicitationRun(c,{kind,id:runId,channel:'phone',isAsk:true,donorIds:eligible})
  for(const row of classified.excluded)exclude(row.reason)
  const recipients:string[]=classified.recipients.map((row:Row)=>row.donor_id)
  if(recipients.length){
   const selected=JSON.stringify(recipients)
   tasks.push(...recipients.map(donorId=>({id:newId(),donorId})))
   const planned=JSON.stringify(tasks.map(task=>({...task,priorCents:priorGiving.get(task.donorId)})))
   if(scope.savedId||scope.list!=='all'){
    const listUrl=new URL('https://coffer.invalid')
    listUrl.searchParams.set('list',scope.savedId?'saved:'+scope.savedId:scope.list)
    const membership=await exportSelection(c,listUrl)
    writes.push(guard(`(WITH ${membership.ctes} SELECT NOT EXISTS(
     SELECT 1 FROM json_each(?) AS d WHERE NOT EXISTS(SELECT 1 FROM members WHERE id=d.value)))`,
     'LIST_CHANGED','Live list membership changed. Review the Lapsed group again.',...membership.params,selected))
   }
   writes.push(
    guard(`NOT EXISTS(${existingCalls})`,'RETENTION_TASK_EXISTS','A call was just added. Refresh the call list.',periodCalls,selected),
    guard(`(SELECT COUNT(*) FROM (${lapsed}) AS current JOIN json_each(?) AS expected
     ON current.donorId=json_extract(expected.value,'$.donorId') AND current.priorCents=json_extract(expected.value,'$.priorCents'))=?`,
     'RETENTION_CHANGED','Giving or membership changed. Review the Lapsed group again.',...lapsedParams(recipients),planned,recipients.length),
    guard(`NOT EXISTS(SELECT 1 FROM cf_donors WHERE id IN (SELECT value FROM json_each(?)) AND constituent_status<>'active')`,
     'DONOR_CHANGED','A donor’s status changed. Review the Lapsed group again.',selected),
    guard(`NOT EXISTS(SELECT 1 FROM json_each(?) AS d WHERE (SELECT status FROM cf_consents WHERE donor_id=d.value AND channel='phone' ORDER BY id DESC LIMIT 1)='withdrawn')`,
     'CONSENT_CHANGED','Phone consent changed. Review the Lapsed group again.',selected),
    ...classified.statements,...await solicitationRunGuards(c,kind,runId,recipients,classified),
    sql(`INSERT INTO cf_call_tasks(id,donor_id,source_key,source_kind,reason,amount_cents,owner_id,due_on,created_at,is_ask)
     SELECT json_extract(value,'$.id'),json_extract(value,'$.donorId'),?||json_extract(value,'$.donorId'),'retention',
      'Follow up with a lapsed donor from Retention.',json_extract(value,'$.priorCents'),?,?,?,1 FROM json_each(?)`,
     sourcePrefix,ownerId,dueOn,c.now,planned),
   )
  }
 }
 await commit(c,[
  guard(scope.scoreCurrentSql,'LIST_CHANGED','Giving or engagement facts changed. Refresh this report.'),
  guard("EXISTS(SELECT 1 FROM cf_settings WHERE id=1 AND timezone=? AND (?='calendar' OR fiscal_year_start=?))",
   'RETENTION_CHANGED','The reporting calendar changed. Review the Lapsed group again.',scope.timezone,scope.basis,scope.monthDay),
  guard("EXISTS(SELECT 1 FROM oa_operators WHERE id=? AND status='active' AND role IN ('owner','admin','member'))",'OWNER_CHANGED','Choose an active task owner.',ownerId),
  ...writes,event(c,'retention.tasks','retention-call-list',runId,null,{count:tasks.length,excluded,ownerId,dueOn,year:scope.year,basis:scope.basis}),
 ])
 return {tasks,created:tasks.length,excluded,ownerId,retentionUrl:url.pathname+url.search+'#lapsed'}
}
