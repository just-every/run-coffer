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
import { appealDetail, appeals } from '../appeals'
import { appealCloseout, hasAppealCloseout } from '../appeal-results'
import { managed } from '../giving/stripe'
import { exactUsd } from '../money'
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
 return `<div class="grid wide"><div>${box('Appeals', list.length ? `<ul class="list">${list.map(a => `<li><a href="/app/appeals/${e(a.id)}">${e(a.name)}</a> · ${a.channel === 'email' ? 'email' : 'mail'} · ${a.channel==='mail'?`${JSON.parse(a.segment).pieceCount??a.recipients} mail pieces`:`${a.recipients} recipients`} ${a.status==='approved'?chip('Approved','info'):status(a.status)}<br><span class="muted">Prepared ${when(a.prepared_at, tz)} by ${e(a.prepared_by_name)}${a.prepared_by_role === 'agent' ? ' (agent)' : ''}${a.sent_on ? ` · sent ${longDay(a.sent_on)}` : ''}</span></li>`).join('')}</ul>` : empty('No appeals yet. Record donor consent, then prepare an audience.'))}</div><div>${prepare}${connection}</div></div><div class="grid wide"><div>${await welcomePanel(c)}${await journeysPanel(c)}</div><div>${await repliesPanel(c)}</div></div>`
}

/** "Gave since October 18, 2025 · at least $100.00 in that time · any fund": the saved audience rule in words. */
const audienceRule = (segment: { givenSince?: string | null; minTotalCents?: number; fund?: string | null; annualList?: string; listYear?: number;emailType?:string }) =>
 [segment.emailType?'Email contact: '+segment.emailType:'',segment.annualList ? `${segment.annualList.toUpperCase()} for ${segment.listYear}` : '', segment.givenSince ? `Gave since ${longDay(segment.givenSince)}` : 'Any giving date', segment.minTotalCents ? `at least ${money(segment.minTotalCents)} in that time` : '', segment.fund ? `to ${segment.fund}` : 'any fund'].filter(Boolean).join(' · ')

