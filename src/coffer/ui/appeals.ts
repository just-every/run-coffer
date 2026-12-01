import { campaigns } from '../giving/campaigns'
import { journeysPanel } from '../communications/journeys-ui'
import { publishedTemplateFields } from '../letter-templates'
import { savedLists } from '../saved-lists'
import { welcomePanel } from '../communications/welcome-ui'
import { repliesPanel } from '../communications/replies-ui'
import { preferenceState } from '../communications/preferences'
import { emailConnection, providerTitle } from '../communications/connection'
import { appealListName, sendBatch } from '../communications/commands'
import { mangoMessage } from '../communications/mango-message'
import { manager } from '../auth'
import { all, today, type Context, type Row } from '../db'
import { appealDetail, appeals, callPriorityDate, routedAppeals, routedAppealDetail, routedChannels } from '../appeals'
import { settings } from '../settings'
import { area, box, chip, details, e, empty, field, form, longDay, money, select, status, when } from './common'
import { ledgerCard } from './ledger'

export async function appealsPage(c: Context, draft: { error: string; values: Record<string, any> } | null = null, url?: URL) {
 const v = (key: string) => draft?.values?.[key] ?? (key === 'annualList' ? url?.searchParams.get('annualList') : key === 'listYear' ? url?.searchParams.get('listYear') : '') ?? ''
 const includeChoices=await all(c,"SELECT id,name FROM cf_donors WHERE erased_at IS NULL AND constituent_status='active' AND NOT EXISTS(SELECT 1 FROM cf_donor_merges WHERE donor_id=cf_donors.id) ORDER BY name")
 const list = await appeals(c), boss = manager(c.actor), tz = (await settings(c)).timezone
 const {connection:conn,unavailable}=await emailConnection(c), prefs=await preferenceState(c)
 const label=conn?providerTitle(conn.provider):'Email marketing'
 const connection=box('Email marketing', `<p>${conn?`${chip('Connected','ok')} ${e(label)}${conn.provider==='mango'?` at ${e(conn.origin)}`:` · audience “${e(conn.listName)}”`}`:e(unavailable)}</p><p><a class="button${conn?' secondary':''}" href="/app/appeals/connect">${conn?'Connection settings':'Connect Mango or Mailchimp'}</a></p>${boss&&conn?form('marketing.sync',`<p>Read ${e(label)} opt-outs and send Coffer email withdrawals to ${e(label)}. Receipt email stays available.</p>`,'Sync email preferences',{}, 'secondary'):''}${prefs.length?`<ul class="list">${prefs.map(p=>`<li><a href="/app/donors/${e(p.donor_id)}">${e(p.name)}</a> ${chip(p.state)}<p>${e(p.note)}</p></li>`).join('')}</ul>`:''}`)
 const mergeFields=(await publishedTemplateFields(c)).messages.find(m=>m.kind==='appeal')!.fields.map(key=>[key,`{{${key}}}`] as [string,string])
 const prepare = boss ? box('Prepare an appeal', `${draft ? `<p class="alert" role="alert">${e(draft.error)}</p>` : ''}${form('appeal.prepare', `${select('Saved live list (optional)','listId',[['','All constituents'],...((boss?await savedLists(c):[]).map(l=>[l.id,l.name] as [string,string]))],v('listId'))}${field('Appeal name', 'name', 'text', v('name'), 'required placeholder="Spring 2026 appeal"')}${select('Email contact choice','emailType',[['','Primary'],['personal','Personal'],['work','Work'],['other','Other']],v('emailType'))}${select('Postal address choice','addressType',[['','Primary or active seasonal'],['home','Home'],['work','Work'],['vacation','Vacation'],['seasonal','Active seasonal'],['other','Other']],v('addressType'))}${select('One piece per (postal mail)','onePiecePer',[['household','Household'],['constituent','Constituent'],['gift','Gift']],v('onePiecePer')||'household')}${field('Estimated postage per piece (USD, optional)','postagePerPiece','text',v('postagePerPiece'),'inputmode="decimal"')}${select('Run purpose','purpose',[['appeal','Appeal — asks for money'],['newsletter','Newsletter topic — not an ask']],v('purpose')||'appeal')}${field('Appeal cost (USD, optional)', 'cost', 'text', v('cost'), 'inputmode="decimal"')}<p class="muted">A permanent response code is created for this run. Postal mail also creates a code for each piece. Enter the piece code on its reply gift. Its ask uses the last remaining hard-credit gift amount; no prior gift leaves the ask blank.</p><div class="fields">${select('Channel', 'channel', [['email', 'Email'], ['mail', 'Postal mail']], v('channel'))}${field('Fund donors (optional)', 'fund', 'text', v('fund'), 'placeholder="Unrestricted"')}${select('Annual giving list (optional)', 'annualList', [['','Any donor'],['lybunt','LYBUNT'],['sybunt','SYBUNT']], v('annualList'))}${field('List year (optional)', 'listYear', 'number', v('listYear'), 'min="1900"')}${field('Gave since (optional)', 'givenSince', 'date', v('givenSince'))}${field('At least this much since then (USD, optional)', 'minTotal', 'text', v('minTotal'), 'inputmode="decimal"')}</div><fieldset class="edit"><legend>Email message</legend><p class="muted">To send by email, fill in both the subject and the message. Leave both blank to download the list for another mailing tool, or for postal mail.</p>${select('Donation campaign (optional)','donationCampaignId',[['','No donation link'],...(await campaigns(c)).map(row=>[row.id,row.name+' · '+row.fund] as [string,string])],v('donationCampaignId'))}<p>A selected campaign adds its one-time giving link to the exact message reviewed before approval.</p>${field('Email subject (required to send by email)', 'subject', 'text', v('subject'), 'maxlength="250"')}${area('Email message (required to send by email)', 'body', v('body'), 'maxlength="12000" rows="6"')}${select('Merge field','fieldKey',mergeFields)}${select('Insert into','fieldTarget',[['subject','Email subject'],['body','Email message']])}<button name="insertField" value="yes" formnovalidate>Insert merge field</button><p class="muted"><a href="/api/coffer/template-fields">Published field list</a>. Use {{field|literal default}} for absent values. Gift or interaction fields without a particular record need a default. Prepared wording and used fields are frozen per recipient; review every empty field before approval.</p></fieldset><fieldset><legend>Deliberate inclusion for this run only</legend>${select('Include one restricted donor (optional)','includeDonorId',[['','Keep the default restriction exclusions'],...includeChoices.map(d=>[d.id,d.name] as [string,string])],v('includeDonorId'))}${field('Reason for deliberate inclusion','includeReason','text',v('includeReason'))}<p>The reason and your name are saved on this run and the donor’s timeline. This never overrides channel consent or constituent status.</p></fieldset><p class="muted">Only donors whose latest answer for this channel is yes are included. Everyone else is counted and left out.</p>`, 'Prepare audience')}`) : ''
 const routed = boss ? await routedAppealsPanel(c,today(tz,new Date(c.now))) : ''
 return `<div class="grid wide"><div>${routed}${box('Appeals', list.length ? `<ul class="list">${list.map(a => `<li><a href="/app/appeals/${e(a.id)}">${e(a.name)}</a> · ${a.channel === 'email' ? 'email' : 'mail'} · ${a.channel==='mail'?`${JSON.parse(a.segment).pieceCount??a.recipients} mail pieces`:`${a.recipients} recipients`} ${a.status==='approved'?chip('Approved','info'):status(a.status)}<br><span class="muted">Prepared ${when(a.prepared_at, tz)} by ${e(a.prepared_by_name)}${a.prepared_by_role === 'agent' ? ' (agent)' : ''}${a.sent_on ? ` · sent ${longDay(a.sent_on)}` : ''}</span></li>`).join('')}</ul>` : empty('No appeals yet. Record donor consent, then prepare an audience.'))}</div><div>${prepare}${connection}</div></div><div class="grid wide"><div>${await welcomePanel(c)}${await journeysPanel(c)}</div><div>${await repliesPanel(c)}</div></div>`
}


