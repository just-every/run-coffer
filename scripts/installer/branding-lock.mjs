import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { git, hash, json, noLinks } from '../edition-authoring/files.mjs';

export const brandingFile = 'src/branding.json';
const lockFile = 'sources.lock.json';

export async function readBrandingLock(root, branding) {
 if (!existsSync(join(root, '.git'))) return;
 const paths = [brandingFile, lockFile];
 const tracked = git(root, 'ls-files', '-z', '--', ...paths).split('\0');
 // RER leaves changes that predate setup out of its commit. Keep the lock
 // with them if either of these two paths already has staged or unstaged edits.
 if (!paths.every(path => tracked.includes(path)) ||
     git(root, 'status', '--porcelain', '--untracked-files=no', '--', ...paths)) return;
 noLinks(root, lockFile);
 const path = join(root, lockFile);
 const original = await readFile(path, 'utf8');
 const lock = JSON.parse(original);
 const entry = lock.files?.[brandingFile];
 if (lock.schemaVersion === 1 && entry?.sha256 === hash(branding)) return { root, path, original, lock, branding };
}

export async function readSetupBranding(root, expected) {
 noLinks(root, brandingFile);
 const current = await readFile(join(root, brandingFile), 'utf8');
 if (expected !== undefined && current !== expected) {
  throw Error('Branding changed during setup. Review src/branding.json before retrying.');
 }
 return current;
}

export async function refreshBrandingLock({ root, path, original, lock }, written) {
 await readSetupBranding(root, written);
 const entry = lock.files[brandingFile];
 const sha256 = hash(written);
 if (sha256 === entry.sha256) return;
 noLinks(root, lockFile);
 if (await readFile(path, 'utf8') !== original) throw Error('Source lock changed during setup. Review the changes before refreshing the lock.');
 // Only this identity belongs to setup. RER commits it alongside the brand.
 entry.sha256 = sha256;
 await writeFile(path, json(lock));
}

export async function restoreBranding({ root, branding }, written) {
 if (written === branding) return;
 // A retry can own this change only if we put the original bytes back. Leave
 // edits made during setup in place for the owner.
 if (await readSetupBranding(root) === written) await writeFile(join(root, brandingFile), branding);
}
