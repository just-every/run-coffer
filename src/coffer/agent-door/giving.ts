import surface from '../../../agent-surface.json'
import type { Bindings } from '../../auth.server'
import branding from '../../branding.json'
import { defineTool, type ClassId } from '../../modules/agent-door/index.ts'
import { publicGivingProfile } from '../giving/profile'

export const givingProfileTool = surface.tools[0]!

export function givingTools(env: Bindings) {
 return [defineTool({
  ...givingProfileTool,
  classes: givingProfileTool.classes as ClassId[],
  inputSchema: { type: 'object', additionalProperties: false },
  outputSchema: {
   type: 'object',
   properties: {
    published: { type: 'boolean' },
    name: { type: ['string', 'null'] },
    about: { type: ['string', 'null'] },
    path: { enum: ['/give', null] },
   },
   required: ['published', 'name', 'about', 'path'],
   additionalProperties: false,
  },
  classify: () => [{ class: 'standard', facts: { measure: 1 } }],
  untrusted: true,
  async run() {
   const giving = await publicGivingProfile(env)
   if (!giving) return { result: { published: false, name: null, about: null, path: null } }
   return { result: { published: true, name: giving.organisation || branding.name, about: giving.profile.about, path: '/give' } }
  },
 })]
}
