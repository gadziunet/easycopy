import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, readlink, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { findLeftovers, pruneVersions } from '../src/panel/archive-admin.js';
import { cleanNow, describeCleanup, loadCleanupSettings, parseCleanupForm, planCleanNow, runCleanup, saveCleanupSettings } from '../src/panel/cleanup.js';
import { openDatabase } from '../src/panel/db.js';
import { createPanelServer } from '../src/panel/panel-server.js';
import { runJob } from '../src/panel/runner.js';
import { listVersions } from '../src/server/archives.js';
import { localize, translator } from '../src/shared/i18n.js';
import { startTestSite } from './helpers/test-site.js';

const PL = translator('pl');
const EN = translator('en');
let tmp;
before(async () => {
  tmp = await mkdtemp(path.join(tmpdir(), 'easycopy-cleanup-'));
});
after(async () => {
  await rm(tmp, { recursive: true, force: true });
});

const now = Date.parse('2026-11-30T12:00:00Z');

/** versions: ['2026-11-01', ['2026-11-02', 'aborted'], …] */
async function make(root, name, versions) {
  const list = versions.map((v) => (Array.isArray(v) ? v : [v, 'complete']));
  for (const [v, status] of list) {
    const dir = path.join(root, name, v);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'manifest.json'), JSON.stringify({ startUrl: 'https://www.example.com/', createdAt: `${v.slice(0, 10)}T10:00:00Z`, status, stats: { pages: 1, bytes: 1000 } }));
  }
  await symlink(list[list.length - 1][0], path.join(root, name, 'latest'));
}

