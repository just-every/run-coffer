import { rejectedResponse } from './base/rejected-response'
import { createDependencies } from './modules/dependencies/index.mjs'
import { createIdpOwnerClaimHandler, createOwnerClaimHandler } from './modules/owner-claim/index.mjs'
import { firstRunResponse, needsFirstRun } from './base/setup'
import { fontDocumentResponse } from './base/font-response'
import { createOperatorAuth, createAuthHandler, createSignInHandler, type AuthConfig } from './modules/operator-auth/index.mjs'
import { createOwnerMailProofHandler } from '@runeditrun/rer/modules/operator-auth'
import { operatorMail } from './mail.server.mjs'
import branding from './branding.json'
import { event } from './coffer/db'
import { businessSettings } from './coffer/business-settings'
import { companyContent, completeCompanySetup } from './coffer/first-run'

// The edition's declared theme (public/rer-theme.css), as Base frames link it.
const theme = { href: '/rer-theme.css', productName: branding.name, accentColor: branding.primaryColor }

export interface Bindings {
 LOB_ENABLED?: string
 LOB_API_KEY?: string
 LOB_WEBHOOK_SECRET?: string
 LOB_FROM_ADDRESS_ID?: string
 SMARTY_AUTH_ID?: string
 SMARTY_AUTH_TOKEN?: string
 MELISSA_SMARTMOVER_KEY?: string
 TWILIO_ACCOUNT_SID?: string
 TWILIO_AUTH_TOKEN?: string
 TWILIO_FROM?: string
 COFFER_REPLY_ADDRESS?: string
 COFFER_REPLY_DOMAIN?: string
 STRIPE_SECRET_KEY?: string
 STRIPE_WEBHOOK_SECRET?: string
 PANTRY_ORIGIN?: string
 PANTRY_AGENT_TOKEN?: string
 PANTRY_DEPOSIT_ACCOUNT?: string
 PANTRY_FEE_ACCOUNT?: string
 PANTRY_FUND_ACCOUNTS?: string
 QBO_ACCOUNT_NAMES?: string
 DB: D1Database
 FILES: R2Bucket
 /** Built browser files; hosted deploys run the Worker first (staticAssetResponse). */
 ASSETS?: Fetcher
 RER_DEPLOY_SOURCE?: string
 RER_DEPLOY_FINGERPRINT?: string
 RER_DEPLOY_VERSION?: string
 RER_VERSION?: { id: string }
 IDENTITY_PROVIDER?: string
 AUTH_ORIGIN: string
 AUTH_LOCAL?: string
 RER_DEV_ORIGIN?: string
 /** Local runtimes only: the checkout's key gate and dev identity switch. Deploy refuses both. */
 RER_MODELS_SERVICE?: string
 RER_MODELS_KEY?: string
 RER_DEMO?: string
 RER_DEV_KEY?: string
 RER_DEV_IDENTITY?: string
 RER_INSTALLATION_ID?: string
 RER_MANAGEMENT_ORIGIN?: string
 OWNER_EMAIL: string
 SESSION_SECRET: string
 SETUP_TOKEN?: string
 MAIL_PROVIDER?: 'development' | 'none' | 'resend' | 'sendgrid' | 'cloudflare' | 'rer'
 MAIL_RELAY_URL?: string
 MAIL_FROM?: string
 MAIL_API_KEY?: string
 MAIL_ACCOUNT_ID?: string
 MAIL_EVENT_PUBLIC_KEY?: string
 /** A signed owner claim (the hosted demo's front, RER Managed); set together or not at all. */
 RER_BUSINESS_TRUST?: string
 RER_OWNER_CLAIM_APP_ORIGIN?: string
 RER_OWNER_CLAIM_PUBLIC_KEYS?: string
 RER_OWNER_CLAIM_ISSUER?: string
 RER_OWNER_CLAIM_INSTALLATION_ID?: string
}

export const runtimeBindings = (env: Bindings): Bindings => env.RER_DEV_ORIGIN && env.AUTH_LOCAL === 'true' ? { ...env, AUTH_ORIGIN: env.RER_DEV_ORIGIN } : env
export const authConfig = (env: Bindings): AuthConfig => ({ dependencies: true, origin: env.AUTH_ORIGIN, local: env.AUTH_LOCAL === 'true', OWNER_EMAIL: env.OWNER_EMAIL, SESSION_SECRET: env.SESSION_SECRET, SETUP_TOKEN: env.SETUP_TOKEN, MAIL_FROM: env.MAIL_FROM, branding: { productName: branding.name, accentColor: branding.primaryColor, signInPath: '/signin', theme: theme.href } })
const ownerMailProof = createOwnerMailProofHandler((env: Bindings) => ({
 db: env.DB, config: authConfig(env), mailSender: operatorMail(env), mailProofDeployment: env,
}))

