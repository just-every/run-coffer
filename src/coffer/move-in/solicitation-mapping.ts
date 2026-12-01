import { normalizeLabel } from './source-columns'
import { consentChannels, hasCrmPreferences } from './crm-preferences'
import type { SourceRow } from './source-rows'
import type { ConsentChannel, ParsedImport, ParsedSolicitation, ParsedWithdrawal, SolicitCodeRule } from './types'

const known:Record<string,SolicitCodeRule> = {
 donotsolicit:{type:'stop'}, nosolicitation:{type:'stop'}, nosolicitations:{type:'stop'}, nosolicit:{type:'stop'},
 donotmail:{type:'withdraw',channels:['mail']}, nomail:{type:'withdraw',channels:['mail']}, donotcall:{type:'withdraw',channels:['phone']}, nocalls:{type:'withdraw',channels:['phone']},
 donotemail:{type:'withdraw',channels:['email']}, noemail:{type:'withdraw',channels:['email']}, donottext:{type:'withdraw',channels:['sms']}, nosms:{type:'withdraw',channels:['sms']},
}
const same = (a:unknown,b:unknown) => JSON.stringify(a)===JSON.stringify(b)

export function reviewedSolicitCodes(configured:unknown,out:ParsedImport) {
 if(configured===undefined)return
 if(!configured||typeof configured!=='object'||Array.isArray(configured)||Object.keys(configured).length>200) {
  out.diagnostics.push({severity:'error',code:'SOLICITATION_MAPPING',message:'Supply a mapping object with at most 200 communication codes.'});return
 }
 const mappings: [string,SolicitCodeRule][]=[]
 for(const [code,rule] of Object.entries(configured)) {
  const valid=code.trim()&&rule&&typeof rule==='object'&&(
   ['stop','ignore'].includes(rule.type)||rule.type==='tag'&&code.length<=100||
   (rule.type==='channels'||rule.type==='withdraw')&&Array.isArray(rule.channels)&&rule.channels.length>0&&rule.channels.every((channel:ConsentChannel)=>consentChannels.includes(channel))||
   rule.type==='limit'&&Number.isSafeInteger(rule.maxAsks)&&rule.maxAsks>=1&&rule.maxAsks<=10000)
  if(!valid) {
   out.diagnostics.push({severity:'error',code:'SOLICITATION_MAPPING',message:`Invalid mapping for “${code}”. Tags can be up to 100 characters and rolling limits must be from 1 to 10,000.`})
   continue
  }
  const key=normalizeLabel(code)
  const standard=hasCrmPreferences(out.source)&&Object.hasOwn(known,key)?known[key]:undefined
  if(standard&&(standard.type!==rule.type||!same(standard.channels,rule.channels))) {
   out.diagnostics.push({severity:'error',code:'SOLICITATION_MAPPING',message:`Remove the mapping for “${code}”. This standard source code already has a fixed meaning.`})
   continue
  }
  mappings.push([code,rule])
 }
 out.solicitCodes=Object.fromEntries(mappings)
}

/** Known incumbent communication restrictions have exact meanings. NXT's
 * organization-defined codes always require a reviewed explicit dictionary. */
export function sourceRestrictions(r:SourceRow,out:ParsedImport) {
 const raw=r.get('communicationRestrictions'), donorExternalId=r.get('donorId')
 const stopFlag=r.get('stopSolicitation').toLowerCase()
 const directStop=['yes','y','true','1'].includes(stopFlag)
 if(stopFlag&&!directStop&&!['no','n','false','0'].includes(stopFlag))r.error('SOLICITATION_CODE','Export yes or no for the Do Not Solicit flag.','stopSolicitation')
 if(!raw&&!directStop)return
 if(!donorExternalId){r.error('SOLICITATION_DONOR','Restriction needs a constituent ID.','donorId');return}
 const sourceOn=r.peek('restrictionDate')?r.date('restrictionDate'):
  hasCrmPreferences(out.source)&&r.peek('preferenceDate')?r.date('preferenceDate'):''
 const configured=out.solicitCodes??{}
 const codes=[...new Set([...(Object.hasOwn(configured,raw)?[raw]:raw.split(/[;,|\r\n]+/)),...(directStop?['Do Not Solicit']:[])].map(s=>s.trim()).filter(Boolean))].sort()
 let stop=directStop,limit:number|null=null
 const restricted=new Set<string>(),withdrawals=new Map<ConsentChannel,string[]>()
 const restrictionCodes:string[]=[]
 for(const code of codes) {
  const key=normalizeLabel(code)
  const standard=out.source!=='re-nxt'&&Object.hasOwn(known,key)?known[key]:undefined
  const reviewed=Object.hasOwn(configured,code)?configured[code]:undefined
  const mapping=hasCrmPreferences(out.source)?standard??reviewed:reviewed??standard
  if(!mapping) {
   const unmapped=out.unmappedSolicitCodes??=[]
   if(unmapped.length<200&&!unmapped.includes(code))unmapped.push(code)
   r.error('SOLICITATION_CODE',`Map communication code “${code}” explicitly before importing; its restriction cannot be guessed.`,'communicationRestrictions');continue
  }
  if(mapping.type==='ignore')continue
  if(mapping.type==='tag') {
   (out.communicationTags??=[]).push({location:r.location,externalId:JSON.stringify([donorExternalId,code]),donorExternalId,code});continue
  }
  if(mapping.type==='withdraw') {
   for(const channel of mapping.channels!)withdrawals.set(channel,[...(withdrawals.get(channel)??[]),code])
   continue
  }
  restrictionCodes.push(code)
  if(mapping.type==='stop')stop=true
  if(mapping.type==='channels')mapping.channels!.forEach(c=>restricted.add(c))
  if(mapping.type==='limit')limit=limit===null?mapping.maxAsks!:Math.min(limit,mapping.maxAsks!)
 }
 if(!stop&&restricted.size&&limit!==null){r.error('SOLICITATION_COMBINATION','A channel restriction plus a rolling 12-month limit needs a staff review; one must not silently replace the other.');return}
 out.solicitations??=[];out.channelWithdrawals??=[]
 if(stop||restricted.size||limit!==null) {
  const row:ParsedSolicitation={location:r.location,externalId:`solicitation:${donorExternalId}`,donorExternalId,type:stop?'stop':restricted.size?'channels':'limit',channels:stop?[]:[...restricted].sort(),maxAsks:stop||restricted.size?null:limit,sourceOn,codes:hasCrmPreferences(out.source)?restrictionCodes:codes}
  const prior=out.solicitations.find(s=>s.externalId===row.externalId)
  if(prior&&!same({...prior,location:null},{...row,location:null}))r.error('SOLICITATION_CONFLICT',`Constituent ${donorExternalId} has conflicting restriction rows.`)
  else if(!prior)out.solicitations.push(row)
 }
 for(const [channel,mappedCodes] of withdrawals) {
  const row:ParsedWithdrawal={location:r.location,externalId:`withdrawal:${channel}:${donorExternalId}`,donorExternalId,channel,sourceOn,codes:hasCrmPreferences(out.source)?mappedCodes:codes}
  const prior=out.channelWithdrawals.find(s=>s.externalId===row.externalId)
  if(prior&&!same({...prior,location:null},{...row,location:null}))r.error('SOLICITATION_CONFLICT',`Constituent ${donorExternalId} has conflicting ${channel} withdrawal rows.`)
  else if(!prior)out.channelWithdrawals.push(row)
 }
}
