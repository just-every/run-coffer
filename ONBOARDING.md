# Coffer setup adapter

Sign in as the owner and use **More → Move in from a CRM** or
**More → Move in from Stripe**. Upload a supported export, review the plan, and
approve it to apply. Reconcile the result against Coffer's records and use Undo
from the same history when needed. See the [move-in guides](docs/MOVE-IN-SOURCES.md).
Use [installation restore](RUN-LOCALLY.md) for a `.rer` archive.

First-party setup runs through `rer setup`. To set up a fresh clone in one line,
run `npx -y @runeditrun/rer setup just-every/run-coffer` (`dev` in place of
`setup` also starts the app; without Node, `curl -fsSL https://runeditrun.com/install.sh | sh -s -- setup just-every/run-coffer`).
Inside the checkout, the bare `rer setup` does the same. The public
command's flags, effects, state handling and exits are defined in
`SEED-COMMAND-CONTRACT.md`; use `RUN-LOCALLY.md` for the owner workflow. The
onboarding package supplies the shared lifecycle used by the command adapter.
It is not a separate first-party setup command.

## Edition-owned inputs

Coffer owns these setup inputs:

- `rer-setup.json`, the single source of setup fields, groups, defaults,
  managed secrets and ordered setup steps;
- `scripts/installer/local.mjs`, the declarative adapter for actual build,
  migration, start, health, owner, sign-in, deployment and portability behavior;
- `scripts/installer/ui/seed.mjs` and its background artwork, which describe
  the product presentation for setup surfaces;
- `src/branding.json`, which stores the app's actual name and color.

The branding answers are `APP_NAME` and `PRIMARY_COLOR` (a six-digit hex
color). The local CLI can prompt for them or read them together with `OWNER_EMAIL`
from a mode-0600 JSON file inside the checkout via
`rer setup --answers RELATIVE_PATH --non-interactive`.
See the [example answers](examples/atlas-robotics/setup.json) for the shape.
The branding hook writes `src/branding.json` before the build. A branded local
checkout will show that file as modified, so use a separate checkout for each
installation and keep the seed's tracked defaults in shared commits.

The name appears on the installed Lobby, sign-in, setup and app pages. The
color sets primary actions on those pages, including donor checkout. The
shared run site, logo, typography and status colors have their own assets.
For wording sent to donors, use **More → Letter settings**. Set acknowledgement
timing there too. Neither change requires editing the installer or a migration.

The owner email is required. Keep real answers private and leave managed
secrets to rer. [The setup manifest](rer-setup.json) lists all available inputs.

The adapter exports `install` and `commandAdapter`. The command adapter points
to the same root manifest and declares the real internal targets: build,
migrations, Vite development, production preview, verification, owner-account
deployment and local portability. Keep internal targets distinct from public
RER aliases to avoid recursive calls.

## Lifecycle and safety

RER validates answers before effects. Setup preserves an existing owner, data
and exact private settings on reruns; it does not create a second owner or
rotate secrets. It performs the real build and local migrations, prepares the
first owner through operator-auth.
The temporary local Worker stops before setup exits. Local tooling proves
installation ownership using the session secret, without sending mail.
Development and demo mail is silently suppressed.

The shared adapter lifecycle captures declared child commands, redacts
credential values from output and private logs, stops owned descendants on
failure or cancellation, and restores private settings after build. Adapter
hooks must use the shared command store for child work, report the actual
health endpoint, and preserve process cleanup. Never pass secrets as command
arguments, print generated values, or add sample providers or mock runtime
fallbacks.

Canonical local durable data is `.wrangler/state`; private settings and
installer records remain outside source control. State selection rejects
symlinks, unsafe overlap and ambiguous prior state. Preserve unclear bytes and
require explicit recovery. To back up and restore this installation, use the declared portability
policy, verifies archives and restores atomically into an empty destination.
Every first-party seed verifies a complete local export/import/export round
trip across supported resources. Remote transfer requires complete resource
coverage; unsupported targets fail visibly.

Preserve applied migration history. Make schema changes with forward
migrations and verify transition and recovery for existing data. The edition
owns its real resource names, migration choices, auth behavior, data policy
and deployment inputs. Keep authorization in every private server handler and
keep server-only secrets out of client bundles.

For command flags, reset inventory, transfer exclusions, account credentials,
managed foreground server lifecycle, and verification boundaries, follow
`RUN-LOCALLY.md` and `SEED-COMMAND-CONTRACT.md`. Local checks do not prove
provider delivery or hosted acceptance.
