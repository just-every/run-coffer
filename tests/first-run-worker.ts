import { withFirstRun } from '@runeditrun/rer/modules/first-run'
import { applyFirstRun } from '../src/coffer/first-run'
import worker from './worker'

export default withFirstRun(worker, {
 content: {
  name: 'Riverbend Literacy Project',
  timeZone: 'America/Chicago',
  about: 'Free reading groups & tutoring.',
  email: 'giving@example.test',
  website: 'https://www.example.test',
 },
 apply: applyFirstRun,
})
