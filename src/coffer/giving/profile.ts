import { commit, email, event, fail, guard, integer, optional, sql, type Context, type Row } from '../db'

// RER accepts up to 300 characters before adding a scheme and encoding the URL.
export const givingWebsiteMaxLength = 3000

export function givingProfileInput(input: Record<string, unknown>, visible: boolean) {
 const website = optional(input.website, 'Website', givingWebsiteMaxLength)
 if (website) {
  let url: URL
  try { url = new URL(website) } catch { fail('INPUT', 'Enter a full website address beginning with https:// or http://.', 400) }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password)
   fail('INPUT', 'Use a public HTTP or HTTPS website address.', 400)
 }
 return {
  visible,
  about: optional(input.about, 'Mission', 500),
  email: email(input.email, 'Giving contact email'),
  phone: optional(input.phone, 'Giving contact phone', 40),
  address: optional(input.address, 'Organization address', 300),
  website,
 }
}

export type GivingProfile = ReturnType<typeof givingProfileInput>
export const readGivingProfile = (value: string | null): GivingProfile | null => value ? JSON.parse(value) : null

export async function saveGivingProfile(c: Context, p: Row) {
 const version = integer(p.version, 'Version', 1), profile = givingProfileInput(p, p.visible === 'yes' || p.visible === true)
 await commit(c, [
  guard('EXISTS(SELECT 1 FROM cf_settings WHERE id=1 AND version=?)', 'VERSION', 'Settings changed. Refresh before saving.', version),
  sql('UPDATE cf_settings SET giving_profile=?,version=version+1 WHERE id=1', JSON.stringify(profile)),
  event(c, 'settings.givingProfile', 'settings', '1', null, { visible: profile.visible }),
 ])
 return { version: version + 1 }
}