export function operatorAuth(env: Bindings) {
 return createOperatorAuth({ db: env.DB, config: authConfig(env), mailSender: operatorMail(env), businessSettings: env.RER_BUSINESS_TRUST ? businessSettings(env) : undefined, clientIp: request => request.headers.get('CF-Connecting-IP') ?? '' })
}

async function handleAuthResponse(request: Request, original: Bindings): Promise<Response | null> {
 const env = runtimeBindings(original), url = new URL(request.url)
 // A signed owner claim when its keys are configured; a missing part fails closed.
 if (url.pathname === '/auth/owner-claim' && env.RER_OWNER_CLAIM_PUBLIC_KEYS) {
  const signed = await createOwnerClaimHandler({ db: env.DB, authConfig: authConfig(env), clientIp: req => req.headers.get('CF-Connecting-IP') ?? '', issuer: env.RER_OWNER_CLAIM_ISSUER ?? '', installationId: env.RER_OWNER_CLAIM_INSTALLATION_ID ?? '', appOrigin: env.AUTH_ORIGIN, expectedEmail: env.OWNER_EMAIL, publicKeys: JSON.parse(env.RER_OWNER_CLAIM_PUBLIC_KEYS) })(request)
  if (signed) return signed
 }
 if (url.pathname.startsWith('/.well-known/rer-') || url.pathname.startsWith('/auth/dependencies/')) {
  const linked = await createDependencies({ db: env.DB, origin: env.AUTH_ORIGIN, name: branding.name, provider: env.IDENTITY_PROVIDER, local: env.AUTH_LOCAL === 'true', auth: operatorAuth(env), claimOwner: token => createIdpOwnerClaimHandler({db:env.DB,authConfig:authConfig(env),clientIp:()=>request.headers.get('CF-Connecting-IP')??''})(new Request(env.AUTH_ORIGIN+'/auth/owner-claim',{method:'POST',headers:{Host:new URL(env.AUTH_ORIGIN).host,Origin:env.AUTH_ORIGIN,'Content-Type':'application/json'},body:JSON.stringify({token})})) }).handle(request)
  if (linked) return linked
 }
 if (url.pathname === '/auth/owner-claim') return createIdpOwnerClaimHandler({db:env.DB,authConfig:authConfig(env),clientIp:req=>req.headers.get('CF-Connecting-IP')??''})(request)
 // The shared server-rendered sign-in page: plain forms that work before any script.
 if (url.pathname === '/signin') {
  const page = await createSignInHandler(operatorAuth(env), {
   defaultReturnTo: '/setup',
  })(request)
  if (page) return fontDocumentResponse(page)
 }
 if (url.pathname.startsWith('/auth/')) return fontDocumentResponse(await createAuthHandler(operatorAuth(env))(request))
 if (url.pathname === '/setup' || url.pathname === '/app' || url.pathname.startsWith('/app/')) {
  const auth = operatorAuth(env)
  const companyPage = companyContent && env.RER_DEMO !== '1' && ['GET', 'HEAD'].includes(request.method)
  const setup = await firstRunResponse(request, env, companyPage ? {
   ...auth,
   async getSession(req) {
    const session = await auth.getSession(req)
    if (session && await needsFirstRun(env, session)) await completeCompanySetup(env.DB, session.operator)
    return session
   },
  } : auth, { theme })
  if (setup) return setup
 }
 return null
}

export async function authResponse(request: Request, original: Bindings): Promise<Response | null> {
 const env = runtimeBindings(original)
 const proof = await ownerMailProof(request, env)
 if (proof) return proof
 const before = request.method === 'POST' && new URL(request.url).pathname.startsWith('/auth/') ? await operatorAuth(env).getSession(request) : null
 const response = await handleAuthResponse(request, original)
 if (before && response && response.status < 400) {
  const o = before.operator
  const row = event({actor:{id:o.id,name:o.displayName,role:o.role},now:new Date().toISOString()},
   'auth.'+new URL(request.url).pathname.slice(6).replaceAll('/','.'),'operator',o.id,null,{},'cf_access_events')
  await env.DB.prepare(row.sql).bind(...row.params).run()
 }
 return response ? rejectedResponse(request, response) : null
}
