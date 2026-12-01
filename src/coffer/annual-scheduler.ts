import { runtimeBindings, type Bindings } from '../auth.server'
import { CofferError, commit, event, one, sql, today } from './db'
import { automationClaim, automationContext } from './automation-grants'
import { settings } from './settings'
import { prepareStatements } from './year-end'

/** January prepares the prior calendar year once, with ordinary human approval.
 * Each tick commits one frozen batch with its checkpoint. Holds are audited,
 * and every new batch requires the current grant. */
export async function prepareJanuaryStatements(original: Bindings, at: Date) {
 const env=runtimeBindings(original)
 const c=await automationContext(env,'statements',at.toISOString())
 if(!c)return {prepared:false,reason:'grant stopped'}
 // Household statements require the complete annual ledger. A narrowed grant
 // cannot authorize a partial household statement or an incomplete year claim.
 if(c.automation.donor_ids!==null)return {prepared:false,reason:'complete ledger grant required'}
 const day=today((await settings(c)).timezone,at),year=Number(day.slice(0,4))-1
 const progress=await one<{batch_id:string;complete:number;last_tick:string}>(c,'SELECT * FROM cf_annual_preparations WHERE year=?',year)
 if(!progress && day.slice(5,7)!=='01')return {prepared:false,reason:'outside January'}
 if(progress?.complete)return {prepared:false,year,batchId:progress.batch_id,reason:'already prepared'}
 if(progress && progress.last_tick>=c.now)return {prepared:false,year,reason:'tick already processed'}
 const held=await one(c,'SELECT reason FROM cf_annual_holds WHERE year=? AND checked_on=?',year,day)
 if(held)return {prepared:false,year,reason:held.reason}
 try {
  const start=progress?[]:await automationClaim(c,'statement.prepare')
  const batch=await prepareStatements(c,{year},{scheduled:{lastTick:progress?.last_tick??null,start}})
  if(!batch.id)return {prepared:false,year,reason:'already prepared',excluded:batch.excluded}
  return {prepared:true,year,batchId:batch.id,letters:batch.letters,excluded:batch.excluded,hasMore:batch.hasMore}
 } catch(error) {
  if(!(error instanceof CofferError))throw error
  if(['ANNUAL_ADVANCED','CONCURRENT_CHANGE','GIFTS_CHANGED','HOUSEHOLD_CHANGED','TRIBUTE_CHANGED','SETTINGS_CHANGED','TEMPLATES_CHANGED','STATEMENT_EXISTS','SESSION_CHANGED','NAMES_UNCONFIRMED','GOODS_UNKNOWN','GOODS_REVIEW','DONOR_STATUS'].includes(error.code))
   return {prepared:false,year,reason:error.code}
  await commit(c,[sql('INSERT INTO cf_annual_holds(year,checked_on,reason) VALUES(?,?,?) ON CONFLICT(year) DO UPDATE SET checked_on=excluded.checked_on,reason=excluded.reason',year,day,error.code),event(c,'ack.annualHeld','annual_statement',String(year),null,{year,reason:error.code,...(error.details?{holds:error.details}:{})})])
  return {prepared:false,year,reason:error.code}
 }
}
