import { givingFormResponsesPanel } from './form-responses'
import { requireRole } from '../auth'
import { all, fail, one, type Context, type Row } from '../db'
import { area, box, e, field, hidden, select } from '../ui/common'
import { feeCoverFields } from './fee-cover'
import { getGivingForm, givingFormFields, givingFormPath, type GivingForm } from './form-configuration'

const settingsPath = '/app/settings/giving-forms'
export const standaloneSettingsPath = settingsPath + '/standalone/'

export async function givingFormsSettings(c: Context) {
 requireRole(c.actor, ['owner', 'admin'], 'configure giving forms')
 const [standalone, campaigns] = await Promise.all([
  all(c, 'SELECT id,name,active FROM cf_standalone_forms ORDER BY name'),
  all(c, 'SELECT id,name,active FROM cf_campaigns ORDER BY name'),
 ])
 const list = (rows: Row[], base: string) => '<ul class="list">' + rows.map(row => `<li><a href="${base}${encodeURIComponent(row.id)}">${e(row.name)}</a>${row.active ? '' : ' · Draft'}</li>`).join('') + '</ul>'
 return box('Donation forms', `<p><a href="${standaloneSettingsPath}new">Create standalone form</a></p><h3>Standalone forms</h3>${standalone.length ? list(standalone,standaloneSettingsPath) : '<p>No standalone forms yet.</p>'}<h3>Campaign forms</h3>${campaigns.length ? list(campaigns,settingsPath + '/') : '<p>No campaign forms yet.</p>'}`)
}

function configurationFields(config: GivingForm, fields: Row[], logo: string, copyRequired = '') {
 const question = (f: Row) => {
  const q = config.questions.find(value => value.key === f.key)
  return `<fieldset><legend>${e(f.label)} · ${e(f.kind)}</legend><label><input type="checkbox" name="question.${e(f.key)}" value="yes"${q ? ' checked' : ''}> Publish this question on the giving form</label>${field('Question for ' + f.label, 'label.' + f.key, 'text', q?.label ?? f.label, 'maxlength="100"')}<label><input type="checkbox" name="required.${e(f.key)}" value="yes"${q?.required ? ' checked' : ''}> Require an answer</label></fieldset>`
 }
 return `${hidden('version', config.version)}
 ${field('Form heading', 'headline', 'text', config.headline, 'required maxlength="160"')}
 ${area('Form copy', 'body', config.body, copyRequired + ' maxlength="2000" aria-label="Form copy"')}
 ${logo}
 <div class="fields">${field('Button color', 'primaryColor', 'text', config.primaryColor)}${field('Page background', 'backgroundColor', 'text', config.backgroundColor)}${field('Page text', 'textColor', 'text', config.textColor)}</div>
 ${field('Suggested amounts (USD, comma separated)', 'suggestedAmounts', 'text', config.suggestedAmountsCents.map(n => (n / 100).toFixed(2)).join(', '), 'required')}
 ${area('Designations (one fund per line)', 'designations', config.designations.join('\n'), 'required rows="3" aria-label="Designations (one fund per line)"')}
 <label><input type="checkbox" name="employerEnabled" value="yes"${config.employerEnabled ? ' checked' : ''}> Ask for an employer</label>
 <label><input type="checkbox" name="commentEnabled" value="yes"${config.commentEnabled ? ' checked' : ''}> Allow a comment</label>
 <details><summary>Custom questions</summary><p>Only selected question labels and choices become public. Answers stay private in Coffer. Existing constituent values are preserved; each submitted answer remains with its gift.</p>${fields.map(question).join('') || '<p>Define constituent or gift fields in Settings first.</p>'}</details>`
}

function embedBox(c: Context, path: string) {
 const embed = `<script src="${c.env!.AUTH_ORIGIN}${path}/embed.js" async></script>`
 return box('Embed on your website', `<p>Add this script in an HTML block on Pane, WordPress, Squarespace or another website.</p><label>Embed script<textarea aria-label="Embed script" readonly rows="3">${e(embed)}</textarea></label>`)
}

