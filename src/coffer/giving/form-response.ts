import { givingFormResponses } from './form-responses'
import { requireRole } from '../auth'
import { fail, one, type Context } from '../db'
import { page } from '../ui/common'
import { givingBody, givingRedirect } from './http'
import { createStandaloneForm, getGivingForm, saveGivingForm, saveStandaloneForm } from './form-configuration'
import { givingFormSettings, givingFormsSettings, givingFormSettingsInput, newStandaloneFormSettings, standaloneFormSettings, standaloneSettingsPath } from './form-manage-ui'
import { campaignInput, campaignMedia } from './media'

export async function givingFormResponse(request: Request, c: Context): Promise<Response | null> {
 const url = new URL(request.url), api = url.pathname.startsWith('/api/')
 const standalone = url.pathname.match(/^\/app\/settings\/giving-forms\/standalone\/([^/]+)$/)
 if (standalone) {
  requireRole(c.actor,['owner','admin'],'configure standalone donation forms')
  const id = decodeURIComponent(standalone[1]), creating = id === 'new'
  const source = creating ? null : await one(c,'SELECT *,1 AS standalone FROM cf_standalone_forms WHERE id=?',id)
  if (!creating && !source) fail('NOT_FOUND','Choose a standalone donation form.',404)
  if (request.method === 'GET') {
   const content = source ? await standaloneFormSettings(c,source,url.searchParams.has('saved')) : await newStandaloneFormSettings(c)
   return page('Donation form settings',content,c.actor,200,'/app/settings')
  }
  if (request.method !== 'POST') fail('method_not_allowed','Use the form settings.',405)
  const values = await campaignInput(request,false) as FormData
  const input = givingFormSettingsInput(values)
  if (!source) return givingRedirect(standaloneSettingsPath + await createStandaloneForm(c,input))
  const [image] = input.publish === 'yes' ? [] : await campaignMedia(values)
  await saveStandaloneForm(c,source,input,image)
  return givingRedirect(standaloneSettingsPath + encodeURIComponent(id) + '?saved=1')
 }
 const responses = url.pathname.match(/^\/api\/coffer\/giving\/campaigns\/([^/]+)\/responses$/)
 if(responses){if(request.method!=='GET')fail('method_not_allowed','Use GET.',405);return Response.json({responses:await givingFormResponses(c,decodeURIComponent(responses[1]))})}
 const match = url.pathname.match(/^\/api\/coffer\/giving\/campaigns\/([^/]+)\/form$/) ?? url.pathname.match(/^\/app\/settings\/giving-forms(?:\/([^/]+))?$/)
 if (!match) return null
 requireRole(c.actor, ['owner', 'admin'], 'configure giving forms')
 const id = match[1] ? decodeURIComponent(match[1]) : null
 if (request.method === 'GET') {
  if (api) {
   const campaign = await one(c, 'SELECT * FROM cf_campaigns WHERE id=?', id)
   if (!campaign) fail('NOT_FOUND', 'Choose a campaign.', 404)
   return Response.json(await getGivingForm(c, campaign))
  }
  const nonce = crypto.randomUUID().replaceAll('-', '')
  const content = id ? await givingFormSettings(c, id, url.searchParams.has('saved')) : await givingFormsSettings(c)
  const response = await page('Donation form settings', content.replace('<script src=', `<script nonce="${nonce}" src=`), c.actor, 200, '/app/settings')
  response.headers.set('content-security-policy', response.headers.get('content-security-policy') + `; script-src 'nonce-${nonce}'; connect-src 'self'`)
  return response
 }
 if (request.method !== 'POST' || !id) fail('method_not_allowed', 'Use the form settings.', 405)
 const raw = await givingBody(request)
 let input
 if (api) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) fail('INPUT', 'Send JSON.', 415)
  try { input = JSON.parse(raw) } catch { fail('INPUT', 'Send a JSON object.', 400) }
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('INPUT', 'Send a JSON object.', 400)
 } else input = givingFormSettingsInput(new URLSearchParams(raw))
 const result = await saveGivingForm(c, id, input)
 return api || request.headers.get('accept') === 'application/json' ? Response.json(result) : givingRedirect('/app/settings/giving-forms/' + encodeURIComponent(id) + '?saved=1')
}
