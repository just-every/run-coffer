import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { hash, json } from '../scripts/edition-authoring/files.mjs';
import { brandingFile, readBrandingLock, refreshBrandingLock } from '../scripts/installer/branding-lock.mjs';

const starter = json({ name: 'Coffer', primaryColor: '#7c4dff' });
const company = json({ name: 'Lantern Foundation', primaryColor: '#237465', currency: 'CAD' });
const unrelated = 'Keep this source locked';

async function checkout(t) {
 const root = await mkdtemp(join(tmpdir(), 'coffer-branding-lock-'));
 t.after(() => rm(root, { recursive: true, force: true }));
 const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
 const branding = join(root, brandingFile), lockPath = join(root, 'sources.lock.json');
 const lock = {
  schemaVersion: 1,
  files: {
   'README.md': { sha256: hash(unrelated), executable: false },
   [brandingFile]: { sha256: hash(starter), executable: false },
  },
 };
 await mkdir(join(root, 'src'));
 await writeFile(branding, starter);
 await writeFile(lockPath, json(lock));
 await writeFile(join(root, 'README.md'), unrelated);
 git('init', '--quiet');
 git('add', '.');
 git('-c', 'user.name=Coffer test', '-c', 'user.email=test@example.invalid', 'commit', '--quiet', '-m', 'Test fixture [skip ci]');
 return { root, git, branding, lockPath, lock };
}

test('setup refreshes only the branding identity in the existing source lock', async t => {
 const { root, branding, lockPath, lock } = await checkout(t);
 await writeFile(join(root, 'README.md'), 'Uncommitted author edit');
 const before = await readBrandingLock(root, starter);
 await refreshBrandingLock(before);
 assert.equal(await readFile(lockPath, 'utf8'), json(lock));
 await writeFile(branding, company);
 await refreshBrandingLock(before);
 lock.files[brandingFile].sha256 = hash(company);
 assert.equal(await readFile(lockPath, 'utf8'), json(lock));
});

test('setup leaves existing staged or unstaged branding and lock changes for the owner', async t => {
 const { root, git, branding, lockPath, lock } = await checkout(t);
 await writeFile(branding, company);
 assert.equal(await readBrandingLock(root, company), undefined);
 git('add', brandingFile);
 await writeFile(branding, starter);
 assert.equal(await readBrandingLock(root, starter), undefined);
 git('restore', '--staged', '--', brandingFile);
 await writeFile(lockPath, json({ ...lock, schemaVersion: 2 }));
 assert.equal(await readBrandingLock(root, starter), undefined);
});
