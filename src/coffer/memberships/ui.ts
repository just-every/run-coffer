import { area, box, chip, e, field, form, hidden, longDay, money, paidBy, select } from '../ui/common'
import { newId, type Row } from '../db'

export function membershipSettings(state:Row,campaigns:Row[]){
 return '<p><a href="/app/giving/memberships">Memberships and renewal review</a></p>'+box('Membership levels',`<p>Published price, term, benefits and grace stay fixed for each membership. Publish another level to offer different terms.</p>${state.levels.length?`<ul class="list">${state.levels.map((l:Row)=>`<li><strong>${e(l.name)}</strong> · ${money(l.price_cents)} every ${l.term_months} months<br>${e(l.benefit_description)} · benefits ${money(l.benefit_cents)} · ${l.grace_days} grace days<br>${l.active?`<a href="/giving/memberships/${e(l.slug)}">Open membership form</a><form method="post" action="/app/settings/memberships">${hidden('action','retire')}${hidden('id',l.id)}${hidden('version',l.version)}<button>Retire level</button></form>`:chip('Retired')}</li>`).join('')}</ul>`:'<p>No levels published.</p>'}`)+box('Publish membership level',`<form method="post" action="/app/settings/memberships">${hidden('action','create')}${field('Level name','name','text','','required maxlength="120"')}${field('Page address','slug','text','','required pattern="[a-z0-9]+(-[a-z0-9]+)*"')}${select('Campaign','campaignId',campaigns.filter(c=>c.active).map(c=>[c.id,c.name] as [string,string]))}<div class="fields">${field('Price (USD)','price','text','','required inputmode="decimal"')}${select('Term','termMonths',[['1','Monthly'],['3','Quarterly'],['12','Annual']],'12')}</div>${field('Benefit value (USD)','benefit','text','0.00','required inputmode="decimal"')}${area('Benefits and disclosure','benefitDescription','','required maxlength="1000"')}${field('Grace days after expiry','graceDays','number','30','required min="0" max="90"')}<button>Publish level</button></form>`)
}
const path = '/app/giving/memberships'

export function membershipsPage(state:Row,offlineJoin:string){
 const members = state.memberships.map((m:Row) => {
  const level = state.levels.find((l:Row) => l.id === m.level_id)
  const payment = m.latest_gift_id ? `<a href="${path}?payment=${encodeURIComponent(m.latest_gift_id)}">Latest payment and receipt</a>` : ''
  const renew = level?.active && level.campaign_active ? `<a href="${path}?renew=${encodeURIComponent(m.id)}">Record cash or check renewal</a>` : ''
  const controls = m.subscription_id
   ? `<a href="/app/giving/plans/${encodeURIComponent(m.subscription_id)}">Review recurring plan</a>`
   : [payment, renew].filter(Boolean).join(' · ')
  const renewal = m.subscription_id ? (m.auto_renew ? 'Automatic renewal authorized' : 'Automatic renewal stopped or held') : 'Cash or check · manual renewal'
  return `<li><a href="/app/donors/${encodeURIComponent(m.donor_id)}">${e(m.donor_name)}</a> · ${e(m.level_name)} · ${chip(m.state)}<br>
   ${money(m.price_cents)} per ${m.term_months} months · ${money(m.benefit_cents)} benefits<br>${e(m.benefit_description)}<br>
   ${m.expires_on?`Expires ${e(m.expires_on)} · grace ends ${e(m.grace_ends_on)}`:'No qualifying paid term'} · ${renewal}<br>${controls}</li>`
 }).join('')
 const counts = `<ul class="list">${state.counts.map((l:Row) => `<li><strong>${e(l.name)}</strong> · ${l.active} active · ${l.grace} in grace · ${l.lapsed} lapsed · ${l.review} need review</li>`).join('')}</ul>`
 return '<p><a href="/app/settings/memberships">Membership settings</a></p>'
  + `<p>As of ${e(state.asOf)}. Membership time is earned by confirmed full-price payments.</p>`
  + box('Members by level', counts)
  + offlineJoin
  + box('Memberships', members ? `<ul class="list">${members}</ul>` : '<p>No paid memberships yet.</p>')
  + box('Renewal reminder review',`<p>Reminders are held for human review. Preparing a reminder sends nothing and grants no permission to contact the donor. Current consent, solicitation limits and sender approval are still required before a future sending door.</p><form method="post" action="/app/giving/memberships">${hidden('action','reminders')}<button>Prepare due reminders</button></form>${state.reminders.length?`<ul class="list">${state.reminders.map((r:Row)=>{const m=state.memberships.find((m:Row)=>m.id===r.membership_id);return `<li>${e(m?.donor_name)} · ${e(m?.level_name)} · term ended ${e(r.expires_on)} · ${chip('Held · not sent','warn')}${m?`<p>Please review renewal of ${e(m.level_name)} for ${money(m.price_cents)} per ${m.term_months} months, including ${e(m.benefit_description)} (${money(m.benefit_cents)} benefit value).</p>`:''}</li>`}).join('')}</ul>`:'<p>No reminders prepared.</p>'}`)
}

