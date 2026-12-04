# Coffer: agent instructions

Coffer is a Run Edit Run seed at just-every/run-coffer with the run site run-coffer.com.
Run commands from the seed root. Every `rer VERB` below means
`npx -y --cache .rer-home/npm @runeditrun/rer@PIN VERB`, where `PIN` is the
exact `@runeditrun/rer` version in `package.json`.

## Launch for review

Run `rer dev` for a local look. It sets up a fresh checkout on its own.
Share the ready address and keep `RER_OPEN`, a sign-in credential, private to
the owner. Stop with `rer dev --stop` before building or verifying.

## Set up for a company

Run `rer install`, then `rer setup --answers PATH --non-interactive` with
a private mode-0600 JSON file keyed by `rer-setup.json`. Use the company's
approved details and owner mailbox. Keep answers, credentials and sign-in
links out of Git and logs. Use `rer dev` to check setup and sign-in locally.
Follow [bring-it-up](https://github.com/runeditrun/agent-harness/blob/main/skills/bring-it-up/SKILL.md)
for handover and owner approvals.

## Change, deploy and prove

Read `CONTRACT.md` and the seed notes below. Change the UI, rules, schema or
infrastructure to meet the company’s requirements. Run typecheck, the affected
journeys and `rer build`. Use the owner-approved account and settings for
`rer deploy`. After an authorized deployment, run `rer smoke` against that
environment and check the declared job and its cleanup. Use synthetic records
and local mail sinks during development. The owner handles provider sign-in
and payments.

Every private route and server function checks the native session and role
itself; a route guard is not enough. A lookup by a request-derived name uses
`Object.hasOwn`. Deploy secrets and mail settings go in a private mode-0600
`--env-file`, never in deploy.json or on a command line.

## Take an update

Follow [take-update](https://github.com/runeditrun/agent-harness/blob/main/skills/take-update/SKILL.md)
to merge the release tag and rehearse schema changes on restored data.
For a rer pin move, run `node /path/to/base/foundation/pin-move.mjs --to VERSION`
from the seed root. Review the reported migrations and run the door tests.
Regenerate the edition source lock after the last source or documentation change.

## Agent door and data

Keep the shared [agent door](https://github.com/runeditrun/base/blob/main/modules/agent-door/ADOPTING.md)
and its declared conformance journey current with the rer pin. Enforce live
authority, scoped grants and consent at the server. Require native human
approval when the door declares it. Preserve audit and erasure guarantees.

Keep applied migrations byte-for-byte and put schema changes in new numbered
files. Back up before destructive work and rehearse restore in an empty
destination. Use the product’s signed-in move-in flow to review and reconcile
incoming records. Keep exports private and follow
[backup-and-restore](https://github.com/runeditrun/agent-harness/blob/main/skills/backup-and-restore/SKILL.md).
List new Markdown in `docs/site.json` as a page or GitHub-only file.

<!-- The sections above are Base's, regenerated from Base's foundation/template/AGENTS.md. Everything below is this seed's own and is kept as it is. -->

## Work on Coffer

Use `rer-setup.json` for private setup answers. Supply `OWNER_EMAIL` and the
`company` object. Put only approved public facts in the company name, mission,
giving contact details and website. Setup writes those public facts to
`src/branding.json` and `src/first-run.json`. The owner mailbox stays private.
Open `RER_OPEN` for Today at `/app` and check the published giving page at `/give`.

The project ID is `just-every/run-coffer`. The agent surface ID is `coffer` and
its specialist is fundraising. Use `/mcp` for the published giving profile and
`/api/coffer/mcp` for donor context and preparation. Follow [the agent guide](docs/agents.md)
and [the donor MCP guide](docs/MCP.md) when changing either endpoint.

Keep the contribution ledger immutable. Correct gifts with reversal entries.
Apply current donor consent to outreach and preserve the exact content and
approver for letters and appeals. Named grants can dispatch only the standard
receipts their current scope, template approval and limits permit.

Review and reconcile move-in at `/app/move-in` before applying it. Preserve
applied migration bytes and the installation's configured identity during
updates. Keep donor data, credentials and exports private. Follow the
[backup and erasure guide](docs/backup.md).

Use [CONTRACT.md](CONTRACT.md) for product guarantees and `verification.json`
for the affected journeys. Regenerate the contract views when their source changes.

Lander-Regenerate: node scripts/contract-docs.mjs write REPORT-004 DATA-004 MOVE-004 MOVE-010 MOVE-012
