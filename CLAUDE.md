# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Pocket Oracle ("usage-panel"): turns an old Android phone into a context-aware
second screen for a Windows laptop. Shows Claude Code usage (5-hour + weekly
rings), laptop vitals, now-playing media and volume. Windows-only, zero npm
dependencies.

## Commands

- Run server alone (laptop only): `node server.js` then open <http://localhost:8080>
- Full launch + phone link: `powershell -ExecutionPolicy Bypass -File start.ps1`
- Preview UI with fake data, no server: open `index.html?demo=1&mode=dev` (or `media` / `idle`)

No build, no lint, no test suite. Verify changes by eye in demo mode, or against
a live `node server.js`.

## Architecture

Three processes, data flows one direction toward the phone:

```
phone Chrome  --USB adb reverse-->  server.js (127.0.0.1:8080)  --60s-->  api.anthropic.com
                                        |-- ctx-helper.ps1 (persistent child)
                                        +-- git / battery / CPU / mem / transcript scan (local)
```

- **server.js** — zero-dep Node HTTP server, binds `127.0.0.1` only. Polls the
  usage API, serves `index.html` and JSON endpoints. State lives in module-level
  objects (`cache`, `activity`, `ctx`, `hist`), not a store.
- **index.html** — the entire UI in one file (plain HTML/CSS/JS, no framework,
  ES5-style). Portrait only. Three screens: Dev / Media / Idle, chosen by
  `decideMode()` from `/context`. ~625 lines.
- **ctx-helper.ps1** — long-running PowerShell child spawned by `startHelper()`.
  Emits one JSON line/sec (foreground app NAME only — never window titles — idle
  seconds, media session, volume). Also applies volume commands the server drops
  in `.vol-cmd.json`. Auto-restarts if it dies.
- **mediakey.ps1** — one-shot: presses play/pause/next/prev.
- **start.ps1** — launcher. Starts server FIRST (so panel works even if adb
  hangs/missing), then keeps the phone link alive: re-applies `adb reverse` every
  10s, redoes portrait + stay-awake + Chrome open on each reconnect.

### Server endpoints

- `GET /` — serves index.html
- `GET /data` — usage rings, resets, breakdown, per-model, activity, eta, state, stale flag
- `GET /context` — foreground app, locked, idle, media, vol, git branch/dirty
- `GET /laptop` — CPU / mem / uptime / battery (on demand)
- `POST /open-taskmgr`, `POST /volume`, `POST /media`, `POST /relogin` — actions
  (`/relogin` opens a laptop terminal running `claude auth login`; surfaced in the
  UI only when state is `relogin`)
- `POST /question` (held open), `POST /answer`, `POST /question-clear` — Claude
  question sync, see below. `/context` carries the pending `question`.

### Key data pipelines

- **Question sync** (`question-hook.js`, `pendingQ`): a GLOBAL Claude Code hook
  (installed by `node install-question-hook.js` into `~/.claude/settings.json`)
  mirrors every `AskUserQuestion` card, from any repo/terminal/IDE/desktop app, to
  the phone's top-priority "Claude asks" screen. PreToolUse POSTs `/question` and
  holds it open; the phone's tap hits `/answer`; the hook prints
  `permissionDecision:allow` + `updatedInput.answers` so Claude proceeds. PostToolUse
  calls `/question-clear` when the laptop answered first. Multiple-choice only (free
  text and permission dialogs aren't injectable). Hook FAILS OPEN on any error and
  gives the phone 90s (`QUESTION_PHONE_WAIT_S`) because in a terminal `claude` the
  laptop card is hidden while the hook runs; the desktop app keeps showing it. One
  pending question at a time (a second gets 409 and shows on the laptop). The hook
  path is absolute, so re-run the installer if the checkout moves.
- **Usage** (`poll`): GETs undocumented `/api/oauth/usage` with the Claude Code
  OAuth token. Token comes from `CLAUDE_CODE_OAUTH_TOKEN` env or
  `~/.claude/.credentials.json` (`claudeAiOauth.accessToken`). Never refreshes,
  never logs the token. On 401/403 → `relogin`; on 429 → exponential backoff
  (honours Retry-After, cap 5 min); last good reading persists to
  `.last-usage.json` and shows as `stale` on restart until a fresh poll.
- **Activity** (`scanActivity` / `readNew`): incrementally tails every recent
  `*.jsonl` under `~/.claude/projects`, tracking file position per file. Dedupes
  streamed assistant messages by message id, keeping the fullest `output_tokens`
  snapshot. Aggregates today/week token + message tallies per model.
- **ETA** (`computeEta`): linear slope of utilization over recent samples in
  `hist`, scoped to the current reset window; returns safe / hit / unknown.

## Conventions and constraints

- **Keep zero npm dependencies.** Node stdlib only.
- **Windows-only by design** — foreground app, idle, media, volume, battery all
  use Windows APIs via PowerShell. Don't assume cross-platform.
- **Security model is deliberate, preserve it:** server binds loopback only
  (phone reaches it via `adb reverse`); POST actions are a fixed whitelist
  (taskmgr, media keys, volume 0-100/up/down/mute) each gated on an `X-Panel: 1`
  header so other browser sites can't trigger them; volume/media inputs are
  strictly validated server-side. `/relogin` runs a fixed `claude auth login`
  command with no phone-supplied input. ctx-helper reads app name only, never titles.
  `/answer` only accepts labels Claude itself offered (no free text from the phone).
- **index.html stays one self-contained file** served verbatim; demo mode
  (`?demo=1`) must keep working without a server.
- Runtime files `.last-usage.json` and `.vol-cmd.json` are gitignored state, not
  config. `mockups/` is old landscape design exploration, also gitignored.

## Configuration

Env vars: `PORT` (8080), `POLL_MS` (120000), `CLAUDE_DIR` (`~/.claude`),
`USAGE_API_URL` (stub for testing), `CLAUDE_CODE_OAUTH_TOKEN` (overrides creds file).
