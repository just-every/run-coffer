import { area, box, chip, e, field, hidden, money, select } from '../ui/common'
import { reminderMessage } from './reminders'
import { newId, type Row } from '../db'

export function membershipSettings(state:Row,campaigns:Row[]){
 return '<p><a href="/app/giving/memberships">Memberships and renewal review</a></p>'+box('Membership levels',`<p>Published price, term, benefits and grace stay fixed for each membership. Publish another level to offer different terms.</p>${state.levels.length?`<ul class="list">${state.levels.map((l:Row)=>`<li><strong>${e(l.name)}</strong> · ${money(l.price_cents)} every ${l.term_months} months<br>${e(l.benefit_description)} · benefits ${money(l.benefit_cents)} · ${l.grace_days} grace days<br>${l.active?`<a href="/giving/memberships/${e(l.slug)}">Open membership form</a><form method="post" action="/app/settings/memberships">${hidden('action','retire')}${hidden('id',l.id)}${hidden('version',l.version)}<button>Retire level</button></form>`:chip('Retired')}</li>`).join('')}</ul>`:'<p>No levels published.</p>'}`)+box('Publish membership level',`<form method="post" action="/app/settings/memberships">${hidden('action','create')}${field('Level name','name','text','','required maxlength="120"')}${field('Page address','slug','text','','required pattern="[a-z0-9]+(-[a-z0-9]+)*"')}${select('Campaign','campaignId',campaigns.filter(c=>c.active).map(c=>[c.id,c.name] as [string,string]))}<div class="fields">${field('Price (USD)','price','text','','required inputmode="decimal"')}${select('Term','termMonths',[['1','Monthly'],['3','Quarterly'],['12','Annual']],'12')}</div>${field('Benefit value (USD)','benefit','text','0.00','required inputmode="decimal"')}${area('Benefits and disclosure','benefitDescription','','required maxlength="1000"')}${field('Grace days after expiry','graceDays','number','30','required min="0" max="90"')}<button>Publish level</button></form>`)
}
export function membershipsPage(state:Row){
 return `<p><a href="/app/settings/memberships">Membership settings</a></p><p>As of ${e(state.asOf)}. Membership time is earned by confirmed full-price payments. Cancellation stops future renewal; the paid term remains available.</p>`+box('Members by level',`<ul class="list">${state.counts.map((l:Row)=>`<li><strong>${e(l.name)}</strong> · ${l.active} active · ${l.grace} in grace · ${l.lapsed} lapsed · ${l.review} need review</li>`).join('')}</ul>`)+box('Memberships',state.memberships.length?`<ul class="list">${state.memberships.map((m:Row)=>`<li><a href="/app/donors/${encodeURIComponent(m.donor_id)}">${e(m.donor_name)}</a> · ${e(m.level_name)} · ${chip(m.state)}<br>${money(m.price_cents)} per ${m.term_months} months · ${money(m.benefit_cents)} benefits<br>${e(m.benefit_description)}<br>${m.expires_on?`Expires ${e(m.expires_on)} · grace ends ${e(m.grace_ends_on)}`:'No qualifying paid term'} · ${m.auto_renew?'Automatic renewal authorized':'Automatic renewal stopped or held'}<br><a href="/app/giving/plans/${encodeURIComponent(m.subscription_id)}">Review recurring plan</a></li>`).join('')}</ul>`:'<p>No paid memberships yet.</p>')+reminderReview(state.reminders)
}
function reminderReview(reminders: Row[]) {
 const labels: Record<string,string> = {
  held: 'Held · not sent', submitted: 'Submitted to mail provider',
  rejected: 'Mail provider declined', uncertain: 'Submission unconfirmed · check mail provider',
 }
 const rows = reminders.map(r => {
  const details = `${e(r.donor_name)} · ${e(r.level_name)} · term end ${e(r.expires_on)} · ${chip(labels[r.status],r.status==='submitted'?'':'warn')}`
  if (r.status !== 'held') return `<li>${details}<br>Attempted ${e(r.attempted_at)}</li>`
  if (r.hold_reason) return `<li>${details}<p>${e(r.hold_reason)}</p></li>`
  const message = reminderMessage(r)
  return `<li>${details}<p>To ${e(r.donor_email)}<br>Subject: ${e(message.subject)}</p><p>${e(message.text)}</p>
   <form method="post" action="/app/giving/memberships">${hidden('action','sendReminder')}${hidden('id',r.id)}${hidden('donorId',r.donor_id)}${hidden('recipientEmail',r.donor_email)}
    <button name="confirm" value="SEND">Approve and send reminder</button></form></li>`
 })
 return box('Renewal reminder review', `<p>Prepare drafts for terms ending within 30 days or already past due. Each email requires approval. Coffer checks the paid term and current contact permissions when you send.</p>
  <form method="post" action="/app/giving/memberships">${hidden('action','reminders')}<button>Prepare due reminders</button></form>
  ${rows.length?`<ul class="list">${rows.join('')}</ul>`:'<p>No reminders prepared.</p>'}`)
}

export function membershipJoinPage(l:Row,siteKey:string){
 return `<p>${e(l.campaign_name)}</p>`+box(l.name,`<p><strong>${money(l.price_cents)} every ${l.term_months} months</strong></p><p>${e(l.benefit_description)} · benefit value ${money(l.benefit_cents)}. Contribution part: ${money(l.price_cents-l.benefit_cents)} per payment.</p><p>The paid term expires at the next billing boundary. Grace lasts ${l.grace_days} days after expiry; without another full payment the membership then lapses. Cancel future renewal in your giving account.</p><form method="post" action="/giving/memberships/${e(l.slug)}/checkout">${hidden('requestId',newId())}${hidden('levelVersion',l.version)}${field('Full name','name','text','','required maxlength="200" autocomplete="name"')}${field('Email address','email','email','','required autocomplete="email"')}<label><input type="checkbox" name="authorizeRenewal" value="yes" required> I authorize ${money(l.price_cents)} every ${l.term_months} months until I cancel, with these benefits and term.</label><label><input type="checkbox" name="emailConsent" value="yes"> Email me news and appeals. Optional; my receipt is sent either way.</label><label class="sr" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label>${siteKey?`<div class="cf-turnstile" data-sitekey="${e(siteKey)}" data-action="giving"></div>`:''}<button${siteKey?'':' disabled'}>Join with automatic renewal</button></form><p><a href="/giving/portal">Manage my giving</a></p>`)
}
