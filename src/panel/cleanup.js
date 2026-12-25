// Deleting older copies: one rule for all archives, set on the Settings page.
// It runs after every successful copy and once an hour (so "older than X days" works
// also for archives that no longer get new copies).

import { listArchives } from '../server/archives.js';
import { pruneVersions } from './archive-admin.js';

const SETTINGS_KEY = 'cleanup';

export const CLEANUP_MODES = ['days', 'count'];
export const MAX_DAYS = 3650;
export const MAX_COUNT = 1000;

export function defaultCleanupSettings() {
  return { enabled: false, mode: 'days', days: 30, count: 7 };
}

export function loadCleanupSettings(db) {
  const base = defaultCleanupSettings();
  try {
    return { ...base, ...JSON.parse(db.getSetting(SETTINGS_KEY) ?? '{}') };
  } catch {
    return base;
  }
}

export function saveCleanupSettings(db, settings) {
  db.setSetting(SETTINGS_KEY, JSON.stringify(settings));
}

/** Reads the form. Returns { settings, errors, values } – values are the raw field texts. */
export function parseCleanupForm(params, current = defaultCleanupSettings()) {
  const get = (k) => (params.get(k) ?? '').trim();
  const values = { enabled: params.has('enabled'), mode: get('mode') || 'days', days: get('days'), count: get('count') };
  const errors = {};
  if (!CLEANUP_MODES.includes(values.mode)) errors.mode = 'errors.cleanupMode';
  const days = Number(values.days);
  const count = Number(values.count);
  const daysOk = Number.isInteger(days) && days >= 1 && days <= MAX_DAYS;
  const countOk = Number.isInteger(count) && count >= 1 && count <= MAX_COUNT;
  // only the field of the chosen rule has to be filled in
  if (values.mode === 'days' && !daysOk) errors.days = 'errors.cleanupDays';
  if (values.mode === 'count' && !countOk) errors.count = 'errors.cleanupCount';
  const settings = {
    enabled: values.enabled,
    mode: values.mode,
    days: daysOk ? days : current.days,
    count: countOk ? count : current.count,
  };
  return { settings, errors, values };
}

/** Rule for pruneVersions(), or null when deleting is off. */
export function cleanupRule(settings) {
  if (!settings?.enabled) return null;
  return settings.mode === 'count' ? { keepCount: settings.count } : { keepDays: settings.days };
}

/** "Copies older than 30 days" / "All except the last 7 copies" */
export function describeCleanup(t, settings) {
  if (!settings?.enabled) return t('cleanup.off');
  return settings.mode === 'count' ? t('cleanup.ruleCount', { count: settings.count }) : t('cleanup.ruleDays', { count: settings.days });
}

/**
 * Applies the rule to one archive (name) or to all of them.
 * Archives with a job in progress (queued or running) are skipped.
 * Returns [{ name, deleted: [versions] }] – only archives where something was deleted.
 */
export async function runCleanup(db, archiveRoot, { name = null, protect = [], now = Date.now() } = {}) {
  const rule = cleanupRule(loadCleanupSettings(db));
  if (!rule) return [];
  const active = new Set(db.activeJobs().map((j) => j.name));
  const names = name ? [name] : (await listArchives(archiveRoot)).map((a) => a.name);
  const results = [];
  for (const n of names) {
    if (active.has(n)) continue;
    const deleted = await pruneVersions(archiveRoot, n, { ...rule, protect, now });
    if (deleted.length) results.push({ name: n, deleted });
  }
  return results;
}
