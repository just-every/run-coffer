import { withFirstRun } from '@runeditrun/rer/modules/first-run'
import { applyFirstRun, companyContent } from '../src/coffer/first-run'
import { lobbyResponse } from '../src/base/lobby'
import { identity } from '../src/identity'
import worker from './worker'

export default withFirstRun({
 ...worker,
 async fetch(request: Request, env: Parameters<typeof worker.fetch>[1]) {
  const response = await worker.fetch(request, env)
  if (response.status !== 404) return response
  return await lobbyResponse(request, env, identity) ?? response
 },
}, { content: companyContent, apply: applyFirstRun })
