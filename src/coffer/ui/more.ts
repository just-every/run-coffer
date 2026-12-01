import { callRankPolicy } from '../call-ranking'
import { personalEmailAddress } from '../communications/replies'
import { taskTeamPanel } from './task-team'
import { taskPolicy } from '../call-tasks'
import { pledgeTemplatePanel } from './pledge-template'
import { customDefinitionsPanel } from './custom-fields'
import { customFieldNames } from '../custom-fields'
import { receiptRuleFields } from './receipt-rules'
import { manager, type Actor } from '../auth'
import type { Context, Row } from '../db'
import { LETTER, settings } from '../settings'
import { all, one } from '../db'
import { letterTemplates } from '../letter-templates'
import { letterTemplatesBox } from './letter-templates'
import { area, box, chip, e, field, form, guide, money, select, when } from './common'

export function morePage(actor: Actor) {
 const boss = manager(actor)
 return `<ul class="tiles">
  <li><a href="/app/reports/builder"><strong>Report builder</strong><span>Build, save and share reports, or open a report shared with you.</span></a></li>
  ${boss?'<li><a href="/app/report-schedules"><strong>Scheduled reports</strong><span>Email selected reports weekly or monthly.</span></a></li>':''}
  ${boss ? '<li><a href="/app/audit"><strong>Audit log</strong><span>Browse and export changes, approvals, downloads, sign-ins and agent actions.</span></a></li>' : ''}
  ${boss?'<li><a href="/app/exports"><strong>Export donor records</strong><span>Save live search lists and download CSVs by record type.</span></a></li>':''}
  ${boss?'<li><a href="/app/addresses"><strong>Addresses</strong><span>Verify postal addresses and review licensed change-of-address passes.</span></a></li>':''}
  ${boss?'<li><a href="/app/gift-rules"><strong>Gift rules</strong><span>Review first-gift tags, thank-you calls and fund notifications.</span></a></li>':''}
  ${boss?'<li><a href="/app/texts"><strong>Text messages</strong><span>Review SMS permission, prepare an appeal or thank-you and approve a text run.</span></a></li>':''}
  <li><a href="/app/duplicates"><strong>Possible duplicates</strong><span>Compare donor records, combine their histories and undo a merge.</span></a></li>
  ${boss ? '<li><a href="/app/agent"><strong>Development agent</strong><span>Reconcile gifts, recover monthly gifts, queue receipts and draft stewardship.</span></a></li>' : ''}
  ${boss ? '<li><a href="/app/move-in/crm"><strong>Move in from a CRM</strong><span>Little Green Light, Bloomerang or Raiser’s Edge NXT exports, with totals checked before switching.</span></a></li>' : ''}
  ${boss ? '<li><a href="/app/move-in"><strong>Move in from Stripe</strong><span>Bring a year of customers and charges, review, apply or undo.</span></a></li>' : ''}
  ${boss?'<li><a href="/app/reports/custom-fields"><strong>Gift custom fields</strong><span>Gift columns and exact totals grouped by a custom field.</span></a></li>':''}
  <li><a href="/app/funds"><strong>Giving by fund</strong><span>Each payment and its fund allocations, with accounting CSV.</span></a></li>
  <li><a href="/app/gifts/attribution"><strong>Gift attribution</strong><span>Totals by fund, campaign, appeal and channel that sum to the ledger; define appeals and tracked links.</span></a></li>
  <li><a href="/app/reports/states"><strong>Giving by state</strong><span>Donors, gifts and dollars per state for charitable-solicitation registrations, with CSV.</span></a></li>
 <li><a href="/app/settings"><strong>Letter settings</strong><span>Organization name, EIN, threshold and your letter wording.</span></a></li>
  ${boss ? '<li><a href="/app/reports/honor-roll"><strong>Honor roll</strong><span>Recognition names, anonymous gifts and giving levels, with a private CSV export.</span></a></li>' : ''}
  ${boss ? '<li><a href="/app/data"><strong>Data &amp; access</strong><span>Backup and restore, people and roles, agent keys, erasure.</span></a></li>' : ''}
  <li><a href="/auth/settings/identity"><strong>Sign-in settings</strong><span>Your account and how people sign in.</span></a></li>
 </ul>`
}

