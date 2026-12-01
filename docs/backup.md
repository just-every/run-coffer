Your donor records live in your own installation. Back them up regularly and keep each archive private.

## Choose what to take with you

| Need | Where to go |
| --- | --- |
| Recover the whole Coffer installation’s business records | **More → Data & access → Download backup** as the owner. For a hosted installation with many records or files, use the hosted command below. |
| Use records in another application | **More → Export donor records** as an owner or admin. Choose a record type and clear filters for the full available selection. Download the constituents, gifts, pledges, recurring plans, consent, interactions, opportunities and tasks files you need. The files join on Coffer record IDs. Custom values are JSON in the `custom_fields` column where supported. |
| Take installation access history with you | **More → Audit log → Download filtered CSV** as an owner or admin. Clear filters if you need the full available log. |

Record exports reflect their current selection and withhold confidential staff
notes, erased identities and credentials. Keep the archive as well if you
need retained originals, files, history or the ability to restore Coffer.
The `.rer` file is Coffer’s restore format. Use the CSVs for other applications.

## Download a local backup

The owner opens **More → Data & access** and presses **Download backup**. Or, from the command line with Coffer stopped:

```sh
rer dev --stop
rer export --output exports/coffer.rer
```

If stopping reports a local lifecycle error, run `rer dev --stop --json` to
check the result and clear a stale server entry. Confirm the local app has
stopped before starting the backup.

`rer export` reads the installation on this computer only. It does not connect to or back up a hosted Coffer.

The archive includes the fundraising ledger and histories, campaigns, custom
field definitions and values, saved lists, portable settings, retained move-in
originals, and referenced files. Its first line is a manifest with resource
coverage and exclusions. Keep the archive private. Save the source Git revision
and any business branding or assets separately.

The destination keeps its own owner, sign-in accounts and access history.
Re-invite staff and reapply Team access restrictions after restore. Reconfigure
mail, Stripe, other integrations and new agent or API keys there. The archive
does not transfer payment credentials or move recurring charges to a different
processor account. See the tracked `src/coffer/archive-policy.mjs` for the
technical exclusion policy.

## Restore a local backup

1. Check out the same source revision in a new directory, including any
   business branding. Start it once to create a fresh owner and finish setup
   ([Getting started](/docs/getting-started)). Use the destination’s sign-in
   link and private configuration.
2. In that Coffer folder, stop it, move the archive in, make it private and restore it:

```sh
rer dev --stop
mkdir -p exports
install -m 600 ~/Downloads/coffer.rer exports/coffer.rer
rer import --input exports/coffer.rer --yes
rer dev
```

The copy has mode 0600, which `rer import` requires. Change `~/Downloads`
if your browser saves elsewhere. An archive made with `rer export` is already
private. On systems without `install`, copy into `exports/` and apply
`chmod 600` before importing.

A destination with a fresh owner is empty. Sample donors, campaigns, custom
fields or gifts can make it ineligible. After import, compare the donor and
gift counts and total, open a known original or attachment, check the custom
field values and letter settings, and export again from the restored copy.
For a same-revision restore with no intervening business writes, compare
`contentHash` in the last JSON line of both archives. The archive file
itself can differ because it includes export metadata. Keep the source
backup until your checks pass.

## Back up and restore a hosted Coffer

Pause donor and staff writes while the backup runs so the archive captures a consistent point in time. Run this from the Coffer folder that deployed the hosted environment. The command reads the hosted origin from `.rer/deploy/production.json` and authenticates with the owner cookie; it does not need Cloudflare credentials:

```sh
rer run backup:hosted -- --environment production --output exports/coffer.rer --session-file owner-session.txt
```

If you are running from another Coffer clone without that deploy receipt, provide the hosted address explicitly with `--origin https://your-coffer.example.org`.

The owner session file contains one cookie header value, `__Host-operator_session=VALUE`. To create it, first sign in as the owner at the hosted Coffer origin. In your browser's Developer Tools, open **Application** (or **Storage**) → **Cookies**, select that origin, and copy the `__Host-operator_session` cookie name and value. In a terminal, enter it into a hidden prompt and save the file privately:

```sh
printf 'Paste the owner cookie NAME=VALUE: '
read -rs OWNER_COOKIE
printf '\n'
umask 077
printf '%s' "$OWNER_COOKIE" > owner-session.txt
unset OWNER_COOKIE
chmod 600 owner-session.txt
```

Keep the session file private and remove it when the backup is complete. The backup archive excludes accounts, sessions and secrets. It contains Coffer's donor and fundraising records; it does not contain the owner's login or mail and Stripe credentials.

To restore, deploy an empty environment using the same Coffer version and the same Cloudflare account credentials. Sign in as the owner at the new environment's origin, create a new session file for that origin using the steps above, then restore:

```sh
rer deploy --environment restored --env-file .env.coffer
rer run backup:hosted -- --environment restored --restore exports/coffer.rer --session-file restored-owner-session.txt --yes
```

The command retries temporary server or connection failures for each part, up to four times with increasing waits. If an upload is too large, it sends that part in smaller pieces without changing the archive.

If the command stops or you interrupt it, keep the archive and the job ID printed by the command. Run the same restore again with `--resume JOB_ID`:

```sh
rer run backup:hosted -- --environment restored --restore exports/coffer.rer --session-file restored-owner-session.txt --yes --resume JOB_ID
```

Resume asks the server which parts are saved and uploads only the missing ones. It refuses a job from a different archive. Finalize verifies every part and the archive checksums before applying the records. A refused upload prints the server's reason; correct that cause before resuming.

The destination must be a newly deployed, empty environment. The restore uses the destination owner's session, not the source environment's session. Re-enter the destination's mail and Stripe secrets through `rer deploy` before resuming mail or online giving. Review records and settings at the restored origin before directing people there.

Hosted backup and restore operate on the authenticated Coffer portability archive. They do not promise a raw SQL database restore. Keep the archive in a private location, and retain it until you have checked the restored records.

## Erase a donor

When someone asks you to erase their data, the owner opens their page, types `ERASE` under **Erase this donor** and presses **Erase donor**. Their name, contact details, consent evidence, letter text, gift notes and the Stripe pages that mention them are removed, and a later move-in will not bring them back. Their gift amounts and dates stay as anonymous ledger lines, because they are your organization's financial record.

Afterwards, download a fresh backup. If you ever restore an older backup, pass the newer one as the journal so the erased person does not come back:

```sh
rer import --input exports/older.rer --journal exports/after-erasure.rer --yes
```
