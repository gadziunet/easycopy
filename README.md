<p align="center">
  <img src=".github/assets/banner.svg" alt="EasyCopy – a simple website archiver for your homelab" width="100%">
</p>

<p align="center">
  <a href="https://github.com/gadziunet/easycopy/releases/latest"><img src="https://img.shields.io/github/v/release/gadziunet/easycopy?color=1f6f5c&label=release" alt="Latest release"></a>
  <a href="https://github.com/gadziunet/easycopy/pkgs/container/easycopy"><img src="https://img.shields.io/badge/docker-ghcr.io-1f6f5c?logo=docker&logoColor=white" alt="Docker image"></a>
  <img src="https://img.shields.io/badge/platform-amd64%20%7C%20arm64-1f6f5c" alt="amd64 and arm64">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-1f6f5c" alt="AGPL-3.0"></a>
</p>

<p align="center">
  <b>English</b> · <a href="README.pl.md">Polski</a> ·
  <a href="https://github.com/gadziunet/easycopy/wiki">Documentation (Wiki)</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

---

**EasyCopy** makes copies of websites that you can browse offline – in the spirit of SiteSucker
or WebCopy, but with a few simple presets instead of dozens of options. A web panel, schedules,
versions and a safe archive server run together in **one Docker container**.

> **Version 1.0.0** – the first stable release. The Docker image is available as `latest`,
> `1.0.0` and `1.0`. The `edge` tag still follows the `main` branch for testing.

## Features

- **Copies that just open** – links are rewritten to relative ones while downloading, so a copy
  works from the built-in server, straight from disk (`index.html`) or from a USB stick.
- **Assets from other domains** (CSS, fonts, images, scripts from CDNs) are saved in `_ext/`.
  Subpages that weren't downloaded lead to a `_brak.html` page with the reason and an
  “Open the original” button.
- **Old encodings** (e.g. ISO-8859-2, Windows-1250) are converted to UTF-8.
- **Polite crawler** – a request rate per host, `robots.txt` and `Crawl-delay`. On signs of
  blocking (HTTP 429, 503 with `Retry-After`, a Cloudflare challenge page) it slows down or pauses.
  **It never tries to bypass protections.**
- **Web panel** – a new copy in a few clicks, a job queue, live progress and a readable log
  with a “Problems only” filter. Stop, retry or change the settings of any job.
- **Versions** – every copy is a new dated version. Older ones can be deleted automatically
  (by age or by count), and **Clean now** removes leftovers on the disk after a preview.
- **Schedule** – daily, weekly or monthly copies at a chosen time.
- **Notifications** – ntfy, Gotify, Pushover, Discord or a JSON webhook.
- **Safe archive server** – a separate port (separate origin), a `Content-Security-Policy: sandbox`
  header and JavaScript off by default.
- **English and Polish** – the panel, the archive server and the command line.
- **No npm dependencies** – only Docker, or Node.js 22.13 or newer.

## Quick start (Docker Compose)

```yaml
services:
  easycopy:
    image: ghcr.io/gadziunet/easycopy:latest
    container_name: easycopy
    restart: unless-stopped
    init: true
    ports:
      - "8080:8080"   # panel
      - "8081:8081"   # archives
    environment:
      - PUID=1000
      - PGID=1000
      - TZ=Europe/London
      # - EASYCOPY_LANG=en
      # - ARCHIVE_PASSWORD=change-this-password
    volumes:
      - ./data:/data
```

```bash
docker compose up -d
```

1. Open the panel: `http://<server-address>:8080/`, e.g. `http://192.168.1.10:8080/`.
2. Create the administrator account (the panel asks for it on the first visit).
3. Click **New copy**, enter an address and pick a speed.
4. Finished copies open on the archive server: `http://<server-address>:8081/`.

The panel and the archives use separate ports on purpose: archived pages are someone else's code,
and a separate port is a separate origin for the browser – a copy has no access to the panel session.
If you need just one port, set `ARCHIVE_PORT=0`; the archives are then served at
`/a/<name>/` in the panel (protect them with `ARCHIVE_PASSWORD`).

**Updating:**

```bash
docker compose pull
docker compose up -d
```

Your data stays in `./data`, and database changes are applied automatically on start.
To stay on one version, use a fixed tag, e.g. `ghcr.io/gadziunet/easycopy:1.0.0`.

