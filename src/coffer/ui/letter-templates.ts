import { CONTRIBUTION_TEMPLATE_FIELDS } from '../contribution-receipts'
import type { Row } from '../db'
import { IN_KIND_FIELDS, TEMPLATE_KINDS, TEMPLATE_LABELS, YEAR_END_FIELDS, type TemplateKind } from '../letter-templates'
import { LETTER } from '../settings'
import { area, box, e, field, form, money, select } from './common'

const fields = (list: string[]) => list.map(f => `{{${f}}}`).join(', ')

/** Which reviewed wording a letter used, as recorded when it was prepared. */
export const templateLabel = (l: Row) => l.template_kind ? `${TEMPLATE_LABELS[l.template_kind as TemplateKind | 'default'] ?? l.template_kind} template v${l.template_version}` : ''

export function templateForm(t: Row | null, campaigns: Row[], allowed: string[] = LETTER, forms: Row[] = []) {
 const target = t?.form_name ?? t?.campaign_name
 const kinds = TEMPLATE_KINDS.filter(k => k !== 'form' || forms.length || t?.kind === 'form')
 const kind = t && !t._draft ? `<p><strong>${e(TEMPLATE_LABELS[t.kind as TemplateKind])}</strong>${target ? ` · ${e(target)}` : ''}</p>`
  : `${select('Template kind', 'kind', kinds.map(k => [k, TEMPLATE_LABELS[k]] as [string, string]),t?.kind)}${campaigns.length ? select('Form or campaign (form or campaign templates only)', 'campaignId', [['', 'Choose a campaign'], ...campaigns.map(c => [c.id, c.name] as [string, string])], t?.campaign_id) : ''}${forms.length ? select('Standalone form (standalone donation form templates only)', 'formId', [['', 'Choose a standalone form'], ...forms.map(f => [f.id,f.name] as [string,string])], t?.form_id) : ''}`
 const min = !t || t.kind === 'major_gift' ? field('Major gift minimum (USD; major gift templates only)', 'minAmount', 'text', t?.min_cents ? (t.min_cents / 100).toFixed(2) : '', 'inputmode="decimal"') : ''
 return form('letterTemplate.save', `<div class="fields">${kind}${field('Template name', 'name', 'text', t?.name ?? '', 'required maxlength="100"')}${min}${field('Subject', 'subject', 'text', t?.subject ?? '', 'required maxlength="200"')}</div>${area('Letter', 'body', t?.body ?? '', 'required rows="10"')}${select('Merge field','fieldKey',allowed)}${select('Insert into','fieldTarget',[['body','Letter'],['subject','Subject']])}<button name="insertField" value="yes" formnovalidate>Insert merge field</button>`,
  t?.id ? 'Save template' : 'Add template', t?.id ? { templateId: t.id, version: t.version, kind:t.kind } : {})
}

export function letterTemplatesBox(templates: Row[], campaigns: Row[], custom: string[] = [], forms: Row[] = []) {
 const allowed = [...new Set([...LETTER,...IN_KIND_FIELDS,...YEAR_END_FIELDS,...custom])]
 const list = templates.map(t => `<li><details><summary><strong>${e(t.name)}</strong> · ${e(TEMPLATE_LABELS[t.kind as TemplateKind])}${t.form_name || t.campaign_name ? ` · ${e(t.form_name ?? t.campaign_name)}` : ''}${t.min_cents ? ` · ${money(t.min_cents)} or more` : ''} · version ${t.version}</summary>${templateForm(t,campaigns,allowed,forms)}${form('letterTemplate.retire', '', 'Retire template', { templateId: t.id, version: t.version })}</details></li>`).join('')
 return box('Thank-you templates', `<p class="muted">Stock, DAF sponsor grants and IRA distributions use their own reviewed template first, or built-in type wording when none is active. Other gift letters use the first template that applies: its form or campaign, a tribute gift, a major gift at or above the minimum, the donor’s first unreversed gift, then the first installment of a recurring plan. Otherwise it uses the letter above. Each letter records the template and version it used.</p>
 <p class="muted">Gift templates use ${fields(LETTER)} and must include the donor’s name, amount, gift date, goods-or-services statement, organization and EIN. In-kind templates use ${fields(IN_KIND_FIELDS)} and never a value. Year-end templates use ${fields(YEAR_END_FIELDS)} and must include the year, gift list, totals, donor’s name, goods-or-services statement, organization and EIN. Name parts and salutations are optional. Household fields use the reviewed household names on a household statement. On an individual piece they use the literal default, or appear in the empty-field review when no default is set.</p>
 <p class="muted">DAF sponsor templates use ${fields(CONTRIBUTION_TEMPLATE_FIELDS.daf[0])} and cannot contain deduction or deductibility language. IRA templates use ${fields(CONTRIBUTION_TEMPLATE_FIELDS.qcd[0])} and must include the custodian. Both state no goods or services and make no deduction claim. Stock templates use ${fields(CONTRIBUTION_TEMPLATE_FIELDS.stock[0])}; description, shares and symbol are required, and the gift’s dollar value is never merged. The goods statement may separately state the good-faith value of benefits provided.</p>
 <p class="muted">Email and postal address use the recipient’s primary or explicitly selected contact, including an active seasonal postal address, frozen when preparing the letter. For an optional field, write a literal default such as <code>{{email|No email recorded}}</code>; it is used only when the field is empty. Required receipt fields must still be included; a default never replaces a present value. <a href="/api/coffer/template-fields">Published field list</a></p>
 <p class="muted">Giving fields use this recipient’s monetary ledger: signed lifetime and fiscal-year totals, positive-balance gift count, first/largest/last remaining gifts, consecutive fiscal years, open pledges, separately labelled soft-credit total and active recurring plans. Dates use YYYY-MM-DD. Campaign and appeal use their saved names; tribute name is the gift’s honoree. Recognition uses the recorded recognition name or Anonymous when anonymity is selected, never a real-name fallback. These fields freeze with the prepared document. Property templates retain their no-value rules and cannot use currency custom fields.</p>
 ${list ? `<ul class="list">${list}</ul>` : '<p>No thank-you templates yet.</p>'}<details><summary>Add a template</summary>${templateForm(null,campaigns,allowed,forms)}</details>`, 'thank-you-templates')
}
