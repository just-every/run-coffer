import { normalizeLabel } from './source-columns'
import type { SourceRow } from './source-rows'
import type { ParsedImport, ParsedWithdrawal } from './types'

export const consentChannels = ['email','mail','sms','phone'] as const
export const hasCrmPreferences = (source:string) => source==='lgl'||source==='bloomerang'
const yes=['yes','true','y','1'], no=['no','false','n','0']

export function readCrmPreferences(r:SourceRow,out:ParsedImport) {
 const donorExternalId=r.peek('donorId')
 const sharedDate=r.peek('preferenceDate')?r.date('preferenceDate'):''
 const hasOptOut=consentChannels.some(channel=>yes.includes(normalizeLabel(r.peek(channel+'OptOut'))))
 const restrictionDate=hasOptOut&&r.peek('restrictionDate')?r.date('restrictionDate'):''
 for(const channel of consentChannels) {
  const field=channel+'Preference', raw=r.get(field), optOut=r.get(channel+'OptOut')
  const status=normalizeLabel(raw), flag=normalizeLabel(optOut)
  const withdrawn=yes.includes(flag)
  let answer:ParsedWithdrawal['status']
  if(yes.includes(status)||['granted','optedin'].includes(status))answer='granted'
  else if(no.includes(status)||['withdrawn','optedout'].includes(status))answer='withdrawn'
  else if(['unknown','notrecorded','notasked'].includes(status))answer='unknown'
  else if(raw)r.error('CHANNEL_PREFERENCE','Export yes, no or unknown for this channel.',field)
  if(withdrawn)answer='withdrawn'
  else if(optOut&&!no.includes(flag))r.error('CHANNEL_PREFERENCE','Export yes or no for this opt-out flag.',channel+'OptOut')
  const dateField=field+'Date', hasChannelDate=!!r.peek(dateField)
  if((!answer&&!hasChannelDate)||!donorExternalId)continue
  const sourceOn=hasChannelDate?r.date(dateField):withdrawn&&restrictionDate?restrictionDate:sharedDate
  const codes=withdrawn?[...(raw?[raw]:[]),`${channel} opt-out: ${optOut}`]:[raw||'unknown']
  out.channelWithdrawals!.push({location:r.location,externalId:`preference:${channel}:${donorExternalId}`,donorExternalId,channel,sourceOn,
   codes,status:answer??'unknown'})
 }
}

export function completeCrmPreferences(out:ParsedImport) {
 const answers=new Map<string,ParsedWithdrawal>(), withdrawals=new Map<string,ParsedWithdrawal>()
 for(const row of out.channelWithdrawals??[]) {
  const key=`${row.channel}:${row.donorExternalId}`
  if(!row.status){withdrawals.set(key,{...row,status:'withdrawn'});continue}
  const prior=answers.get(key)
  if(prior&&(prior.status!==row.status||prior.sourceOn&&row.sourceOn&&prior.sourceOn!==row.sourceOn)) {
   out.diagnostics.push({...row.location,severity:'error',code:'CHANNEL_PREFERENCE',message:`Source rows disagree on the ${row.channel} preference for constituent ${row.donorExternalId}.`})
  } else if(!prior||!prior.sourceOn)answers.set(key,row)
 }
 // Restriction codes and opt-out flags take precedence over an explicit yes.
 out.channelWithdrawals=out.donors.flatMap(donor=>consentChannels.map(channel=>{
  const key=`${channel}:${donor.externalId}`, withdrawal=withdrawals.get(key), answer=answers.get(key)
  if(withdrawal){
   withdrawals.delete(key)
   if(!withdrawal.sourceOn&&answer?.status==='withdrawn')withdrawal.sourceOn=answer.sourceOn
   if(answer)withdrawal.codes=[...new Set([...withdrawal.codes,...answer.codes])]
   return withdrawal
  }
  return answer??{location:donor.location,externalId:`preference:${key}`,donorExternalId:donor.externalId,channel,sourceOn:'',codes:['unknown'],status:'unknown'}
 }))
 // Keep unmatched restrictions visible to the existing reference validator.
 out.channelWithdrawals.push(...withdrawals.values())
}