**Unraid:** set `PUID=99` and `PGID=100`, and keep `/data` on the cache pool
(e.g. `/mnt/cache/appdata/easycopy`), not in `/mnt/user/…` – SQLite can get corrupted on network
shares and FUSE. Large archives can live on the array as a separate volume for `/data/archiwa`.
More in the [Unraid](https://github.com/gadziunet/easycopy/wiki/Unraid) wiki page.

## Command line

```bash
# someone else's site – slow and careful, without videos and archives
docker compose exec easycopy easycopy https://www.example.com/ --preset gentle --depth 2 --skip mp4,zip,iso

# your own site – fast, full copy, without robots.txt
docker compose exec easycopy easycopy https://www.example.com/ --preset fast --depth all --max-pages 0 --no-robots

# forgotten password – sets a new random one and signs out all devices
docker compose exec easycopy easycopy reset-password
```

Copies made from the command line show up in the panel right away.
All options: `easycopy --help`, `easycopy start --help` and `easycopy serve --help`.

| Preset | Requests per second (per host) | In parallel | For |
|--------|-------------------------------|-------------|-----|
| `gentle` | 0.5 | 1 | other people's sites, small servers |
| `normal` | 2 | 2 | the default |
| `fast` | 5 | 4 | your own sites |

**Depth** is the number of clicks from the start page: `0` – only the start page,
`1` – plus the pages it links to, and so on. Files needed to show a page (CSS, images, fonts)
don't count as a level.

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `PUID`, `PGID` | `1000` | owner of the saved files (Unraid: `99` and `100`) |
| `TZ` | `UTC` | time zone for the panel and the schedule |
| `EASYCOPY_LANG` | none | default language: `en` or `pl` (without it – the browser language) |
| `ARCHIVE_PASSWORD` | none | password for the archives (any username) |
| `ARCHIVE_BASE_URL` | `http://<panel host>:8081` | address of the archives in panel links (e.g. behind a reverse proxy) |
| `PANEL_PORT` | `8080` | panel port inside the container |
| `ARCHIVE_PORT` | `8081` | archive server port inside the container (`0` = one port, archives in the panel) |
| `HOST`, `ARCHIVE_HOST` | `0.0.0.0` | listen addresses of the panel and of `easycopy serve` |
| `DATA_DIR` | `/data` | panel database (SQLite) and settings |
| `ARCHIVE_DIR` | `/data/archiwa` | archive folder |
| `EASYCOPY_PROJECT_URL` | GitHub repository | “Source code” link and User-Agent address, for forks (AGPL) |

Behind a reverse proxy, use two addresses (one for the panel, one for the archives), e.g.
`easycopy.example.com` and `archive.example.com`, and set `ARCHIVE_BASE_URL`. Details:
[Installation](https://github.com/gadziunet/easycopy/wiki/Installation).

## Archive server

- `http://<server>:8081/` – list of copies,
- `http://<server>:8081/a/<name>/` – the latest version,
- `http://<server>:8081/a/<name>/<version>/` – a specific version, e.g. `/a/example-com/2026-11-04/`.

```
data/archiwa/
  example-com/
    2026-11-04/
      index.html
      css/style.css
      _ext/fonts.googleapis.com/…
      _brak.html
      manifest.json
    latest -> 2026-11-04
```

## Without Docker

```bash
git clone https://github.com/gadziunet/easycopy.git
cd easycopy
node src/cli.js start                       # panel (8080), archives (8081) and worker, data in ./data
node src/cli.js https://www.example.com/    # or just one copy into ./archiwa
```

## Development

```bash
npm test                    # tests use a local test site, no internet needed
docker build -t easycopy .
```

GitHub Actions build the `ghcr.io` image (amd64 and arm64): the `main` branch → `edge`,
a `v1.2.3` tag → `1.2.3`, `1.2` and `latest`. See [Development](https://github.com/gadziunet/easycopy/wiki/Development).

## How this project is made

EasyCopy is developed with the help of Claude (an AI assistant by Anthropic).
The author reviews and tests every change before it is published.

## Licence

[GNU AGPL-3.0](LICENSE). You can use, change and distribute EasyCopy, but if you make a changed
version available to others – also as a service over a network – you have to publish its source
code under the same licence.
