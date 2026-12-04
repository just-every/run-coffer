import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PATHS, startLine, type RunData } from '../../../base/run-site'
import { runPricing } from '../../../base/run-pricing'
import type { DocsBody, DocsSection } from '../types.ts'
import { docsDirectory, manifestPath, readManifest } from './manifest.ts'
import { agentsDocumentation, documentationSources } from '../../../coffer/mcp/documentation'
import surface from '../../../../agent-surface.json'
import { coreAgentDocumentation } from '../../../coffer/agent-door/documentation'
import { renderMarkdown } from './render.ts'

// The whole docs site from the tree as it is: every page in docs/site.json rendered, every link to another docs page and
// every anchor checked, and nothing that names a build machine's paths. Any problem fails the build with the full list.

export type DocsSite = { sections: DocsSection[]; bodies: Record<string, DocsBody>; files: string[] }

/** An absolute path on the build machine must never reach a published page. */
const machinePath = /(?<![\w.@~-])\/(?:Users|home|private|tmp|var|Volumes|root)\/[^\s"'`<\\]*/g

export function buildDocs(root: string): DocsSite {
  const sections = readManifest(root)
  const pages = sections.flatMap(section => section.pages)
  const runFile = join(root, 'src/site/run.json')
  const run: RunData = { ...JSON.parse(readFileSync(runFile, 'utf8')), pricing: runPricing }
  const recipe: Record<string, string> = {
    startLine: startLine(run), clone: run.clone, requirements: PATHS.self.requirements,
  }
  const files = [join(root, manifestPath), runFile, join(root, 'agent-surface.json'), join(root, 'src/coffer/agent-door/documentation.ts'), ...documentationSources.map(file => join(root, file))]
  const rendered = new Map(pages.map(page => {
    const file = join(root, docsDirectory, page.file)
    files.push(file)
    // A file's own leading title (kept for reading it on GitHub) gives way to the title in docs/site.json.
    const markdown = readFileSync(file, 'utf8').replace('<!-- coffer:agent-door -->', coreAgentDocumentation(surface)).replace('<!-- coffer:mcp-current-surface -->', agentsDocumentation()).replace(/\{\{run\.(\w+)\}\}/g, (_, key: string) => {
      if (!Object.hasOwn(recipe, key)) throw new Error(`${docsDirectory}/${page.file}: unknown run recipe ${key}`)
      return recipe[key]
    })
    return [page.slug, renderMarkdown(markdown.replace(/^# [^\n]*\n+/, ''))] as const
  }))
  const problems: string[] = []
  for (const page of pages) {
    const { html, links, problems: own } = rendered.get(page.slug)!
    const report = (problem: string) => problems.push(`${docsDirectory}/${page.file}: ${problem}`)
    own.forEach(report)
    for (const href of links) {
      if (/^(?:https?:|mailto:)/i.test(href)) continue
      const local = /^\/docs(?:\/([^#?/]+))?\/?(?:#(.+))?$/.exec(href)
      const inPage = /^#(.+)$/.exec(href)
      if (inPage) {
        if (!rendered.get(page.slug)!.ids.includes(inPage[1])) report(`links to ${href}, which is not a heading on this page`)
      } else if (!local) report(`links to ${href}; link to other pages as /docs/<slug>, or use a full https:// address`)
      else if (local[1] && !rendered.has(local[1])) report(`links to ${href}, but docs/site.json has no page "${local[1]}"`)
      else if (local[2] && !(local[1] ? rendered.get(local[1])!.ids : []).includes(local[2])) report(`links to ${href}, which is not a heading on that page`)
    }
    for (const leak of new Set(html.match(machinePath) ?? [])) report(`contains ${leak}, a build machine path`)
  }
  if (problems.length) throw new Error(`Docs: ${problems.length} problem(s) in the Markdown:\n- ${problems.join('\n- ')}`)
  const bodies = Object.fromEntries(pages.map(page => {
    const { html, toc } = rendered.get(page.slug)!
    return [page.slug, { html, toc }]
  }))
  return { sections, bodies, files }
}