export async function appealPage(c: Context, appealId: string) {
 const {connection:conn}=await emailConnection(c), label=conn?providerTitle(conn.provider):''
 const { appeal: a, recipients, approval, consentChanged:consentChangedCount, restrictionChanged, addressChanged,mailPieces,pieceCount,mergeReview, emailSource, message, messages, results, inclusions } = await appealDetail(c, appealId), boss = manager(c.actor), tz = (await settings(c)).timezone, day = today(tz, new Date(c.now))
 const consentChanged=consentChangedCount+restrictionChanged+Number(addressChanged)
 const closeout = results.bound && await hasAppealCloseout(c,appealId)
  ? `<p><a href="/app/appeals/${e(a.id)}/closeout">Open appeal closeout report</a></p>` : ''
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
 <div>${grouped}${inclusionPanel}${box('Run purpose',JSON.parse(a.segment).purpose==='newsletter'?'Newsletter topic · Not an ask':'Appeal · Asks for money')}${resultsPanel(results,closeout)}${box('Decision', decided + send + actions)}${emailSource?box('Donation link',`<p><a href="${e(emailSource.url)}">Open campaign giving page</a></p>${details({'Campaign page':emailSource.slug,Fund:emailSource.fund,'Appeal code':emailSource.code,Channel:'Email'})}<p>This run-wide link records attribution. It identifies no recipient and establishes no consent or delivery.</p>`):''}${finish}${blankReview}${preview}${progress}${box('Left out', (lastAskDates?`<ul class="list">${lastAskDates}</ul>`:'')+(excluded.length ? `<ul class="list">${excluded.map(([reason, n]) => `<li>${chip(n)} ${e(reason)}</li>`).join('')}</ul>` : empty('Nobody in the segment was left out.')))}${details({ 'Appeal ID': a.id, Audience: audienceRule(JSON.parse(a.segment)), 'Content hash': a.content_hash, 'Export hash': a.export_hash ?? '' })}</div></div>`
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

function resultsPanel(results: Awaited<ReturnType<typeof import('../appeal-results').appealResults>>, closeout: string) {
 return box('Results',closeout+(results.bound ? details({'Response code':results.code,Recipients:results.recipients,Delivered:results.delivered===null?'Unknown':results.delivered,'Delivery unknown':results.deliveryUnknown,Opened:'Unknown',Clicked:'Unknown',Responded:results.responded,'Response rate':String(Math.round(results.responseRate!*10000)/100)+'%',Gifts:results.gifts,Dollars:money(results.dollarsCents!), 'Average gift':results.averageGiftCents===null?'Unknown':money(results.averageGiftCents!),...(results.pieceCount===null?{}:{'Mail pieces':results.pieceCount,'Responded pieces':results.respondedPieces,'Piece response rate':results.pieceResponseRate===null?'Unknown':String(Math.round(results.pieceResponseRate*10000)/100)+'%'}),Cost:money(results.costCents!), 'Net return':money(results.returnCents!),'Return on cost':results.returnRatio===null?'Unknown':String(Math.round(results.returnRatio!*10000)/100)+'%'}).replace('<details class="facts">','<details class="facts" open>')+(results.pieces.length?'<h3>Piece replies</h3><ul class="list">'+results.pieces.map(p=>'<li>'+e(p.name)+' · <code>'+e(p.code)+'</code> · '+(p.responded?'Responded':'No remaining reply gift')+' · '+p.gifts+' gifts · '+money(p.dollarsCents)+'</li>').join('')+'</ul>':'')+'<p class="muted">Tracking stays off. Unknown is not zero. Delivery counts only confirmed provider delivery; mail delivery is unknown. Net ledger dollars include signed corrections. Cost is the recorded run cost.</p>'+ (results.comparison.length?'<h3>Earlier appeals</h3><ul class="list">'+results.comparison.map(r=>'<li><a href="/app/appeals/'+e(r.id)+'">'+e(r.name)+'</a> · '+r.recipients+' recipients · '+r.responded+' responded · '+r.gifts+' gifts · '+money(r.dollarsCents)+' · cost '+money(r.costCents)+' · net return '+money(r.returnCents)+'</li>').join('')+'</ul>':'<p>No earlier bound appeals.</p>') : '<p>'+e(results.note)+'</p>'))
}

const closeoutStyles = `
*{box-sizing:border-box}
html{background:#f3f4f3;color:#182128;font:16px/1.45 Arial,Helvetica,sans-serif}
body{margin:0;padding:16px;overflow-wrap:anywhere}
main,nav{max-width:8.5in;margin:0 auto 16px;padding:24px;background:white;border:1px solid #c7ccca;border-radius:12px}
nav p{margin:8px 0}form{display:flex;flex-wrap:wrap;align-items:end;gap:8px}
form label{display:grid;gap:4px;min-width:0}select{width:100%;max-width:100%}
select,button{font:inherit;padding:6px}a{color:#174f78;text-underline-offset:3px}
h1{margin:0;font-size:1.6em}h2{margin:24px 0 6px;font-size:1.15em}h3{margin:18px 0 4px;font-size:1em}
header{border-bottom:1px solid #c7ccca;padding-bottom:8px}p{margin:6px 0}
table{width:100%;border-collapse:collapse;table-layout:fixed;text-align:left}
th,td{padding:6px;border-bottom:1px solid #c7ccca;vertical-align:top}
.amount{text-align:right;font-variant-numeric:tabular-nums}
.trace .amount{width:18%}.trace th:last-child{width:32%}
small{display:block}.money-row th{width:32%}
@media screen and (max-width:600px){main,nav{padding:14px}form label{width:100%}th,td{padding:4px}}
@page{size:letter;margin:.5in}
@media print{
 html{background:white;color:black;font-size:10pt}body{padding:0}
 main{max-width:none;margin:0;padding:0;border:0;border-radius:0}nav{display:none}
 h2,h3{break-after:avoid}tr{break-inside:avoid}a{color:inherit}
}
`

const closeoutMoney = (cents: bigint | number | string) => exactUsd(String(cents))
type Comparison = NonNullable<Awaited<ReturnType<typeof appealCloseout>>['comparison']>

function closeoutDonors(comparison: Comparison) {
 const { earlier, renewed, lapsed } = comparison
 const count = renewed.length + lapsed.length
 const retention = count
  ? `<p>${renewed.length} of ${count} donors from ${e(earlier.name)} renewed (${Math.round(renewed.length / count * 100)}%).</p>`
  : '<p>No donors had positive net giving in the earlier appeal.</p>'
 const list = (heading: string, rows: Comparison['renewed']) => `<section><h3>${heading} (${rows.length})</h3>${rows.length
  ? `<ul>${rows.map(donor => `<li><a href="/app/donors/${e(donor.id)}">${e(donor.name)}</a> · ${closeoutMoney(donor.earlier)} earlier · ${closeoutMoney(donor.current)} current</li>`).join('')}</ul>`
  : '<p>None.</p>'}</section>`
 return `<section aria-labelledby="closeout-donors"><h2 id="closeout-donors">Donor renewal</h2>${retention}
  <p>Renewal uses positive net giving to both appeals.</p>
  ${list('Renewed',renewed)}${list('Lapsed',lapsed)}</section>`
}

function closeoutFunds(c: Context, comparison: Comparison, current: Comparison['earlier']) {
 const { earlier, funds, totals } = comparison
 const quickbooksAvailable = c.actor.role === 'owner' && c.env && !managed(c.env)
 const summaryRow = (label: string, prior: bigint | number, latest: bigint | number) =>
  `<tr class="money-row"><th scope="row">${e(label)}</th><td class="amount">${closeoutMoney(prior)}</td><td class="amount">${closeoutMoney(latest)}</td></tr>`
 const summary = `<table aria-label="Net dollars by fund"><thead><tr><th scope="col">Fund</th><th scope="col" class="amount">${e(earlier.name)}</th><th scope="col" class="amount">${e(current.name)}</th></tr></thead>
  <tbody>${funds.map(([fund, row]) => summaryRow(fund,row.earlier,row.current)).join('')}</tbody>
  <tfoot>${summaryRow('Total net gifts',totals.earlier,totals.current)}${summaryRow('Appeal cost',earlier.cost_cents,current.cost_cents)}
  ${summaryRow('Net return',totals.earlier-BigInt(earlier.cost_cents),totals.current-BigInt(current.cost_cents))}</tfoot></table>`
 const trace = funds.map(([fund, row],index) => `<section aria-labelledby="closeout-fund-${index}"><h3 id="closeout-fund-${index}">${e(fund)}</h3>
  <table class="trace"><thead><tr><th scope="col">Appeal and ledger entry</th><th scope="col" class="amount">Net</th><th scope="col">Recorded accounting</th></tr></thead>
  <tbody>${row.entries.map(line => {
   const source = `<a href="/app/donors/${encodeURIComponent(line.donor_id)}#gift-${encodeURIComponent(line.id)}">${e(line.donor_name ?? 'Erased donor')}</a>`
   const matches = line.matches.map(match => {
    const item = encodeURIComponent(match.source_id)
    const adjustment = match.adjustment_id ? `#adjustment-${encodeURIComponent(match.adjustment_id)}` : ''
    const href = match.provider === 'QuickBooks Online' && quickbooksAvailable
     ? `/app/payouts/quickbooks/${match.source}/${item}${adjustment}`
     : `/app/payouts/${match.source === 'batch' ? 'batches/' : ''}${item}`
    return `<a href="${href}">${e(match.provider)} ${e(match.external_id)}</a><small>${match.adjustment_id ? 'Adjustment ' + e(match.adjustment_id) : e(match.source) + ' ' + e(match.source_id)}</small>`
   }).join('')
   return `<tr><td>${e(line.run.name)} · ${source}<small>${e(line.received_on)} · Entry ${e(line.id)}</small></td>
    <td class="amount">${closeoutMoney(line.amount_cents)}</td><td>${matches || 'Unmatched'}</td></tr>`
  }).join('')}</tbody></table></section>`).join('')
 return { summary: `<section aria-labelledby="closeout-funds"><h2 id="closeout-funds">Net dollars by fund</h2>${summary}</section>`,
  trace: `<section aria-labelledby="closeout-trace"><h2 id="closeout-trace">Ledger and accounting trace</h2>
  <p>Signed ledger entries include reversals and refunds. Accounting references identify saved, confirmed postings. A posting can include other gifts or fees.</p>
  ${trace || '<p>No attributed ledger entries.</p>'}</section>` }
}

export async function appealCloseoutPage(c: Context, appealId: string, earlierId: string | null) {
 const { current, choices, comparison } = await appealCloseout(c,appealId,earlierId)
 const { organisation, timezone } = await settings(c)
 const appealUrl = `/app/appeals/${e(current.id)}`
 const picker = comparison ? `<form method="get" action="${appealUrl}/closeout">
  <label>Earlier appeal <select name="earlier">${choices.map(run => `<option value="${e(run.id)}"${run.id === comparison.earlier.id ? ' selected' : ''}>${e(run.name)} · ${longDay(today(timezone,new Date(run.prepared_at)))}</option>`).join('')}</select></label>
  <button>Compare appeals</button></form><p>Use your browser’s Print menu to print or save as PDF.</p>` : ''
 const funds = comparison && closeoutFunds(c,comparison,current)
 const content = comparison && funds ? `${funds.summary}${closeoutDonors(comparison)}${funds.trace}` :
  '<p>No earlier completed appeal has a response code.</p>'
 return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Appeal closeout report · ${e(current.name)}</title><style>${closeoutStyles}</style></head><body>
  <nav aria-label="Report controls"><p><a href="${appealUrl}">Back to appeal</a></p>${picker}</nav>
  <main><header><h1>Appeal closeout report</h1><p>${e(organisation)}</p><p>${e(current.name)} · ${e(current.code)}${comparison ? ` compared with ${e(comparison.earlier.name)} · ${e(comparison.earlier.code)}` : ''}</p>
  <p>Report as of ${longDay(today(timezone,new Date(c.now)))}</p></header>${content}</main></body></html>`,{ headers: {
  'content-type':'text/html; charset=utf-8','cache-control':'no-store','referrer-policy':'no-referrer',
  'x-content-type-options':'nosniff',
  'content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
 } })
}