const routedLabels = {email:'Email list', mail:'Print batch', phone:'Call list'}
const channelLabels = {email:'Email', mail:'Mail', phone:'Phone'}

async function routedAppealsPanel(c: Context, day: string) {
 const saved = await routedAppeals(c)
 return box('Route one appeal', form('appeal.prepareRouted',
  `${field('Routed appeal name','name','text','','required maxlength="200"')}
  ${field('Prioritize calls for last gifts on or before','callBefore','date',callPriorityDate(day),`max="${day}"`)}
  <p>Donors with an older gift qualify for a call first. For other donors, Coffer tries email, then mail, then phone. Every route requires current permission and a usable contact.</p>
  <p>For the print batch, <a href="/app/addresses">complete an address pass</a> before preparing the preview.</p>`,
  'Preview email, print and calls') +
  (saved.length ? `<ul class="list">${saved.map(a => `<li><a href="/app/appeals/routed/${e(a.id)}">${e(a.name)}</a> ${chip(a.approved_at ? 'Approved' : 'Preview')}</li>`).join('')}</ul>` : ''))
}

export async function routedAppealPage(c: Context, appealId: string) {
 const {appeal,lists,excluded} = await routedAppealDetail(c,appealId)
 const back = '<p><a href="/app/appeals">Back to Appeals</a></p>'
 const title = `<h2>${e(appeal.name)}</h2>`
 if (!lists) return back + title + '<p class="alert" role="alert">Giving, contact, consent or permission details changed. Return to Appeals and prepare a new preview.</p>'
 const tz = (await settings(c)).timezone
 const reviewed = `<p>Prepared by ${e(appeal.prepared_by_name)} on ${when(appeal.prepared_at,tz)}.${appeal.approved_at ? ` Approved by ${e(appeal.approved_by_name)} on ${when(appeal.approved_at,tz)}.` : ''}</p>`
 const groups = routedChannels.map(channel => {
  const rows = lists[channel], label = routedLabels[channel]
  const downloadLabel = `Download ${label.toLowerCase()} (CSV)`
  const file = !appeal.approved_at || !rows.length ? '' : channel === 'phone' ?
   `<p><a class="button secondary" href="/app/appeals/routed/${e(appeal.id)}/${channel}.csv">${downloadLabel}</a></p>` :
   form('appeal.exportRouted','',downloadLabel,{appealId:appeal.id,channel},'secondary')
  return box(`${label} (${rows.length})`,file + (rows.length ? `<ul class="list">${rows.map(r => `<li><a href="/app/donors/${e(r.id)}">${e(r.name)}</a><br>${e(r.destination.value)}<br><span class="muted">Last gift ${longDay(r.lastGift)} · ${money(r.askCents)}</span></li>`).join('')}</ul>` : empty('No donors assigned.')))
 }).join('')
 const exclusions = excluded.map(({id,name,reason}) => {
  const description = typeof reason === 'string' ? e(reason) :
   routedChannels.map(channel => `${channelLabels[channel]} (${e(reason[channel])})`).join(' · ')
  return `<li><a href="/app/donors/${e(id)}">${e(name)}</a> · ${description}</li>`
 })
 const excludedPanel = exclusions.length ? `<details><summary>View exclusion reasons</summary><ul class="list">${exclusions.join('')}</ul></details>` : empty('Nobody was left out.')
 const approval = !appeal.approved_at && routedChannels.some(channel => lists[channel].length) ?
  form('appeal.approveRouted','<p>Approval releases these lists for email, postal mail and staff calls. Download the CSVs to use them in your tools.</p>',
   'Approve and release lists',{appealId:appeal.id}) : ''
 return back + title + reviewed + `<p>Call priority for last gifts on or before ${longDay(appeal.call_before)}.</p>` +
  approval + `<div class="grid wide">${groups}${box(`Left out (${excluded.length})`,excludedPanel)}</div>`
}

