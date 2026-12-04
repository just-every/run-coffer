import { generateMigrationEvidence } from '@runeditrun/rer/portability-evidence'
import { bundleArchiveEvidence } from '../scripts/installer/archive-evidence.mjs'

let evidence
export function migrationEvidencePlugin(trackMigrations = true) {
 return {
  name: 'coffer-migration-evidence',
  setup(builder) {
   builder.onResolve({filter: /^virtual:rer-legacy-migration-evidence$/}, ({path}) => ({path, namespace: 'coffer-migrations'}))
   builder.onLoad({filter: /.*/, namespace: 'coffer-migrations'}, async () => {
    // Installations without a ledger cannot replay migrations.
    if (!trackMigrations) return {contents: 'export default undefined'}
    evidence ??= generateMigrationEvidence(process.cwd())
    return {contents: bundleArchiveEvidence(await evidence)}
   })
  },
 }
}
