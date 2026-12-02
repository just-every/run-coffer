import { operatorAuth, type Bindings } from '../../auth.server'
import { admitted, baseOwnerClaim } from '../../base/setup-state'
import branding from '../../branding.json'
import { all, today, type Context } from '../db'
import { settings } from '../settings'
import { area, box, e, field, form, page } from '../ui/common'
import { givingWebsiteMaxLength, readGivingProfile } from './profile'

export async function givingHomeResponse(request: Request, env: Bindings) {
 const { pathname } = new URL(request.url)
 if (env.RER_DEMO === '1' || !env.AUTH_ORIGIN || !admitted(request, env.AUTH_ORIGIN)) return null
 if (request.method !== 'GET' && request.method !== 'HEAD') return null
 const c = { db: env.DB }, s = await settings(c), profile = readGivingProfile(s.giving_profile)
 if (!profile?.visible || !await baseOwnerClaim(env.DB)) return null
 if (pathname === '/' && request.headers.has('cookie') && await operatorAuth(env).getSession(request))
  return new Response(null, { status: 303, headers: { location: '/app', 'cache-control': 'no-store' } })
 const name = s.organisation || branding.name
 const campaigns = await all<{ slug: string; name: string }>(c, `SELECT slug,name FROM cf_campaigns WHERE active=1
  AND (closes_on IS NULL OR closes_on>=?) ORDER BY created_at DESC,slug`, today(s.timezone))
 const dial = profile.phone?.replace(/[().\s-]/g, '') ?? ''
 const contacts = [
  profile.email && `<a href="mailto:${e(encodeURIComponent(profile.email).replace('%40','@'))}">Email ${e(profile.email)}</a>`,
  profile.phone && (/^\+?\d+$/.test(dial) ? `<a href="tel:${e(dial)}">Call ${e(profile.phone)}</a>` : `Phone ${e(profile.phone)}`),
  profile.website && `<a href="${e(profile.website)}">Visit our website</a>`,
  profile.address && `Organization address ${e(profile.address)}`,
 ].filter(Boolean)
 const body = (profile.about ? `<p>${e(profile.about)}</p>` : '')
  + box('Ways to give', campaigns.length
   ? `<ul class="list">${campaigns.map(campaign => `<li><a href="/give/${encodeURIComponent(campaign.slug)}">${e(campaign.name)}</a></li>`).join('')}</ul>`
   : `<p>${profile.email || profile.phone || profile.website ? 'Contact us to ask about ways to give.' : 'Online giving is not available here yet.'}</p>`)
  + (contacts.length ? box('Contact', `<ul class="list">${contacts.map(contact => `<li>${contact}</li>`).join('')}</ul>`) : '')
  + '<p><a href="/app">Staff sign in</a></p>'
 const response = await page(`Support ${name}`, body)
 return request.method === 'HEAD' ? new Response(null, { headers: response.headers }) : response
}

export async function givingProfilePanel(c: Context, canEdit: boolean, saved: boolean) {
 const s = await settings(c), profile = readGivingProfile(s.giving_profile)
 const publicLink = profile?.visible ? '<p><a href="/give">Open public giving page</a></p>' : ''
 if (!canEdit) return publicLink
 const fields = `<label><input type="checkbox" name="visible" value="yes"${profile?.visible ? ' checked' : ''}> Show this page to donors</label>`
  + area('Public mission', 'about', profile?.about, 'maxlength="500"')
  + field('Public giving email', 'email', 'email', profile?.email, 'maxlength="254"')
  + field('Public giving phone', 'phone', 'tel', profile?.phone, 'maxlength="40"')
  + field('Public website', 'website', 'url', profile?.website, `maxlength="${givingWebsiteMaxLength}"`)
  + area('Public organization address', 'address', profile?.address, 'maxlength="300"')
 return box('Public giving page', publicLink + (saved ? '<p role="status">Giving page settings saved.</p>' : '')
  + `<details><summary>Edit giving page</summary>${form('settings.givingProfile', fields, 'Save giving page', { version: s.version })}</details>`, 'giving-profile')
}