/** "Gave since October 18, 2025 · at least $100.00 in that time · any fund": the saved audience rule in words. */
const audienceRule = (segment: { givenSince?: string | null; minTotalCents?: number; fund?: string | null; annualList?: string; listYear?: number;emailType?:string }) =>
 [segment.emailType?'Email contact: '+segment.emailType:'',segment.annualList ? `${segment.annualList.toUpperCase()} for ${segment.listYear}` : '', segment.givenSince ? `Gave since ${longDay(segment.givenSince)}` : 'Any giving date', segment.minTotalCents ? `at least ${money(segment.minTotalCents)} in that time` : '', segment.fund ? `to ${segment.fund}` : 'any fund'].filter(Boolean).join(' · ')

export async function appealPage(c: Context, appealId: string) {
 const {connection:conn}=await emailConnection(c), label=conn?providerTitle(conn.provider):''
 const { appeal: a, recipients, approval, consentChanged:consentChangedCount, restrictionChanged, addressChanged,mailPieces,pieceCount,mergeReview, emailSource, message, messages, results, inclusions } = await appealDetail(c, appealId), boss = manager(c.actor), tz = (await settings(c)).timezone, day = today(tz, new Date(c.now))
 const consentChanged=consentChangedCount+restrictionChanged+Number(addressChanged)
 const v = { appealId: a.id, version: a.version }, excluded = Object.entries(JSON.parse(a.excluded) as Record<string, number>).filter(([, n]) => n > 0)
 const lastAskDates=Object.entries(JSON.parse(a.segment).lastAskDates??{}).map(([day,n])=>`<li>${e(n)} at solicitation limit · Last ask ${e(day)}</li>`).join('')
 const complete=Boolean(message)&&recipients.every(r=>r.communication_id)
 const warning = complete && consentChanged ? '<p class="notice">Preferences changed after these submissions. Future appeals use the current answers.</p>' : consentChanged && ['prepared', 'approved'].includes(a.status) ? `<p class="alert" role="alert">Recipient permission, address, status or solicitation choices changed since this audience was prepared. Discard it and prepare it again.</p>` : ''
 const waiting=recipients.filter(r=>!r.communication_id).length, batch=conn?sendBatch(conn.provider):0
 const plural=(n:number,word:string)=>`${n} ${word}${n===1?'':'s'}`
 const sendable = boss && a.channel==='email' && message && ['approved','exported','sent'].includes(a.status) && !consentChanged && waiting>0
 const send = !sendable ? '' : !conn ? `<p>To send this email, connect Mango or Mailchimp first. Coffer keeps this approved appeal until you do.</p><p><a class="button" href="/app/appeals/connect">Connect Mango or Mailchimp</a></p>`
  : form('appeal.send', `<p>${conn.provider==='mango'?`Adds ${waiting>batch?`the next ${batch} of ${plural(waiting,'recipient')}`:waiting===1?'the one approved recipient':`all ${waiting} approved recipients`} to the Mango list “${e(appealListName(a))}”, with their consent. You approve the email in Mango next.`:`Sends to ${waiting>batch?`the next ${batch} of ${plural(waiting,'recipient')}`:waiting===1?'the one approved recipient':`all ${waiting} approved recipients`} through Mailchimp, checking each subscription first.`} Pressing again never sends twice.</p>`, conn.provider==='mango'?(waiting>batch?'Add the next recipients to Mango':'Add recipients to Mango'):(waiting>batch?'Send the next recipients through Mailchimp':'Send through Mailchimp'),v)
 const listed=messages.filter(m=>m.provider==='mango'&&m.status==='listed').length
 const finish = conn?.provider==='mango' && message && listed ? box('Finish in Mango',`<ol class="steps"><li>Open <a href="${e(conn.origin)}/campaigns">Mango → Campaigns</a> and start a new email campaign.</li><li>For the audience, choose the list <strong>${e(appealListName(a))}</strong> (${plural(listed,'donor')}).</li><li>Copy this subject and message in. <code>{{displayName}}</code> is how Mango writes each donor’s name.</li><li>Leave the message category as <strong>newsletter</strong>: that is the permission Coffer passed on for these donors. Review it, approve it and choose when it goes. Mango sends it and lists every send under the campaign’s results. (A copy of Mango running on your own computer never sends; use your hosted Mango.)</li></ol>${mangoMessage(message)}`) : ''
 const progress=messages.length?box('Email submissions',`<ul class="list">${messages.map(m=>`<li><a href="/app/donors/${e(m.donor_id)}">${e(m.name)}</a> ${chip(m.remote_status??(m.status==='listed'?'On Mango list':m.status))}<p>${e(m.note)}</p></li>`).join('')}</ul>${boss&&conn?.provider==='mailchimp'?form('marketing.refresh','','Refresh email results'):''}`):''
 const blankReview=mergeReview.length?box('Empty appeal fields',`<p>These frozen recipients contain empty fields. Review them before approval; discard and prepare again to use corrected data or literal defaults.</p><ul>${mergeReview.map(r=>`<li><a href="/app/donors/${e(r.donorId)}">${e(r.recipientName)}</a>: ${r.fields.map((key:string)=>`<code>{{${e(key)}}}</code>`).join(', ')}</li>`).join('')}</ul>`):''
 const preview=message?box(a.status==='prepared'?'Prepared message':a.status==='discarded'?'Saved message':'Approved message',`<h3>${e(message.subject)}</h3><p class="copy" style="white-space:pre-wrap">${e(message.body)}</p>`):''
 const actions = !boss ? '<p class="muted">An owner or admin approves, exports and records appeals.</p>'
  : a.status === 'prepared' ? `<div class="actions">${consentChanged?'':form('appeal.approve', '', 'Approve this audience', v)}${form('appeal.discard', '', 'Discard', v, 'secondary')}</div>`
  : a.status === 'approved' && complete ? `<p>${listed?'Every recipient is on the Mango list. Finish the campaign in Mango below.':'Every recipient has a saved submission. Refresh email results below to check the provider’s progress.'}</p>`
  : a.status === 'approved' ? `<p>${message?`Send the saved email${label?` through ${e(label)}`:''}, or export`:'Export'} the audience for your mailing tool.</p><div class="actions">${consentChanged?'':form('appeal.export', '', 'Export audience', v)}${messages.length?'':form('appeal.discard', '', 'Discard', v, 'secondary')}</div>`
  : a.status === 'exported' ? `<p><a class="button" href="/app/appeals/${e(a.id)}/recipients.csv">Download audience (CSV)</a></p>${form('appeal.markSent', field('Sent on', 'sentOn', 'date', day, 'required'), 'Record as sent', v)}`
  : a.status === 'sent' ? `<p>Sent on ${longDay(a.sent_on)}, recorded by ${e(a.sent_recorded_by)}. Each recipient’s history shows this appeal.</p><p><a href="/app/appeals/${e(a.id)}/recipients.csv">Download audience (CSV)</a></p>` : '<p>This appeal was discarded.</p>'
 const inclusionPanel=inclusions.length?box('Deliberate inclusions',`<ul class="list">${inclusions.map(r=>`<li><a href="/app/donors/${e(r.donor_id)}">Open included donor</a> · ${e(r.reason)} · ${e(r.actor_name)}</li>`).join('')}</ul>`):''
 const decided = approval ? `<p>Prepared by ${e(approval.prepared_by_name)} (${e(approval.prepared_by_role)}) · approved by ${e(approval.approved_by_name)} (${e(approval.approved_by_role)}) on ${when(approval.approved_at, tz)}.</p>` : `<p>Prepared by ${e(a.prepared_by_name)} (${e(a.prepared_by_role)}) on ${when(a.prepared_at, tz)}.</p>`
 const grouped=mailPieces.length?box('Mail pieces',`<p>${pieceCount} pieces after grouping · ${a.recipients} consenting constituents. ${JSON.parse(a.segment).postagePerPieceCents===null?'Postage estimate not configured.':'Estimated postage: '+money(pieceCount*JSON.parse(a.segment).postagePerPieceCents)+'.'}</p><ul class="list">${mailPieces.map(p=>{const s=JSON.parse(p.snapshot);return `<li><strong>${e(p.name)}</strong>${s.headStatus==='none'?' · No head selected':s.headStatus==='deceased'?' · Deceased head':''}${s.overridesReview?' · Overrides need review':''}<p>${e(JSON.parse(p.names).informal_salutation)}</p>${p.response_code?`<p>Reply code: <code>${e(p.response_code)}</code> · ${JSON.parse(a.segment).purpose==='newsletter'?'Newsletter · no ask':`Ask: ${p.ask_cents==null?'No prior monetary gift':money(p.ask_cents)}`} </p>`:''}<p>Current members as of ${e(s.asOf)}. ${s.gifts.length} distinct hard-credit gifts.</p></li>`}).join('')}</ul>`):''
 return `<p><strong>${e(a.name)}</strong> · ${a.channel === 'email' ? 'Email' : 'Postal mail'} · ${a.channel==='mail'?`${JSON.parse(a.segment).pieceCount??a.recipients} mail pieces`:`${a.recipients} recipients`} ${a.status==='approved'?chip('Approved','info'):status(a.status)}</p>${warning}<div class="grid wide"><div>${ledgerCard(`Recipients (${recipients.length})`, recipientTable(a, recipients, messages))}</div>
 <div>${grouped}${inclusionPanel}${box('Run purpose',JSON.parse(a.segment).purpose==='newsletter'?'Newsletter topic · Not an ask':'Appeal · Asks for money')}${resultsPanel(results)}${box('Decision', decided + send + actions)}${emailSource?box('Donation link',`<p><a href="${e(emailSource.url)}">Open campaign giving page</a></p>${details({'Campaign page':emailSource.slug,Fund:emailSource.fund,'Appeal code':emailSource.code,Channel:'Email'})}<p>This run-wide link records attribution. It identifies no recipient and establishes no consent or delivery.</p>`):''}${finish}${blankReview}${preview}${progress}${box('Left out', (lastAskDates?`<ul class="list">${lastAskDates}</ul>`:'')+(excluded.length ? `<ul class="list">${excluded.map(([reason, n]) => `<li>${chip(n)} ${e(reason)}</li>`).join('')}</ul>` : empty('Nobody in the segment was left out.')))}${details({ 'Appeal ID': a.id, Audience: audienceRule(JSON.parse(a.segment)), 'Content hash': a.content_hash, 'Export hash': a.export_hash ?? '' })}</div></div>`
}

