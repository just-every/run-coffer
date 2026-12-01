# Upgrade an adapted Coffer installation

Keep Coffer’s Git history when you make your own copy. Keep business changes in
small commits, and record the upstream tag you started from. Store setup
inputs, branding assets and wording together. Settings saved in the app,
including campaigns, custom fields and letter policy, live in the database.
A Git merge does not change those settings.

## Rehearse before updating a working installation

1. Note the running source revision with `git rev-parse HEAD`. Keep a private
   [backup](/docs/backup) of its data and retain the local runtime state and
   private configuration for recovery. Use a separate directory and a
   separate installation for the rehearsal.
2. Add Coffer as the upstream remote once, unless you cloned it directly and
   already have that remote as `origin`. Fetch tags and choose a release. Read
   its `CHANGELOG.md` and notes with `git show v0.1.2`. Check for
   migration or configuration changes between the two tags.
3. Start from a clean business branch. A setup that changed
   `src/branding.json` may have left a tracked edit. Record the intended
   public branding in the business branch before merging. Keep private
   configuration and archives outside Git.
4. Restore a copy of the data at the old revision in the rehearsal directory.
   Stop the rehearsal app and keep its settings and state in that directory.
   Merge the exact release tag into the rehearsal branch. Resolve conflicts at
   the file level. Preserve the release’s new app and dependency versions.
   For a code conflict, keep the upstream fix and reapply the business
   behavior, then run its focused test. If both sides touched
   `sources.lock.json`, resolve the source files first, then regenerate and
   check the lock using the commands in `AGENTS.md`. Retain all applied
   migration names and SQL and any business migrations. If an upstream migration reuses a
   business filename already applied, resolve that collision with a tested
   forward migration plan before starting the new app. If the resolution is
   unclear, use `git merge --abort` while the merge is in progress.
5. From the merged rehearsal checkout, run:

   ```sh
   rer dev --stop
   rer install
   rer setup
   rer dev
   ```

   Keep the saved owner and origin when prompted. `rer setup` is Coffer’s
   command for applying pending local migrations and preserves existing
   private settings and records. The `rer upgrade` wording in older release
   guidance does not correspond to a declared Coffer command. Use Git for
   the source update and the commands above for the local installation.
6. Confirm owner access, public copy, representative record counts and
   totals, custom-field searches and CSVs, and the permissions of a second
   user. Stop dev before `rer verify`. Keep the pre-upgrade backup until
   these checks also pass in the working installation.

Run these Git commands from your own rehearsal branch.

```sh
git remote add upstream https://github.com/just-every/run-coffer.git
git fetch upstream --tags
git diff --name-status v0.1.1 v0.1.2
git merge --no-ff v0.1.2
```

The v0.1.2 release changes release files, demo workflow, version metadata,
the source lock and public API key expiry. It adds no migrations. Fernleaf’s `src/branding.json` merged cleanly. A separate Git rehearsal with
a locally edited package version conflicted in `package.json`. A business
patch to `src/coffer/api/keys.ts` also needs review even if Git merges it
automatically. Database settings and records travel with the installation.

If a migrated installation needs to roll back, restore the pre-upgrade backup
into an empty install at the pre-upgrade source revision. Re-enter private
settings and re-invite staff there. Retain the failed installation and its
state for diagnosis. Any writes accepted since the backup need reconciliation
before switching users back.

For a hosted upgrade, first take the authenticated hosted backup, rehearse
against a separate installation and follow [deployment maintenance](/docs/deployment).
