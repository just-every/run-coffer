import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { operatorInstaller, developmentTarget, previewTarget } from '@runeditrun/rer/operator-installer';
import { selectLocalState } from '@runeditrun/rer/local/state';
import { commandAdapter as createCommandAdapter } from '@runeditrun/rer/adapter';
import { ownerDeploy } from '@runeditrun/rer/deploy';
import { localPortability } from '@runeditrun/rer/portability';
import { brandingFile, readBrandingLock, refreshBrandingLock } from './branding-lock.mjs';
import * as model from './ui/seed.mjs';

export { selectLocalState };
const lifecycle = operatorInstaller({
 database: 'foundation', features: model.features,
 async prepare({ root, input, store }) {
  // export and import run prepare without answers; the saved branding stays.
  if (input.APP_NAME === undefined && input.PRIMARY_COLOR === undefined) return;
  await store.step('Saving application branding');
  await writeFile(join(root, brandingFile), JSON.stringify({ name: input.APP_NAME, primaryColor: input.PRIMARY_COLOR }, null, 2) + '\n');
 },
});
export const adapter = lifecycle;
export const { install } = lifecycle;
let brandingLock;
export const commandAdapter = createCommandAdapter(lifecycle, {
 async run(root, input, store, onApp, signal, options) {
  const before = options?.verb === 'setup' && brandingLock?.root === root ? brandingLock : undefined;
  brandingLock = undefined;
  const result = await lifecycle.run(root, input, store, onApp, signal, options);
  if (before) await refreshBrandingLock(before);
  return result;
 },
 dev: developmentTarget, preview: previewTarget, verify: ['pnpm', ['run', 'verify:app']], deploy: ownerDeploy('deploy.json', lifecycle),
 portability: localPortability({ database: 'foundation', buckets: { FILES: 'FILES' }, policyModule: 'src/coffer/archive-policy.mjs', transient: ['local runtime caches and logs'] }),
 // A deploy with MAIL_PROVIDER=none runs with mail off: the owner signs in with this command instead of an emailed link.
 mailOffSignIn: 'rer signin',
 setup: { manifestFile: 'rer-setup.json' }, browserModule: 'scripts/installer/ui/seed.mjs',
 // The run site (rer build --site, rer deploy --site, RER_SITE): pages from
 // the desk-approved homepage, Run data and docs/*.md, written to an ignored folder; its domain is in deploy-site.json.
 site: { entry: 'src/site/pages.tsx', output: 'dist/site', declaration: 'deploy-site.json', config: 'vite.site.config.ts' },
 // Local dev identity: the local-only Worker entry, the build output rer build
 // scans for the dev layer.
 devIdentity: { entry: 'src/server.dev.ts', output: ['dist'] },
 localOnlyKeys: ['RER_DEV_ORIGIN', 'RER_DEV_IDENTITY'],
 product: model.product.name,
 input: {
  names: { email: 'OWNER_EMAIL', name: 'displayName' },
  async defaults(root) {
   const bytes = await readFile(join(root, brandingFile));
   // RER resolves these defaults before applying company answers to branding.
   brandingLock = await readBrandingLock(root, bytes);
   const branding = JSON.parse(bytes);
   return { APP_NAME: branding.name, PRIMARY_COLOR: branding.primaryColor };
  },
 },
});
