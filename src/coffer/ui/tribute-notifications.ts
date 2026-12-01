import type { Context, Row } from '../db'
import { checkoutCardPreparer, checkoutCardQueue, tributeNotifications } from '../tribute-notifications'
import { tributeGroups, tributeKey } from '../tribute-groups'
import { box,e,empty,form,money } from './common'

export async function tributeCardQueuePanel(c:Context) {
 const cards=await checkoutCardQueue(c)
 const list=cards.length
  ? `<ul class="list">${cards.map(n=>`<li><a href="/app/donors/${e(n.donor_id)}#tribute-notification-${e(n.id)}">${e(n.subject)} · Card for ${e(n.recipient_name)}</a></li>`).join('')}</ul>`
  : empty('No family tribute cards are waiting for review.')
 return box('Family tribute cards awaiting review',list,'tribute-card-queue')
}

export async function tributePanel(c:Context,donorId:string,tributes:Row[],staff:boolean,boss:boolean) {
 if(!tributes.length)return ''
 const groups=await tributeGroups(c),notifications=await tributeNotifications(c,donorId)
 return box('Tributes and family notifications',`<ul class="list">${tributes.map(t=>{
  const group=groups.find(g=>g.key===tributeKey(t.kind,t.honoree))
  const copies=notifications.filter(n=>n.gift_id===t.gift_id)
  const hasContact=t.notification_donor_id||(t.notified_name&&(t.notified_email||t.notified_address))
  const prepare=staff&&t.active&&hasContact&&!copies.some(n=>n.is_current&&n.prepared_by===checkoutCardPreparer)
   ? form('tributeNotification.prepare','','Prepare family notification',{giftId:t.gift_id,returnDonorId:donorId})
   : !hasContact?'<p>No family notification contact recorded.</p>':''
  return `<li><strong>In ${t.kind==='memory'?'memory':'honor'} of ${e(t.honoree)}</strong><p>${money(group?.totalCents??0)} remaining across ${group?.giftIds.length??0} gifts in this name. Grouping does not merge people.</p>${t.source_group?`<p>Imported tribute group: ${e(t.source_group)}</p>`:''}<p>Family notification amount: ${t.amount_permission?'Allowed by the donor at checkout':'Withheld; no donor permission recorded'}</p>${prepare}${copies.map(n=>notificationArticle(n,donorId,boss)).join('')}</li>`
 }).join('')}</ul>`,'tribute-notifications')
}

function notificationArticle(n:Row,donorId:string,boss:boolean) {
 const heading=n.status==='approved'?'Approved':'Prepared'
 const actions=boss&&n.status==='prepared'
  ? form('tributeNotification.approve','','Approve family notification',{notificationId:n.id,version:n.version,returnDonorId:donorId})
  : boss&&n.status==='approved'? `<p><a href="/api/coffer/tribute-notifications/${e(n.id)}/download">Download approved email text</a> · <a href="/app/tribute-notifications/${e(n.id)}/print">Print approved family letter</a></p>`:''
 const status=n.is_current?'Not sent. Coffer does not contact the family.':'The gift or tribute changed. This copy is unavailable for approval or printing.'
 return `<article id="tribute-notification-${e(n.id)}"><h3>${heading} family notification · version ${n.version}</h3><p>${status}</p><p>${e(n.recipient_name)}${n.recipient_email?' · '+e(n.recipient_email):''}${n.recipient_address?' · '+e(n.recipient_address):''}</p><pre style="white-space:pre-wrap;overflow-wrap:anywhere;max-width:100%">${e(n.body)}</pre>${n.is_current?actions:''}</article>`
}
