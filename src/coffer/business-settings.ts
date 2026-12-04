import type { Bindings } from '../auth.server'
import { admitted } from '../base/setup-state'
import { createBusinessSettings, type BusinessManifest } from '../modules/business-settings/index.ts'
import setup from '../../rer-setup.json'

const manifest = setup.business as BusinessManifest
const businessPaths = new Set(['/api/rer/business-settings', '/rer-business-logo', '/rer-business.css'])

export function businessSettings(env: Bindings) {
 return createBusinessSettings({ db: env.DB, trust: env.RER_BUSINESS_TRUST, business: manifest })
}

export async function businessSettingsResponse(request: Request, env: Bindings) {
 if (!businessPaths.has(new URL(request.url).pathname)) return null
 if (!env.AUTH_ORIGIN || !admitted(request, env.AUTH_ORIGIN)) return new Response(null, { status: 403 })
 return businessSettings(env).handle(request)
}
