# Pocket Oracle HTTP API

The server that drives the phone panel is also a small local API. Any device can read the same data
(one-shot `GET` or a live Server-Sent Events stream) and trigger the same actions.

## Turning on LAN access

By default the server listens on `127.0.0.1` only (the phone reaches it through `adb reverse`).
To serve the local network:

```powershell
powershell -ExecutionPolicy Bypass -File start.ps1 -Lan
```

or set `LAN=1` (same as `HOST=0.0.0.0`) before `npm start`. On start the server prints the LAN URLs.
Windows Firewall asks once whether to allow `node` on private networks.

> **No auth yet.** With `AUTH_MODE=none` (the only mode today) any device on the network can read your
> usage, window titles and git state, change volume, and **answer AI questions and permission prompts**.
> Use LAN mode only on a network you trust. The auth seam is `src/auth.js` (see "Auth" below).

## Base URL and discovery

Every endpoint is available under `/api/v1` (the unprefixed paths the phone UI uses still work).

`GET /api/v1` returns the live route table:

```json
{ "name": "pocket-oracle", "version": "1.0.0", "instance": "1234-1700000000000", "auth": "none", "base": "/api/v1",
  "endpoints": [ { "method": "GET", "path": "/api/v1/context", "panel": false, "local": false }, ... ],
  "stream": { "path": "/api/v1/stream", "topics": ["context", "usage", "laptop", "asks"] } }
```

- `panel: true` - send header `X-Panel: 1` (a CSRF guard for browser pages; scripts just add it).
- `local: true` - loopback callers only (local AI hooks). Returns 403 from other devices.

## Reading data

| Method | Path | Returns |
| --- | --- | --- |
| GET | `/api/v1/data` | Claude usage (legacy top-level fields) + `providers: { claude, codex, antigravity }` |
| GET | `/api/v1/data?provider=codex` | Codex usage only |
| GET | `/api/v1/context` | Foreground app, window title, media, volume, mic/cam, audio devices, git, commit status, pending ask |
| GET | `/api/v1/laptop` | CPU %, memory, uptime, battery |
| GET | `/api/v1/skills` | Installed skills per AI |

## Streaming

`GET /api/v1/stream?topics=context,usage,asks,laptop` (omit `topics` for all of them).

Each message is a named SSE event whose `data` is that topic's full JSON snapshot (same shape as the
matching GET). Every subscribed topic is sent once on connect, then again whenever it changes
(unchanged snapshots are not re-sent). A `: keepalive` comment arrives every 25 s.

| Topic | Same shape as | Pushed when |
| --- | --- | --- |
| `context` | `GET /context` | Foreground/media/volume/device change, git refresh, ask queue change |
| `usage` | `GET /data` | After each provider poll and each Claude/Antigravity statusLine push |
| `asks` | `{ ask, askWaiting }` | An ask is raised, answered, cleared or expires |
| `laptop` | `GET /laptop` | Every 5 s, only while someone subscribes to it |

`GET /context-events` remains the phone's original stream (unnamed `data:` events, context only).

```js
const es = new EventSource('http://192.168.1.20:8080/api/v1/stream?topics=usage,asks');
es.addEventListener('usage', (e) => console.log(JSON.parse(e.data).providers));
es.addEventListener('asks', (e) => console.log(JSON.parse(e.data).ask));
```

```powershell
curl.exe -N "http://192.168.1.20:8080/api/v1/stream?topics=context"
```

## Actions (POST, all need `X-Panel: 1`, JSON body)

| Path | Body |
| --- | --- |
| `/api/v1/volume` | `{ "action": "set", "level": 0-100 }` or `{ "action": "up" \| "down" \| "mute" }` |
| `/api/v1/media` | `{ "action": "playpause" \| "next" \| "prev" }` |
| `/api/v1/seek` | `{ "pos": <seconds> }` |
| `/api/v1/device` | `{ "kind": "mic" \| "cam", "action": "toggle" }` or `{ "kind": "out" \| "in", "id": "<id from context.devices>" }` |
| `/api/v1/open-taskmgr`, `/api/v1/relogin`, `/api/v1/commit-close` | none |
| `/api/v1/close-window` | `{ "app", "windowId" }` from the current `context` |
| `/api/v1/run-skill` | `{ "action", "provider" }` |
| `/api/v1/answer` | `{ "id", "answers": { "<question>": "<offered label>" } }` |
| `/api/v1/decide` | `{ "id", "option": <index of an offered option> }` |

Inputs are validated exactly as for the phone: `/answer` accepts only labels the AI offered, `/decide`
only an offered option index. Responses: `204` ok, `400` bad input, `403` missing header / not allowed,
`409` stale ask.

```powershell
curl.exe -X POST -H "X-Panel: 1" -H "Content-Type: application/json" -d '{\"action\":\"playpause\"}' http://192.168.1.20:8080/api/v1/media
```

Hook ingestion (`/question`, `/permission`, `/question-clear`, `/claude-status`, `/agy-status`,
`/agy-activity`) is `local`: only AI hooks on the laptop can raise asks or push telemetry.

## CORS

In LAN mode responses carry `Access-Control-Allow-Origin: *` (override with `CORS_ORIGIN`) and `OPTIONS`
preflights get `204`, so a web page on another device can call the API. In loopback mode no CORS headers
are sent (unchanged behaviour).

## Auth (planned)

`src/auth.js` exports `authorize(req, route, query)`, called once per request before any route runs.
`AUTH_MODE=none` allows everything. A future `token` mode would check `Authorization: Bearer <token>`
(or `?token=` for `EventSource`, which cannot set headers) and return 401 otherwise; no route code changes.

## Home Assistant

An optional Home Assistant package and wall dashboard live in `ha/`; see [`ha/README.md`](../ha/README.md).
It polls three endpoints from this API, so LAN mode (or `127.0.0.1` for a same-machine HA) must be reachable:

- `GET /api/v1/data` every 60 s (usage for Claude, Codex, Antigravity)
- `GET /api/v1/laptop` every 30 s (CPU, memory, battery, uptime)
- `GET /api/v1/context` every 15 s (app, media, volume, git, asks)

The HA controls call `POST /api/v1/volume` and `POST /api/v1/media` with `X-Panel: 1`.
