# Changelog

## 1.0.0 – 2026-12-27

First stable release. Docker image: `ghcr.io/gadziunet/easycopy:1.0.0` (also `1.0` and `latest`).

- Website copy from the command line: speed presets, depth, page and size limits,
  skipping file types and address patterns, User-Agent choice.
- Links rewritten to relative ones while downloading, CDN assets in `_ext/`,
  a `_brak.html` page for subpages that weren’t downloaded, conversion to UTF-8.
- Polite crawler: per-host rate, `robots.txt`, `Crawl-delay`, reacting to 429/503
  and Cloudflare challenge pages (slowing down, pausing – never bypassing protections).
- Dated copy versions with a `latest` link and a `manifest.json` in every copy.
- Archive server: list of copies, `/a/<name>/`, CSP sandbox header, protection against
  leaving the folder, Range, gzip/brotli, ETag, optional password.
- Web panel (`easycopy start`): archive list, new copy with presets and advanced settings,
  job queue and history, live progress and log, cancelling, retrying
  (also “as Gentle” or in 10 minutes), form protection.
- First-run wizard: the administrator account is created in the browser, passwords hashed
  with scrypt, password change on the Account page (signs out other devices),
  `easycopy reset-password` for a forgotten password.
- Schedule (daily, weekly, monthly at a chosen time) with a page to pause, edit and delete
  schedules; runs are skipped while the previous copy is still running.
- Settings page: deleting older copies automatically, for all archives – versions older than
  X days or all except the last N; runs after saving, after every successful copy and once an hour
  (the newest version and the newest successful version always stay).
- Archive list shows the size of the newest versions and of all versions.
- “Clean now” on the Settings page: a preview of older copies by the rule and leftovers on the disk
  (archive folders without versions, stray files, stopped copies without `manifest.json`), deleted after a confirmation.
- Stopping a running download, changing a queued job, “Change settings” for finished jobs;
  deleting an archive, a single version or a history entry.
- Readable job log: labels, HTTP errors described in words, a “Problems only” filter.
- Notifications: ntfy, Gotify, Pushover, Discord and a JSON webhook; events (finished, limit,
  paused, error), “scheduled copies only”, a test button, results in the job log.
- English and Polish: panel, archive server, `_brak.html` (in the visitor’s browser language)
  and the command line; English is the default, language choice on the sign-in and Account pages,
  `EASYCOPY_LANG` for the default language.
- Worker in a separate process, queue in an SQLite database (built-in `node:sqlite`), a warning
  when the database is on a network share.
- Docker image (amd64, arm64) with PUID/PGID and a healthcheck, example `docker-compose.yml`.
- Connection errors in the log and job errors say why: address not found (DNS),
  timeout, refused or interrupted connection, unreachable server, certificate error.
- Documentation in the GitHub Wiki (English and Polish), kept in the `docs/` folder
  and published by a GitHub Action.
- Panel layout on phones: the header fits in two rows (menu in one line), tables become cards
  with labels, buttons in tables are smaller so all actions fit, a sign-out button on the Account page.
- Panel CSS and JS links carry a content hash, so browsers load the new look right after an update.