/** One dense row per recipient: who and where, the frozen address the appeal goes to, and how far it got. */
function recipientTable(a: Row, recipients: Row[], messages: Row[]) {
 if (!recipients.length) return empty('Nobody is in this audience.')
 const sent = new Map(messages.map(m => [m.donor_id, m]))
 const state = (r: Row) => { const m = sent.get(r.donor_id); return m ? chip(m.remote_status ?? (m.status === 'listed' ? 'On Mango list' : m.status), m.status === 'failed' ? 'alarm' : 'info') : a.status === 'sent' ? chip('Sent', 'ok') : a.status === 'discarded' ? chip('Discarded') : chip('In audience') }
 const rows = recipients.map(r => { const at = r.address ? JSON.parse(r.address) : {}, town = [at.city, at.region].filter(Boolean).join(', ')
  return `<tr><td class="cf-who-cell"><a href="/app/donors/${e(r.donor_id)}"><strong>${e(r.name)}</strong></a><small${town ? '' : ' class="cf-none"'}>${town ? e(town) : 'No address on file'}</small></td><td class="cf-fund" data-label="${a.channel === 'email' ? 'Email' : 'Mail to'}">${e(a.channel === 'email' ? r.email : [at.line1, town, at.postalCode].filter(Boolean).join(' · '))}</td><td class="cf-status">${state(r)}</td></tr>` }).join('')
 return `<table class="cf-ledger-table cf-wrap"><thead><tr><th>Donor</th><th>${a.channel === 'email' ? 'Email' : 'Mail to'}</th><th>State</th></tr></thead><tbody>${rows}</tbody></table>`
}

