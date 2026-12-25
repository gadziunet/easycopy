// Deleting archives and versions from disk – with path checks (nothing outside the archive directory).

import { lstat, readlink, rm, symlink } from 'node:fs/promises';
import path from 'node:path';

import { NAME_RE, VERSION_RE, listVersions, readManifest } from '../server/archives.js';

async function isRealDir(p) {
  try {
    const st = await lstat(p);
    return st.isDirectory() && !st.isSymbolicLink();
  } catch {
    return false;
  }
}

function siteDir(root, name) {
  if (!NAME_RE.test(name)) throw new Error('Invalid archive name');
  const dir = path.join(path.resolve(root), name);
  if (path.dirname(dir) !== path.resolve(root)) throw new Error('Invalid archive path');
  return dir;
}

/** Deletes a whole archive (all versions). Returns true if something was deleted. */
export async function deleteArchive(root, name) {
  const dir = siteDir(root, name);
  if (!(await isRealDir(dir))) return false;
  await rm(dir, { recursive: true, force: true });
  return true;
}

/** Points "latest" to the newest version, or removes it when no versions are left. */
async function fixLatest(dir, versions) {
  const link = path.join(dir, 'latest');
  let current = null;
  try {
    current = await readlink(link);
  } catch {
    // no symlink
  }
  const newest = versions[versions.length - 1] ?? null;
  if (current === newest) return;
  await rm(link, { force: true });
  if (newest) await symlink(newest, link, 'dir').catch(() => {});
}

/**
 * Deletes one archive version. If it was the newest, "latest" moves to the previous one.
 * If it was the only one, the whole archive is removed. Returns { deleted, archiveGone }.
 */
export async function deleteVersion(root, name, version) {
  if (!VERSION_RE.test(version)) throw new Error('Invalid version');
  const dir = siteDir(root, name);
  const vdir = path.join(dir, version);
  if (!(await isRealDir(vdir))) return { deleted: false, archiveGone: false };
  await rm(vdir, { recursive: true, force: true });
  const left = await listVersions(root, name);
  if (!left.length) {
    await rm(dir, { recursive: true, force: true });
    return { deleted: true, archiveGone: true };
  }
  await fixLatest(dir, left);
  return { deleted: true, archiveGone: false };
}

/** When a version was made: createdAt from manifest.json, otherwise the date in its name. */
async function versionTime(root, name, version) {
  const m = await readManifest(root, name, version);
  const t = Date.parse(m?.createdAt ?? '');
  if (!Number.isNaN(t)) return t;
  const [y, mo, d] = version.slice(0, 10).split('-').map(Number);
  return new Date(y, mo - 1, d).getTime();
}

/**
 * Deleting older copies of an archive (schedule rule).
 *   keepCount – keep this many newest versions (null/0 = no limit)
 *   keepDays  – delete versions older than this many days (null/0 = no limit)
 * The newest version and the versions in `protect` are never deleted.
 * Returns the list of deleted versions (from the oldest).
 */
export async function pruneVersions(root, name, { keepCount = null, keepDays = null, protect = [], now = Date.now() } = {}) {
  if (!keepCount && !keepDays) return [];
  const versions = await listVersions(root, name);
  if (versions.length < 2) return [];
  const newest = versions[versions.length - 1];
  const newestFirst = [...versions].reverse();
  const cutoff = keepDays ? now - keepDays * 86_400_000 : null;
  const deleted = [];
  for (const [i, v] of newestFirst.entries()) {
    if (v === newest || protect.includes(v)) continue;
    const tooMany = keepCount && i >= keepCount;
    const tooOld = cutoff != null && (await versionTime(root, name, v)) < cutoff;
    if (!tooMany && !tooOld) continue;
    const r = await deleteVersion(root, name, v);
    if (r.deleted) deleted.push(v);
  }
  return deleted.reverse();
}