export function offlineJoinPanel(levels:Row[],query:string,matches:Row[],donor:Row|null) {
 if(!levels.length)return box('Record a cash or check join','<p>Publish a membership level in <a href="/app/settings/memberships">Membership settings</a> to record dues.</p>')
 if(donor)return box('Record a cash or check join',`<p><strong>${e(donor.name)}</strong> · <a href="${path}">Choose another constituent</a></p>
  <form method="get" action="${path}">${hidden('donor',donor.id)}
  ${select('Membership level','level',[['','Choose a level'],...levels.map(l=>[l.id,l.name+' · '+money(l.price_cents)] as [string,string])],'','required')}
  <button>Review dues</button></form>`)
 const results = matches.map(d=>`<li><a href="${path}?donor=${encodeURIComponent(d.id)}">Select ${e(d.name)}</a>${d.email?' · '+e(d.email):''}</li>`).join('')
 return box('Record a cash or check join',`<form method="get" action="${path}">
  ${field('Find constituent by name, email, phone or legacy ID','q','search',query,'required maxlength="100"')}
  <button>Find constituent</button></form>
  ${results?`<ul class="list">${results}</ul>`:query?'<p>No matching constituents.</p>':''}
  <p><a href="/app/donors">Open donor records</a> to add a constituent.</p>`)
}

export function offlinePaymentForm(level:Row,donor:Row,day:string,renewal?:{membershipId:string;previous:Row}) {
 const paidThrough=renewal?.previous.paid_through
 const target=renewal
  ? hidden('membershipId',renewal.membershipId)+hidden('previousGiftId',renewal.previous.gift_id)+hidden('paidThrough',paidThrough??'')
  : hidden('donorId',donor.id)+hidden('levelId',level.id)
 const start=paidThrough ? `This renewal starts on the later of the payment date and the paid term end on ${longDay(paidThrough)}.` : 'The term starts on the date you received the payment.'
 return `<p><a href="${path}">Memberships</a></p>`+box(level.name,`
  <p><strong>${e(donor.name)}</strong> · ${e(level.campaign_name)}</p>
  <p>${money(level.price_cents)} for ${level.term_months} ${level.term_months===1?'month':'months'} · ${e(level.benefit_description)} (${money(level.benefit_cents)} benefit value)</p>
  <p>${start}</p>
  <form method="post" action="${path}">
   ${hidden('action',renewal?'renew':'join')}${hidden('requestId',newId())}${hidden('levelVersion',level.version)}${target}
   <div class="fields">${field('Dues received (USD)','amount','text','','required inputmode="decimal"')}
   ${field('Received on','receivedOn','date',day,`required max="${day}"`)}
   ${select('Payment method','method',[['','Choose how dues were paid'],['cash','Cash'],['check','Check']],'','required')}
   ${field('Check number or payment reference (optional)','reference','text','','maxlength="100"')}</div>
   <button>${renewal?'Record renewal':'Record join'}</button>
  </form>`)
}

export function offlinePaymentPanel(p:Row) {
 const receipt=p.receipt_due
  ? p.receipt_settings_reviewed
   ? form('ack.prepare','','Prepare receipt',{giftIds:p.id})
   : '<p><a href="/app/settings">Review letter settings</a> to prepare the receipt.</p>'
  : p.receipt_batch_id
   ? `<p><a href="/app/letters/${encodeURIComponent(p.receipt_batch_id)}">Open receipt</a></p>`
   : '<p>This payment is outside the current receipt queue.</p>'
 return `<p><a href="${path}">Memberships</a> · <a href="/app/gifts?gift=${encodeURIComponent(p.id)}">Open ledger gift</a></p>`+
  box(p.level_name,`<p><a href="/app/donors/${encodeURIComponent(p.donor_id)}">${e(p.donor_name)}</a></p>
   <dl><dt>Payment received</dt><dd>${money(p.amount_cents)} · ${e(paidBy(p))} · ${longDay(p.received_on)}</dd>
   <dt>Paid term</dt><dd>${longDay(p.starts_on)} to ${longDay(p.expires_on)} (expiry)</dd>
   <dt>Member benefit</dt><dd>${e(p.goods_description)} · ${money(p.goods_cents)}</dd>
   <dt>Contribution portion</dt><dd>${money(p.amount_cents-p.goods_cents)}</dd></dl>
   ${p.net_cents<p.amount_cents?'<p>This ledger gift has been reversed or adjusted.</p>':''}${receipt}`)
}
export function membershipJoinPage(l:Row,siteKey:string){
 return `<p>${e(l.campaign_name)}</p>`+box(l.name,`<p><strong>${money(l.price_cents)} every ${l.term_months} months</strong></p><p>${e(l.benefit_description)} · benefit value ${money(l.benefit_cents)}. Contribution part: ${money(l.price_cents-l.benefit_cents)} per payment.</p><p>The paid term expires at the next billing boundary. Grace lasts ${l.grace_days} days after expiry; without another full payment the membership then lapses. Cancel future renewal in your giving account.</p><form method="post" action="/giving/memberships/${e(l.slug)}/checkout">${hidden('requestId',newId())}${hidden('levelVersion',l.version)}${field('Full name','name','text','','required maxlength="200" autocomplete="name"')}${field('Email address','email','email','','required autocomplete="email"')}<label><input type="checkbox" name="authorizeRenewal" value="yes" required> I authorize ${money(l.price_cents)} every ${l.term_months} months until I cancel, with these benefits and term.</label><label><input type="checkbox" name="emailConsent" value="yes"> Email me news and appeals. Optional; my receipt is sent either way.</label><label class="sr" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label>${siteKey?`<div class="cf-turnstile" data-sitekey="${e(siteKey)}" data-action="giving"></div>`:''}<button${siteKey?'':' disabled'}>Join with automatic renewal</button></form><p><a href="/giving/portal">Manage my giving</a></p>`)
}