export async function givingFormSettings(c: Context, id: string, saved = false) {
 requireRole(c.actor, ['owner', 'admin'], 'configure giving forms')
 const campaign = await one(c, 'SELECT * FROM cf_campaigns WHERE id=?', id)
 if (!campaign) fail('NOT_FOUND', 'Choose a campaign.', 404)
 const [config, fields, image] = await Promise.all([
  getGivingForm(c,campaign), givingFormFields(c), one(c,"SELECT description FROM cf_campaign_media WHERE campaign_id=? AND kind='image'",id),
 ])
 const path = givingFormPath(campaign)
 const logo = select('Form logo', 'logoUrl', [['', 'No logo'], ...(image ? [[path + '/media/image', 'Use the campaign image as the logo'] as [string, string]] : [])], config.logoUrl ?? '', 'aria-label="Form logo"')
  + (image ? '' : '<p>Add a public campaign image when publishing the campaign to use it as the form logo.</p>')
 return `<p><a href="${settingsPath}">Donation forms</a> · <a href="${e(path)}">Open hosted form</a></p>
 ${box(campaign.name + ' donation form', `<form method="post" action="${settingsPath}/${encodeURIComponent(id)}" data-giving-form-settings><p role="status" aria-live="polite" data-form-status>${saved ? 'Saved' : ''}</p>${configurationFields(config,fields,logo,'required')}<noscript><button>Save donation form</button></noscript></form>`)}
 ${embedBox(c,path)}${await givingFormResponsesPanel(c,id)}<script src="/giving/form-settings.js" defer></script>`
}

export async function newStandaloneFormSettings(c: Context) {
 const funds = await all(c,'SELECT name FROM cf_funds ORDER BY name')
 return `<p><a href="${settingsPath}">Donation forms</a></p>${box('New standalone donation form', funds.length ? `<form method="post" action="${standaloneSettingsPath}new">
 ${field('Form name','name','text','','required maxlength="120"')}
 ${field('Public slug','slug','text','','required maxlength="80" pattern="[a-z0-9]+(-[a-z0-9]+)*" aria-describedby="slug-help"')}
 <p id="slug-help">Use lowercase letters, digits and hyphens. This becomes part of the public link.</p>
 ${select('Default fund','fund',funds.map(f=>f.name))}<button>Create draft</button></form>` : '<p><a href="/app/funds/restrictions">Define a fund</a> before creating a donation form.</p>')}`
}

export async function standaloneFormSettings(c: Context, source: Row, saved: boolean) {
 const [config, fields, image] = await Promise.all([
  getGivingForm(c,source), givingFormFields(c), one(c,'SELECT description FROM cf_standalone_form_images WHERE form_id=?',source.id),
 ])
 const path = givingFormPath(source), action = standaloneSettingsPath + encodeURIComponent(source.id)
 const logo = `${image ? `<p>Current logo: ${e(image.description)}</p><label><input type="checkbox" name="removeLogo" value="yes"> Remove the current logo</label>` : ''}
 <label>Upload logo (PNG, JPEG or WebP) <input type="file" name="image" accept="image/png,image/jpeg,image/webp"></label>
 ${field('Logo description','imageDescription','text','','maxlength="300"')}
 <label><input type="checkbox" name="publicMedia" value="yes"> Publish the uploaded logo to everyone</label>`
 return `<p><a href="${settingsPath}">Donation forms</a>${source.active ? ` · <a href="${e(path)}">Open hosted form</a>` : ''}</p>
 ${box(source.name + ' donation form', `<p>${source.active ? 'Published' : 'Draft'} · One-time gifts · Default fund ${e(source.fund)}</p>${saved ? '<p role="status">Saved</p>' : ''}<form method="post" action="${action}" enctype="multipart/form-data">${configurationFields(config,fields,logo)}${feeCoverFields(source)}<button>Save donation form</button></form>`)}
 ${source.active ? embedBox(c,path) + await givingFormResponsesPanel(c,source.id) : box('Publish donation form', config.version ? `<form method="post" action="${action}">${hidden('version',config.version)}${hidden('publish','yes')}<button>Publish donation form</button></form>` : '<p>Save the form to enable publication.</p>')}`
}

export function givingFormSettingsInput(values: URLSearchParams | FormData): Row {
 const data: Row = Object.fromEntries(values)
 return {...data, employerEnabled: data.employerEnabled === 'yes', commentEnabled: data.commentEnabled === 'yes',
  suggestedAmounts: String(data.suggestedAmounts ?? '').split(',').map(v => v.trim()).filter(Boolean),
  designations: String(data.designations ?? '').split(/\r?\n/).map(v => v.trim()).filter(Boolean),
  questions: [...values.keys()].filter(k => k.startsWith('question.')).map(k => ({key: k.slice(9), label: data['label.' + k.slice(9)], required: data['required.' + k.slice(9)] === 'yes'}))}
}
