import type { Bindings } from '../auth.server'
import { createMailSender } from '../modules/mail/index.mjs'
import { sendSendGrid, SendGridSendError } from '../modules/mail/src/sendgrid-email/index.mjs'

export { SendGridSendError as DonorMailError }
type Message = Parameters<typeof sendSendGrid>[0]['message']

/** Validate the configured provider before claiming any donor submission. */
export function donorMailUnavailable(env?: Bindings): string | null {
 if (!env) return 'Configure a mail provider and sender address to send email.'
 if (env.MAIL_PROVIDER === 'none') return 'Outbound email is off for this installation (mail_off). Nothing is sent; print letters instead, or turn mail on with rer deploy.'
 if (env.AUTH_LOCAL === 'true' || env.RER_DEMO === '1' || env.MAIL_PROVIDER === 'development') return 'Email is suppressed in local and demo mode. No email is sent.'
 if (!['sendgrid', 'resend', 'cloudflare', 'rer'].includes(env.MAIL_PROVIDER ?? '') || !env.MAIL_FROM?.trim()) return 'Configure a mail provider and sender address to send email.'
 if (env.MAIL_PROVIDER === 'rer' && (env.COFFER_REPLY_ADDRESS?.trim() || env.COFFER_REPLY_DOMAIN?.trim())) return 'Managed mail cannot carry a custom reply address. Remove that setting before sending.'
 try { sender(env) } catch { return 'Complete this installation’s mail provider settings before sending email.' }
 return null
}

/** With mail off every send is refused at once, so each flow records why nothing was delivered. */
const mailOff = { send: async () => ({ status: 'rejected', provider: 'none', providerMessageId: null, code: 'mail_off' } as const) }

function sender(env: Bindings) {
 if (env.MAIL_PROVIDER === 'none') return mailOff
 if (!env.MAIL_PROVIDER) throw new Error('invalid_provider')
 return createMailSender({ provider: env.MAIL_PROVIDER, mode: 'production', apiKey: env.MAIL_API_KEY,
  ...(env.MAIL_PROVIDER === 'rer' ? { relayUrl: env.MAIL_RELAY_URL } : {}),
  ...(env.MAIL_PROVIDER === 'cloudflare' ? { accountId: env.MAIL_ACCOUNT_ID } : {}) })
}

/** One attempt, with the durable attempt ID also binding a Managed relay message. */
export async function sendDonorMail(env: Bindings, message: Message): Promise<{ providerMessageId: string | null }> {
 if (env.MAIL_PROVIDER === 'sendgrid') return sendSendGrid({ apiKey: env.MAIL_API_KEY!, message })
 const { customArgs: _customArgs, to, html, attachments, ...content } = message
 let result
 try {
  if (html === null) throw new Error('invalid_body')
  result = await sender(env).send({
   ...content, to: [...to], html,
   ...(attachments ? { attachments: attachments.map(attachment => {
    if (!attachment.type) throw new Error('invalid_attachment_content_type')
    return { filename: attachment.filename, contentType: attachment.type, content: Uint8Array.from(atob(attachment.content), c => c.charCodeAt(0)) }
   }) } : {}),
   ...(env.MAIL_PROVIDER === 'rer' ? { messageKey: message.deliveryId } : {}),
  })
 } catch {
  throw new SendGridSendError('ambiguous', 'Mail submission could not be confirmed. Check the provider before any retry.')
 }
 if (result.status === 'accepted') return { providerMessageId: result.providerMessageId }
 const outcome = result.status === 'rejected' || result.status === 'rate_limited' ? result.status : 'ambiguous'
 throw new SendGridSendError(outcome, 'Mail submission was not confirmed.')
}
