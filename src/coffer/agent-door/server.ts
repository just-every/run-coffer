import { ACCESS_REVOCATION_PATH } from '../../modules/agent-access-revocation/index.ts'
import surface from '../../../agent-surface.json'
import { operatorAuth, runtimeBindings, type Bindings } from '../../auth.server'
import { admitted } from '../../base/setup-state'
import branding from '../../branding.json'
import { createAgentDoor, operatorAuthPeople, type AgentDoorOptions, type Capability, type Trust } from '../../modules/agent-door/index.ts'
import { identity } from '../auth'
import { one } from '../db'
import { givingProfileTool, givingTools } from './giving'

const routes = new Set([
 ACCESS_REVOCATION_PATH, '/mcp', '/agents', '/api/rer/agent-policy', '/api/rer/agent-decisions',
 '/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp',
])

function agentTrust(env: Bindings): Trust | null {
 if (!env.RER_BUSINESS_TRUST) return null
 const issuer = env.RER_OWNER_CLAIM_ISSUER
 const installationId = env.RER_OWNER_CLAIM_INSTALLATION_ID
 const appOrigin = env.RER_OWNER_CLAIM_APP_ORIGIN ?? env.AUTH_ORIGIN
 const publicKeys = env.RER_OWNER_CLAIM_PUBLIC_KEYS
 if (!issuer || !installationId || !publicKeys || appOrigin !== env.AUTH_ORIGIN) throw new Error('Invalid agent door trust configuration')
 return { issuer, installationId, appOrigin, publicKeys: JSON.parse(publicKeys) as Trust['publicKeys'] }
}

export async function agentDoorResponse(request: Request, original: Bindings) {
 const path = new URL(request.url).pathname
 if (!routes.has(path) && !path.startsWith('/agents/api/') && !/^\/agents\/approvals\/[^/]+$/.test(path)) return null
 const env = runtimeBindings(original)
 if (!env.AUTH_ORIGIN || !admitted(request, env.AUTH_ORIGIN)) return Response.json({ code: 'origin_refused' }, {
  status: 403, headers: { 'cache-control': 'no-store' },
 })
 const trust = agentTrust(env)
 return createAgentDoor({
  seed: surface.seed,
  name: branding.name,
  specialist: surface.specialist,
  capabilities: surface.capabilities as Capability[],
  tools: givingTools(env),
  notTools: surface.notTools as AgentDoorOptions['notTools'],
  db: env.DB,
  origin: env.AUTH_ORIGIN,
  trust,
  people: operatorAuthPeople({ db: env.DB, session: req => operatorAuth(env).getSession(req) }),
  async localCredentials(req) {
   if (!req.headers.has('authorization')) return null
   const { actor, authority } = await identity(req, env)
   const key = actor.nativeKey
   if (!key || !await one({ db: env.DB }, `SELECT 1 WHERE ${authority.sql}`, ...authority.params)) return null
   return { agent: { id: key.id, name: key.label }, sponsor: { id: key.creatorId }, scopes: [givingProfileTool.scope] }
  },
 }).handle(request)
}