export async function settingsPage(c: Context, saved: boolean) {
 const s = await settings(c), taskSettings=await taskPolicy(c), callPolicy=manager(c.actor)?await callRankPolicy(c):null, boss = manager(c.actor), names=JSON.parse(s.name_defaults)
 const preference=await one(c,'SELECT email_enabled FROM cf_task_reminder_preferences WHERE operator_id=?',c.actor.id)
 const reminderSettings=box('Your task reminders',form('task.reminders',select('Email my daily reminders','enabled',[['0','Off'],['1','On']],preference?.email_enabled?'1':'0','aria-label="Email my daily reminders"'),'Update my reminders').replace('<form ', '<form data-task-setting '),'task-reminders')
 const loggingAddress = personalEmailAddress(c.env)
 const emailLogging = loggingAddress ? box('Log personal emails', `<p>Send from your Coffer sign-in address. Put one donor in To, leave Cc empty and put <code>${e(loggingAddress)}</code> in Bcc. Coffer saves the subject and a short plain-text excerpt on their timeline.</p>`, 'personal-email') : ''
 const help = `<p class="muted">Fields you can use: ${LETTER.map(name => '{{' + name + '}}').join(', ')}. The letter must include the donor’s name, amount, gift date, organization, EIN and goods-or-services statement. The wording below is a starting point, not tax advice: review it with your adviser.</p>`
 if (!boss) return reminderSettings+emailLogging+box('Letter settings', `<p>${e(s.organisation || 'Organization name not set')} · letters for gifts of ${money(s.threshold_cents)} or more within ${s.target_days} days.</p><p class="muted">An owner or admin edits these settings.</p>`)
 return `${reminderSettings}${emailLogging}${c.actor.role==='owner'?'<p><a href="/app/settings/quickbooks">QuickBooks accounting settings</a></p>':''}<p><a href="/app/settings/team-access">Team access</a> · <a href="/app/settings/giving-forms">Donation forms</a> · <a href="/app/settings/memberships">Membership levels</a> · <a href="/app/webhooks">Webhooks</a> · <a href="/app/api-keys">Public API keys</a></p>${saved ? '<p class="notice" role="status">Settings saved.</p>' : ''}${s.reviewed_at ? '' : '<p class="notice">Coffer will not prepare letters until a person has reviewed and saved this page.</p>'}
 ${box('Your organization and letters', form('settings.update', `<div class="fields">${field('Organization name', 'organisation', 'text', s.organisation, 'required maxlength="200"')}${field('EIN', 'ein', 'text', s.ein, 'required placeholder="12-3456789"')}${field('Time zone', 'timezone', 'text', s.timezone, 'required')}${field('Fiscal year start (MM-DD)', 'fiscalYearStart', 'text', s.fiscal_year_start, 'required pattern="[0-9]{2}-[0-9]{2}" placeholder="07-01"')}${field('Acknowledge gifts of at least (USD)', 'threshold', 'text', (s.threshold_cents / 100).toFixed(2), 'required inputmode="decimal"')}${field('Send within (days)', 'targetDays', 'number', s.target_days, 'required min="1" max="3650"')}</div>${select('Thank soft-credited constituents','thankSoftCredits',[['0','Off — hard-credit gifts only'],['1','On — separate thank-you queue, not tax receipts']],String(s.thank_soft_credits),'aria-label="Thank soft-credited constituents"')}${select('Online gift receipts', 'onlineReceipts', [['automatic', 'Email each online gift’s receipt as soon as it is paid'], ['review', 'Hold online receipts for me to approve in Letters']], s.online_receipts)}<p class="muted">Automatic receipts use the letter wording below and go to the donor’s primary email, whatever the amount. A new donor’s primary email is the address typed at checkout. Gifts entered by hand follow the threshold above and wait in Letters for approval.</p>
  ${field('Default greeting','greeting','text',s.greeting,'required maxlength="100"')}${field('Letter subject', 'letterSubject', 'text', s.letter_subject, 'required')}${area('Letter', 'letterTemplate', s.letter_template, 'required rows="14"')}${area('When no goods or services were provided', 'noneStatement', s.none_statement, 'required rows="2"')}${area('When goods or services were provided', 'goodsStatement', s.goods_statement, 'required rows="4"')}${receiptRuleFields(s)}${help}`, 'Save settings', { version: s.version }))}
 ${s.reviewed_at ? `<p class="muted">Last reviewed by ${e(s.reviewed_by)} on ${e(when(s.reviewed_at, s.timezone))}.</p>` : ''}
 ${box('Task escalation',form('task.policy',field('Business days before escalation','escalationDays','number',taskSettings.escalation_days,'required min="1" max="30"'),'Set escalation delay',{version:taskSettings.version}).replace('<form ', '<form data-task-setting '),'task-settings')}
 ${await taskTeamPanel(c)}
 ${box('Call outcome window',form('calls.policy',field('Days after a call to observe giving','windowDays','number',callPolicy!.windowDays,'required min="1" max="3650"'),'Set outcome window',{version:callPolicy!.version}).replace('<form ', '<form data-task-setting '),'call-priorities')}
 ${box('Personal name defaults',form('person.defaultsPreview',select('Informal salutation','informal',[['nickname-first','Nickname, else first name'],['nickname-only','Nickname only, else formal salutation'],['first','First name'],['full','Full name']],names.informal??'nickname-first')+select('Formal salutation','formal',[['prefix-last','Prefix and last name, else first and last'],['first-last','First and last name'],['full','Full name']],names.formal??'prefix-last')+select('Envelope name','envelope',[['initial','Prefix, first, middle initial, last and suffix'],['full','Full name with full middle name'],['no-prefix','First, middle initial, last and suffix']],names.envelope??'initial')+'<p>Preview the number of changed people before saving. Overrides and prepared documents stay as typed.</p>','Preview name changes'))}
 ${letterTemplatesBox(await letterTemplates(c), await all(c, 'SELECT id,name FROM cf_campaigns ORDER BY name'),await customFieldNames(c))}${await customDefinitionsPanel(c)}${await pledgeTemplatePanel(c)}`
}

