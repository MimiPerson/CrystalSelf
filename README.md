# CrystalSelf

> **Note:** This README is AI-generated because the author could not be asked to write one.

CrystalSelf is a **Firefox extension** that routes Twitch chat through a **local bridge server** on your machine. The bridge uses [Twurple](https://github.com/twurple/twurple) (`@twurple/chat`, `@twurple/auth`) to connect to Twitch IRC, persists messages in **SQLite** (`better-sqlite3`), and exposes **HTTP** plus **WebSocket** APIs so the extension and a small **Vite/React** web UI (under `server/frontend`, built into `server/public`) can talk to the same chat session.

## Requirements

- **Node.js** (for builds, the bridge, and dev tooling)
- **Python 3** (only for `npm run pack:xpi`, which zips `dist/` into `crystalself.xpi`)
- **Firefox** ≥ 140 (see `manifest.json` `strict_min_version`)

Native module: `better-sqlite3` must compile on your platform; use a Node version compatible with the package if install fails.

## Install

From the repository root:

```bash
npm install
```

## Bridge server

Runs on **127.0.0.1** by default.

```bash
npm run server
```

| Environment variable | Purpose |
| --- | --- |
| `CRYSTALSELF_PORT` | HTTP/WebSocket port (default **3847**) |
| `CRYSTALSELF_DATA` | Directory for `chat.sqlite` and `credentials.json` (default `./data`) |
| `CRYSTALSELF_BRIDGE_TOKEN` | If set, WebSocket clients must pass this token (query `?token=` or header `x-bridge-token`) |
| `CRYSTALSELF_TWITCH_USER` | Twitch username (optional auto-connect with OAuth) |
| `CRYSTALSELF_TWITCH_OAUTH` | OAuth token for that user (optional auto-connect) |

If credentials are saved (via the extension or env on first run), the bridge can reconnect using `data/credentials.json`.

**PM2** (optional): `npm run pm2:start` uses `ecosystem.config.cjs`; see comments in that file for env and logs.

## Web dashboard (Vite)

```bash
npm run frontend:dev    # dev server
npm run frontend:build  # production build → server/public (run before relying on static assets)
```

The bridge serves static files from `server/public` and falls back to `index.html` for SPA-style routes.

Useful HTTP endpoints include `/api/health`, `/api/state`, `/api/channels`, and `/api/messages` (see `server/index.ts` for query parameters).

## Firefox extension

Build webpack output into `dist/`:

```bash
npm run build
```

Watch mode:

```bash
npm run dev
```

Pack an **`.xpi`** for installation (requires `dist/` from `npm run build`):

```bash
npm run pack:xpi
```

Load the XPI in Firefox (`about:debugging` → This Firefox → Load Temporary Add-on) or install from file as you prefer.

The extension expects the bridge at **127.0.0.1** (see `manifest.json` `host_permissions` and CSP for the default port).

## Repository layout (short)

| Path | Role |
| --- | --- |
| `src/` | Extension source (popup, background, content scripts) |
| `webpack.config.js` | Bundles extension → `dist/` |
| `server/` | Bridge (`index.ts`), chat service, SQLite store, React/Vite frontend |
| `manifest.json` | WebExtension manifest (copied/built into `dist/`) |

## License

Not specified in this README; check the repository for a `LICENSE` if one is added.