function resultsPanel(results: Awaited<ReturnType<typeof import('../appeal-results').appealResults>>) {
 return box('Results',results.bound ? details({'Response code':results.code,Recipients:results.recipients,Delivered:results.delivered===null?'Unknown':results.delivered,'Delivery unknown':results.deliveryUnknown,Opened:'Unknown',Clicked:'Unknown',Responded:results.responded,'Response rate':String(Math.round(results.responseRate!*10000)/100)+'%',Gifts:results.gifts,Dollars:money(results.dollarsCents!), 'Average gift':results.averageGiftCents===null?'Unknown':money(results.averageGiftCents!),...(results.pieceCount===null?{}:{'Mail pieces':results.pieceCount,'Responded pieces':results.respondedPieces,'Piece response rate':results.pieceResponseRate===null?'Unknown':String(Math.round(results.pieceResponseRate*10000)/100)+'%'}),Cost:money(results.costCents!), 'Net return':money(results.returnCents!),'Return on cost':results.returnRatio===null?'Unknown':String(Math.round(results.returnRatio!*10000)/100)+'%'}).replace('<details class="facts">','<details class="facts" open>')+(results.pieces.length?'<h3>Piece replies</h3><ul class="list">'+results.pieces.map(p=>'<li>'+e(p.name)+' · <code>'+e(p.code)+'</code> · '+(p.responded?'Responded':'No remaining reply gift')+' · '+p.gifts+' gifts · '+money(p.dollarsCents)+'</li>').join('')+'</ul>':'')+'<p class="muted">Tracking stays off. Unknown is not zero. Delivery counts only confirmed provider delivery; mail delivery is unknown. Net ledger dollars include signed corrections. Cost is the recorded run cost.</p>'+ (results.comparison.length?'<h3>Earlier appeals</h3><ul class="list">'+results.comparison.map(r=>'<li><a href="/app/appeals/'+e(r.id)+'">'+e(r.name)+'</a> · '+r.recipients+' recipients · '+r.responded+' responded · '+r.gifts+' gifts · '+money(r.dollarsCents)+' · cost '+money(r.costCents)+' · net return '+money(r.returnCents)+'</li>').join('')+'</ul>':'<p>No earlier bound appeals.</p>') : '<p>'+e(results.note)+'</p>')
}