export function dataPage(actor: Actor, keys: Row[], people: Row[], view: { local: boolean; invited: string | null; now: number; timeZone: string }) {
 const owner = actor.role === 'owner'
 const restore = ['rer dev --stop', 'mkdir -p exports', 'mv ~/Downloads/coffer.rer exports/coffer.rer', 'chmod 600 exports/coffer.rer', 'rer import --input exports/coffer.rer --yes', 'rer dev'].join('\n')
 const invitedNotice = view.invited ? `<p class="notice" role="status">${view.local ? `Invitation created for ${e(view.invited)}. No email is sent on this computer: use <strong>Sign in as</strong> next to their name to try Coffer as them in this browser (it signs you out as the owner; open your <code>RER_OPEN</code> link to come back).` : `Invitation sent to ${e(view.invited)}. They open the link in that email to sign in with their role; afterwards they sign in with that address from the sign-in page.`}</p>` : ''
 const list = `<ul class="list">${people.map(p => `<li><strong>${e(p.display_name)}</strong> · ${e(p.email)} ${chip(p.role)} ${p.status === 'invited' ? chip('Invited', 'warn') : chip('Active', 'ok')}${p.signInUrl && p.status === 'invited' ? `<br><a href="${e(p.signInUrl)}">Sign in as ${e(p.display_name)}</a>` : ''}</li>`).join('')}</ul>`
 return `<div class="grid"><div>
 ${box('Back up and restore', `<p>A backup holds donors, gifts, consent history, letters, appeals, approvals and the retained Stripe originals. Keep it private. Sign-in accounts, sessions, agent keys and mail settings are left out.</p>${owner ? '<form method="post" action="/app/backup"><button>Download backup</button></form>' : '<p class="muted">The owner downloads backups.</p>'}<p>To restore on a new computer: clone the repository and run <code>rer dev</code> once to set up a fresh owner. Then, in a terminal in that Coffer folder, move the downloaded file in, make it private and import it:</p><pre>${restore}</pre><p class="muted">Browsers save downloads readable by other accounts on the computer; <code>chmod 600</code> makes the file yours alone, which <code>rer import</code> requires. Change <code>~/Downloads</code> if your browser saves elsewhere. Restore only goes into an empty installation. After erasing a donor, keep a fresh backup and pass it as <code>--journal</code> when restoring an older one.</p><p><a href="${guide('backup')}">Backup, restore and erasure guide</a></p>`)}
 ${box('People and roles', `${invitedNotice}<p><strong>Owner</strong> and <strong>admin</strong> approve and send letters and appeals, reverse gifts, move records in and change settings. <strong>Members</strong> add donors, record gifts, pledges and consent. Only the owner backs up, restores and erases.</p><form method="post" action="/app/people/invite"><div class="fields">${field('Email address', 'email', 'email', '', 'required maxlength="254" autocomplete="off"')}${field('Name (optional)', 'displayName', 'text', '', 'maxlength="100"')}</div>${select('Role', 'role', [['member', 'Member: donors, gifts, pledges and consent'], ['admin', 'Admin: also approves, sends, exports and settings']], 'member')}<p class="muted">${view.local ? 'On this computer no email is sent. After you invite someone, a Sign in as link appears next to their name.' : 'Coffer emails them a one-use sign-in link. The link admits them with this role.'}</p><button>Send invitation</button></form>${list}<p><a href="${guide('people')}">People and roles guide</a></p>`, 'people')}
 </div><div>
 ${box('Agent keys', `<p>Keys expire after 30 days and are shown once. Preparation keys read and prepare. A named grant can also send standard receipts under an explicit standing approval of the current template version and daily limit. Agents never export, record gifts or consent, move in, restore or erase.</p>${form('agent.create', field('What the agent is for', 'label', 'text', '', 'required maxlength="100" placeholder="Weekly letters assistant"'), 'Create key')}<ul class="list">${keys.map(k => { const ends = e(when(new Date(k.expires_at).toISOString(), view.timeZone)); return `<li>${e(k.label)} · ${k.revoked_at ? `${chip('Revoked')}` : k.expires_at <= view.now ? `expired ${ends} ${chip('Expired', 'warn')}` : `expires ${ends}${form('agent.revoke', '', 'Revoke', { id: k.id }, 'secondary inline')}`}</li>` }).join('')}</ul>`)}
 ${box('Erasing a donor', '<p>Open the donor and use <strong>Erase this donor</strong> (owner only). Their personal details, consent evidence, letter text and the Stripe originals that mention them are removed; gift amounts and dates stay as anonymous ledger lines.</p>')}
 </div></div>`
}