test('pruneVersions: last N, older than X days, what is always kept', async () => {
  const root = path.join(tmp, 'prune');
  await make(root, 'a', ['2026-11-01', '2026-11-02']);
  assert.deepEqual(await pruneVersions(root, 'a', { now }), [], 'no rule – nothing deleted');

  await make(root, 'b', ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-03-2']);
  assert.deepEqual(await pruneVersions(root, 'b', { keepCount: 2, now }), ['2026-11-01', '2026-11-02']);
  assert.deepEqual(await listVersions(root, 'b'), ['2026-11-03', '2026-11-03-2']);
  assert.equal(await readlink(path.join(root, 'b', 'latest')), '2026-11-03-2');

  await make(root, 'c', ['2026-10-01', '2026-11-15', '2026-11-25']);
  assert.deepEqual(await pruneVersions(root, 'c', { keepDays: 10, now }), ['2026-10-01', '2026-11-15']);

  // the newest stays even when it is old
  await make(root, 'd', ['2026-09-01', '2026-09-02']);
  assert.deepEqual(await pruneVersions(root, 'd', { keepDays: 10, now }), ['2026-09-01']);

  // the newest successful version stays when the newest one was stopped
  await make(root, 'e', ['2026-09-01', '2026-09-02', ['2026-11-29', 'aborted']]);
  assert.deepEqual(await pruneVersions(root, 'e', { keepDays: 10, now }), ['2026-09-01']);
  assert.deepEqual(await listVersions(root, 'e'), ['2026-09-02', '2026-11-29']);
  await make(root, 'f', ['2026-11-01', '2026-11-02', ['2026-11-03', 'error']]);
  assert.deepEqual(await pruneVersions(root, 'f', { keepCount: 1, now }), ['2026-11-01']);

  // protected versions
  await make(root, 'g', ['2026-10-01', '2026-10-02', '2026-11-29']);
  assert.deepEqual(await pruneVersions(root, 'g', { keepDays: 10, protect: ['2026-10-02'], now }), ['2026-10-01']);
});

test('cleanup settings: form, description, all archives, skipping active ones', async () => {
  const form = (data) => parseCleanupForm(new URLSearchParams(data));
  assert.deepEqual(form({ enabled: 'on', mode: 'days', days: '30' }).settings, { enabled: true, mode: 'days', days: 30, count: 7 });
  assert.deepEqual(form({ mode: 'count', count: '3', days: '' }).settings, { enabled: false, mode: 'count', days: 30, count: 3 });
  assert.equal(form({ mode: 'days', days: '0' }).errors.days, 'errors.cleanupDays');
  assert.equal(form({ mode: 'count', count: 'x' }).errors.count, 'errors.cleanupCount');
  assert.equal(form({ mode: 'other' }).errors.mode, 'errors.cleanupMode');
  assert.deepEqual(form({ mode: 'days', days: '30', count: 'x' }).errors, {}, 'the other field is not checked');
  assert.equal(describeCleanup(PL, { enabled: true, mode: 'days', days: 30 }), 'Kopie starsze niż 30 dni');
  assert.equal(describeCleanup(PL, { enabled: true, mode: 'count', count: 7 }), 'Wszystkie poza 7 ostatnimi kopiami');
  assert.equal(describeCleanup(EN, { enabled: true, mode: 'count', count: 1 }), 'All except the last copy');
  assert.equal(describeCleanup(PL, { enabled: false }), 'Wyłączone');

  const root = path.join(tmp, 'run');
  await make(root, 'jeden', ['2026-11-01', '2026-11-02', '2026-11-03']);
  await make(root, 'dwa', ['2026-11-01', '2026-11-02', '2026-11-03']);
  const db = openDatabase(':memory:');
  assert.equal(loadCleanupSettings(db).enabled, false, 'off by default');
  assert.deepEqual(await runCleanup(db, root, { now }), [], 'off – nothing deleted');
  saveCleanupSettings(db, { enabled: true, mode: 'count', count: 1, days: 30 });
  db.createJob({ url: 'https://www.example.com/', name: 'dwa' });
  assert.deepEqual(await runCleanup(db, root, { now }), [{ name: 'jeden', deleted: ['2026-11-01', '2026-11-02'] }]);
  assert.equal((await listVersions(root, 'dwa')).length, 3, 'an archive with a job in progress is skipped');
  db.close();
});

test('worker: a successful copy deletes older versions by the rule', async () => {
  const site = await startTestSite();
  const archiveRoot = path.join(tmp, 'worker');
  await make(archiveRoot, 'stara', ['2020-01-01', '2020-01-02', '2020-01-03']);
  const db = openDatabase(':memory:');
  try {
    saveCleanupSettings(db, { enabled: true, mode: 'count', count: 2, days: 30 });
    const id = db.createJob({ url: site.url, name: 'stara', options: { maxDepth: 0, rps: 1000, concurrency: 4, timeoutMs: 5000 } });
    assert.equal(await runJob(db, db.claimNextJob(), { archiveRoot, notify: false }), 'complete');
    assert.deepEqual(await listVersions(archiveRoot, 'stara'), ['2020-01-03', db.getJob(id).version]);
    const log = db.getLog(id).map((l) => localize(PL, l.message)).join('\n');
    assert.match(log, /Usunięto starsze kopie \(2\): 2020-01-01, 2020-01-02/);
  } finally {
    db.close();
    await site.close();
  }
});

test('clean now: leftovers and the rule, preview first', async () => {
  const { existsSync } = await import('node:fs');
  const root = path.join(tmp, 'teraz');
  await make(root, 'dobra', ['2026-11-01', '2026-11-02', '2026-11-03']);
  // a copy stopped by a restart – no manifest.json
  await mkdir(path.join(root, 'dobra', '2026-11-04'), { recursive: true });
  await writeFile(path.join(root, 'dobra', '2026-11-04', 'index.html'), 'x'.repeat(5000));
  // a stray folder inside an archive and an archive without versions
  await mkdir(path.join(root, 'dobra', 'stary-folder'), { recursive: true });
  await writeFile(path.join(root, 'dobra', 'stary-folder', 'a.bin'), 'x');
  await mkdir(path.join(root, 'pusta', 'cos'), { recursive: true });
  // not an EasyCopy name – left alone
  await mkdir(path.join(root, 'Moje Pliki'), { recursive: true });
  // an archive with a job in progress – skipped
  await make(root, 'zajeta', ['2026-11-01']);
  await mkdir(path.join(root, 'zajeta', '2026-11-02'));

  const kinds = (await findLeftovers(root, { skipNames: ['zajeta'] })).map((l) => `${l.name}/${l.entry ?? ''}:${l.kind}`).sort();
  assert.deepEqual(kinds, ['dobra/2026-11-04:noManifest', 'dobra/stary-folder:unknown', 'pusta/:emptyArchive']);

  const db = openDatabase(':memory:');
  db.createJob({ url: 'https://www.example.com/', name: 'zajeta' });
  saveCleanupSettings(db, { enabled: true, mode: 'count', count: 2, days: 30 });
  const plan = await planCleanNow(db, root, { now });
  assert.deepEqual(plan.rule.map((x) => x.version), ['2026-11-01'], 'the stopped copy does not count towards the last 2');
  assert.equal(plan.leftovers.length, 3);
  assert.deepEqual(plan.busy, ['zajeta']);
  assert.ok(plan.bytes > 5000);
  assert.ok(existsSync(path.join(root, 'dobra', '2026-11-04')), 'the preview deletes nothing');

  const done = await cleanNow(db, root, { now });
  assert.equal(done.count, 4);
  assert.deepEqual(await listVersions(root, 'dobra'), ['2026-11-02', '2026-11-03']);
  assert.equal(await readlink(path.join(root, 'dobra', 'latest')), '2026-11-03');
  assert.ok(!existsSync(path.join(root, 'dobra', 'stary-folder')));
  assert.ok(!existsSync(path.join(root, 'pusta')));
  assert.ok(existsSync(path.join(root, 'Moje Pliki')));
  assert.ok(existsSync(path.join(root, 'zajeta', '2026-11-02')));

  // the rule off – only leftovers
  saveCleanupSettings(db, { enabled: false, mode: 'count', count: 1, days: 30 });
  assert.deepEqual((await planCleanNow(db, root, { now })).rule, []);
  db.close();
});

function request(port, method, pathname, { headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: pathname, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('panel: Settings page and the size of all versions', async () => {
  const archiveRoot = path.join(tmp, 'panel');
  await make(archiveRoot, 'strona', ['2026-11-01', '2026-11-02', '2026-11-03']);
  const db = openDatabase(':memory:');
  const server = createPanelServer({ db, archiveRoot, defaultLanguage: 'pl' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const form = (data, cookie) => ({
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: `http://127.0.0.1:${port}`, host: `127.0.0.1:${port}`, ...(cookie ? { cookie } : {}) },
    body: new URLSearchParams(data).toString(),
  });
  try {
    const res = await request(port, 'POST', '/instalacja', form({ username: 'admin', password: 'tajne-haslo', repeat: 'tajne-haslo' }));
    const cookie = res.headers['set-cookie'][0].split(';')[0];
    const get = (p) => request(port, 'GET', p, { headers: { cookie } });

    const home = (await get('/')).body;
    assert.match(home, /1000 B<\/strong> najnowsze wersje/);
    assert.match(home, /2,9 KB<\/strong> wszystkie wersje/);
    assert.ok(home.includes('href="/ustawienia"'));

    const page = await get('/ustawienia');
    assert.equal(page.status, 200);
    assert.ok(page.body.includes('Usuwaj starsze kopie automatycznie'));
    assert.equal((await request(port, 'POST', '/ustawienia', form({ mode: 'days', days: '-1' }, cookie))).status, 422);

    const saved = await request(port, 'POST', '/ustawienia', form({ enabled: 'on', mode: 'count', count: '1', days: '30' }, cookie));
    assert.equal(saved.status, 303);
    assert.equal(saved.headers.location, '/ustawienia?ok=2');
    assert.ok((await get('/ustawienia?ok=2')).body.includes('Usunięto 2 starsze wersje'));
    assert.deepEqual(await listVersions(archiveRoot, 'strona'), ['2026-11-03']);
    assert.deepEqual(loadCleanupSettings(db), { enabled: true, mode: 'count', count: 1, days: 30 });

    // clean now: preview, then deleting
    assert.ok((await get('/ustawienia')).body.includes('href="/ustawienia/wyczysc"'));
    await mkdir(path.join(archiveRoot, 'strona', '2026-11-05'));
    await writeFile(path.join(archiveRoot, 'strona', '2026-11-05', 'index.html'), 'x');
    const preview = await get('/ustawienia/wyczysc');
    assert.equal(preview.status, 200);
    assert.ok(preview.body.includes('strona/2026-11-05'));
    assert.ok(preview.body.includes('przerwana kopia bez manifest.json'));
    const cleaned = await request(port, 'POST', '/ustawienia/wyczysc', form({}, cookie));
    assert.equal(cleaned.status, 303);
    assert.match(cleaned.headers.location, /^\/ustawienia\?wyczyszczono=1&b=\d+$/);
    assert.match((await get(cleaned.headers.location)).body, /Usunięto 1 pozycję, zwolniono/);
    assert.deepEqual(await listVersions(archiveRoot, 'strona'), ['2026-11-03']);
    assert.ok((await get('/ustawienia/wyczysc')).body.includes('Nie ma nic do usunięcia.'));
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    db.close();
  }
});
