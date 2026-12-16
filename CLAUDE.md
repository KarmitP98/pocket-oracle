# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Pocket Oracle ("usage-panel"): turns an old Android phone into a context-aware
second screen for a Windows laptop. Shows Claude Code, Codex, and Antigravity usage,
laptop vitals, media, and volume. Windows-only, zero npm
dependencies.

## Front-end design — HARD GATE (read before ANY UI change)

**The UI has a single source of truth: [`DESIGN_GUIDE.md`](DESIGN_GUIDE.md), with a
live visual reference in [`design-showcase.html`](design-showcase.html). Every agent
— and every human — MUST obey it. This is a gate, not a suggestion.**

Before writing, editing, or generating ANY front-end code (anything touching
`public/` markup, CSS, or visual JS, or the showcase page), you MUST:

1. **Read `DESIGN_GUIDE.md` in full first.** Do not rely on memory or on this
   summary. If you have not read it this session, read it now.
2. **Reuse existing tokens and components only.** Use the documented colors
   (§3), type scale (§4), spacing/shape/elevation (§5), and the core components
   `.card` / `.num` / `.ring` / `.track` / `.toast` / glass buttons (§6). Do NOT
   hand-roll a new card shadow, a new number treatment, or a new ring.
3. **No new color, font, or unit may appear in the code unless it is already a
   token in the guide.** Sizing is `vmin` (px only for `1px` borders and `99px`
   pills). Font stack is system fonts only — never add a web font or CDN asset.
4. **A new metric reuses an accent family (§3.4) or adds a documented row to the
   guide FIRST, then uses it.** Inventing an undocumented accent hue is forbidden.
5. **Honor the project constraints (§2):** zero npm deps, no build step (plain
   `public/css` + `public/js` files, classic `<script src>`), portrait only, `?demo=1` must still render, and all
   motion must degrade under `prefers-reduced-motion`.
6. **If a token or pattern genuinely must change, update `DESIGN_GUIDE.md` AND
   `design-showcase.html` in the same change** so the guide, the showcase, and
   `public/` never drift apart.
7. **Run the §9 checklist in the guide** and satisfy every box before considering a
   front-end change done.

A change that introduces off-system colors, fonts, units, or bespoke components
without first updating the guide is incorrect and must be reworked — treat it the
same as a failing build.

## Commands

- Run server alone (laptop only, auto-restarts on source changes): `npm start` then open <http://localhost:8080>
- Full launch + phone link: `powershell -ExecutionPolicy Bypass -File start.ps1` (add `-Lan` to also serve the local network)
- Run launcher at sign-in: `powershell -ExecutionPolicy Bypass -File installers\install-autostart.ps1` (per-user logon Scheduled Task "Pocket Oracle", hidden, no admin; `-Uninstall` removes it)
- Preview UI with fake data, no server: open `public/index.html?demo=1&mode=dev` (or `media` / `idle`, plus `&provider=antigravity`)

No build, no lint, no test suite. Verify changes by eye in demo mode, or against
a live `node server.js`.

## Architecture

`ha/` holds optional Home Assistant YAML (rest sensors, controls, Laptop wall dashboard); see ha/README.md.

Three processes, data flows one direction toward the phone:

```
phone Chrome  --USB adb reverse-->  server.js (127.0.0.1:8080)  -->  api.anthropic.com
                                        |-- Codex App Server (local stdio)
                                        |-- scripts/ctx-helper.ps1 (persistent child)
                                        +-- git / battery / CPU / mem / transcript scan (local)
```

- **server.js** — entry point only; calls `src/app.js`. Zero-dep Node HTTP server (run with Node watch mode via `npm start` or `start.ps1`),
  binds `127.0.0.1` by default (`LAN=1` / `HOST` opts in to the local network, see `docs/API.md`). Polls the usage APIs, serves `public/` and JSON endpoints.
  State lives in the module that owns it (module-level objects, read by others via
  getters), not a store. `src/` layout, one job per file:
  - `config.js` (env + paths), `app.js` (listen + loops), `router.js` (route table, `/api/v1` prefix +
    discovery, auth seam, `local`/`X-Panel` gates, CORS, 405/404), `auth.js` (`authorize()`; only `AUTH_MODE=none` today),
    `events.js` (SSE hub: topics, dedupe, keepalive), `http-util.js`, `eta.js`, `transcripts.js` (shared JSONL tail/walk)
  - `routes/` — `actions`, `asks`, `antigravity`, `claude`, `status` (GET JSON + topic registration), `stream` (`/stream`), `static`
    (fixed allowlist of `public/` files, built at startup; no path joining of request input)
  - `providers/` — `claude` (OAuth usage poll), `codex` + `codex-client` (App Server),
    `antigravity` (agy poll + hook ingestion)
  - `activity/` — `claude`, `antigravity` transcript scans, shared `tally`
  - `asks/` — `validate` (whitelists), `queue` (held hook requests)
  - `commit/easy-commit.js`, `system/` — `helper` (ctx-helper child, volume, devices),
    `git`, `laptop`, `skills` (per-AI SKILL.md scanner), `workspace` (active git repo
    resolution), `actions` (fixed laptop commands)
- **public/** — the UI (plain HTML/CSS/JS, no framework, no build, ES5-style).
  Portrait only. Screens: Dev / Media / Idle / Commit / Question (plus full-screen
  Details and per-AI Skills modals), chosen by `decideMode()` (`js/mode.js`) from `/context`. `index.html` is markup + ordered
  `<link>`/`<script src>`; `css/` one file per screen/concern (link order = cascade
  order); `js/` files only declare state and functions, `main.js` (loaded last) wires
  the DOM and starts polling. `demo.js` loads first and stubs `fetch` for `?demo=1`.
- **scripts/ctx-helper.ps1** — long-running PowerShell child spawned by `startHelper()`.
  Emits foreground events (app name, active window title, usage provider, lock state, idle seconds)
  and periodic metric snapshots (media session, volume, active microphone state, audio devices).
  Checks fixed Windows Terminal tags locally. Also applies volume/seek/device commands the server
  drops in `.vol-cmd.json`. Auto-restarts if it dies.
- **scripts/mediakey.ps1** — one-shot: presses play/pause/next/prev.
- **scripts/open-agent-tab.ps1** — opens a dedicated Claude, Codex, or Antigravity tab in Windows Terminal with a fixed tag.
- **start.ps1** — launcher. Starts server FIRST (so panel works even if adb
  hangs/missing), then keeps the phone link alive: re-applies `adb reverse` every
  10s, redoes portrait + stay-awake + Chrome open on each reconnect.

### Server endpoints

- `GET /` — serves `public/index.html`; `GET /css/*`, `/js/*` — its assets
- `GET /__reload` — local server-instance event stream used by served pages to reload after watch restarts
- `GET /data` — legacy top-level Claude fields plus separate usage snapshots in `providers: { claude, codex, antigravity }`
- `GET /data?provider=codex` — Codex quota windows, details, ETA, state, stale flag
- `GET /context` — foreground app, `windowTitle`, `devProvider`, `recentProvider`, locked, idle, media, vol, `mic`, `micMuted`, `devices`, git (`git` + `gitByProvider`), `commit`, `ask`, `askWaiting`
- `GET /api/v1` — discovery: route table (`panel`/`local` flags) and stream topics. Every route below is also served under `/api/v1`
- `GET /api/v1/stream?topics=context,usage,asks,laptop` — named-event SSE stream for any client (full API: `docs/API.md`)
- `GET /context-events` — the phone's original SSE stream (unnamed `data:` `/context` snapshots)
- `GET /skills` — installed skills per AI provider (`antigravity`, `codex`, `claude`)
- `GET /laptop` — CPU / mem / uptime / battery (on demand)
- `POST /open-taskmgr`, `POST /volume`, `POST /media`, `POST /seek`, `POST /device`, `POST /relogin` — actions
  (`/relogin` opens a laptop terminal running `claude auth login`; surfaced in the
  UI only when state is `relogin`)
- `POST /run-skill`, `POST /commit-close` — launch `/easy-commit` in the resolved workspace using the matching CLI (`claude`, `codex`, or `agy`) and close its terminal window
- `POST /agy-status`, `POST /agy-activity` — Antigravity telemetry ingestion
  (gated on `X-Panel: 1`, called by `hooks/agy-status-hook.js` and `hooks/agy-activity-hook.js`)
- `POST /question` + `POST /permission` (both held open), `POST /answer`,
  `POST /decide`, `POST /question-clear` — ask sync for Claude, Codex and Antigravity, see below. `/context`
  carries the oldest pending `ask` (`kind` question|permission, `provider` claude|codex|antigravity) and `askWaiting`.

### Key data pipelines

- **Ask sync** (`hooks/question-hook.js`, `hooks/codex-ask-hook.js`, `hooks/agy-ask-hook.js`, `src/asks/queue.js`): GLOBAL Claude Code hooks
  (installed by `node installers/install-question-hook.js` into `~/.claude/settings.json`)
  mirror Claude's asks, from any repo/terminal/IDE/desktop app, to the phone's
  top-priority takeover screen. FIFO queue (cap 8, oldest first, "n waiting"); a
  hook POSTs and the server HOLDS the request open until the phone answers.
  - *Questions* (`AskUserQuestion`, PreToolUse `pre`): phone tap -> `/answer` -> hook
    prints `permissionDecision:allow` + `updatedInput.answers`. PostToolUse `post` ->
    `/question-clear` when the laptop answered first. In a terminal `claude` the
    laptop card is hidden while the hook runs (the desktop app keeps showing it).
  - *Permissions* (PermissionRequest `perm`, matcher `*`): phone tap -> `/decide`
    (option INDEX) -> hook prints `decision.behavior`. The phone shows the laptop
    dialog's options word for word: Claude Code gives hooks no labels, so `buildOptions`
    rebuilds them from `permission_suggestions` with the terminal UI's wording ("Yes",
    one "Yes, and ..." per suggestion, "No"). A suggestion option is applied exactly
    as offered (same destination, so "don't ask again" persists to settings and
    "switch to X mode" changes mode, same as clicking it on the laptop). Desktop/VS Code
    word some options differently; only the terminal wording is mirrored. The laptop
    dialog stays visible alongside. Claude Code does NOT kill the hook when the laptop
    answers first, so `perm` tails the session transcript (`transcript_path`) for the
    tool's `tool_result` and hangs up, which drops the item from the phone. The event
    has no `tool_use_id`, so the hook mints its own id. ExitPlanMode/AskUserQuestion
    are ignored by `perm`.
  - Hooks FAIL OPEN on any error and give the phone 90s (`QUESTION_PHONE_WAIT_S`), then
    the normal laptop UI is all that's left. Orphaned hooks (claude killed mid-wait)
    linger until that window ends. The hook path is absolute, so re-run the installer
    if the checkout moves.
  - *Codex and Antigravity* use the same queue, endpoints and phone screen; each hook sends
    `provider`, which only changes the wording ("Codex asks", "Allow Antigravity to use ...").
    Shared plumbing lives in `hooks/ask-client.js`. Neither AI lets a hook inject a tool
    result, so a phone ANSWER to a question is returned as a PreToolUse DENY whose reason
    carries the user's choices (the model reads it in place of the tool result).
    Unlike Claude Code, both HIDE their own laptop prompt while a hook runs, so `src/routes/asks.js`
    only holds their asks while the user is AWAY (locked, or idle >= 120s, the phone's Idle rule).
    At the laptop it answers 204 at once and the native CLI/IDE prompt shows; held asks are
    released (204) the moment the user comes back. Unknown state (helper down) holds as before.
    - Codex (`hooks/codex-ask-hook.js`, `node installers/install-codex-ask-hook.js` into
      `~/.codex/hooks.json`; run `/hooks` in Codex once to trust them): `pre`/`post` on
      `request_user_input`, `perm` on PermissionRequest. Codex accepts only allow/deny
      there (`updatedPermissions` fails closed), so the phone offers just Yes / No.
    - Antigravity (`hooks/agy-ask-hook.js`, PreToolUse group `pocket-oracle-ask` added by
      `install-agy-hooks.js` to `~/.gemini/config/hooks.json`): `ask_question` (its
      `args.questions` is a JSON string; the answer goes back as `A1: <label>`) and
      `run_command`. Antigravity has no permission event, so EVERY `run_command` waits for
      the phone; Yes = `auto_approve` (still honors user deny rules), No = `deny`, anything
      else = `allow` (Antigravity's normal policy / laptop prompt). Always prints a decision.
- **Claude statusLine push** (`hooks/claude-status-hook.js`, `installers/install-claude-statusline.js`, `src/routes/claude.js`):
  Claude Code passes `rate_limits.five_hour/seven_day` (`used_percentage`, `resets_at`) to every statusLine command. The installer wraps
  the user's existing statusLine command (kept as base64 in the wrapper's args; `--uninstall` restores it) so the wrapper POSTs those
  numbers to `/claude-status`, then runs the original unchanged. While a push is under 15 min old the API poll below is skipped;
  it remains the fallback (Claude idle / not wrapped) and the only source of `breakdown`/`models`.
- **Usage** (`src/providers/claude.js` `poll`): GETs undocumented `/api/oauth/usage` with the Claude Code
  OAuth token. Token comes from `CLAUDE_CODE_OAUTH_TOKEN` env or
  `~/.claude/.credentials.json` (`claudeAiOauth.accessToken`). Never refreshes,
  never logs the token. On 401/403 → `relogin`; on 429 → exponential backoff
  (honours Retry-After, cap 5 min); last good reading persists to
  `.last-usage.json` and shows as `stale` on restart until a fresh poll.
- **Codex usage** (`src/providers/codex-client.js`, `codex.js`): starts `codex app-server` over stdio using the existing
  Codex sign-in. Reads `account/rateLimits/read`, matches window lengths, and keeps a separate
  in-memory cache and ETA history. Dev selects the provider from focus. Media and Idle use Claude.
- **Activity** (`src/activity/claude.js`, shared `tally.js` + `transcripts.js` `tailLines`): incrementally tails every recent
  `*.jsonl` under `~/.claude/projects`, tracking file position per file. Dedupes
  streamed assistant messages by message id, keeping the fullest `output_tokens`
  snapshot. Aggregates today/week token + message tallies per model.
- **Antigravity usage & activity** (`src/providers/antigravity.js`, `src/activity/antigravity.js`,
  `hooks/agy-status-hook.js`, `hooks/agy-activity-hook.js`, `installers/install-agy-hooks.js`): uses documented Antigravity
  surfaces only (never reads OS keyrings or undocumented Google endpoints).
  - *Quota polling* (`pollAgy`): runs `agy usage --json` (Antigravity CLI v1.5.22+,
    zero tokens consumed, no conversation started) every `POLL_MS` (120s), parses
    `command.data.groups[].buckets[]`, converts `remaining_fraction` to `% used`,
    updates its ETA history, and persists last good reading to `.last-agy-usage.json`.
  - *CLI statusLine push* (`POST /agy-status`): optional `agy` CLI `statusLine`
    hook (installed in `~/.gemini/antigravity-cli/settings.json` with
    `stack_with_default: true`) pushes real-time `quota`, `context_window`,
    `model`, `plan_tier`, and `cost` while using `agy` CLI.
  - *Workspace & turns* (`POST /agy-activity`): global `~/.gemini/config/hooks.json`
    (`SessionStart`, `PostInvocation`, `Stop`) reports `cwd` and `modelName`
    across Antigravity App 2.0, CLI, and IDE.
  - *Local transcripts* (`scanAgyActivity`): incrementally tails documented
    `transcript.jsonl` files under `~/.gemini/antigravity{,-cli,-ide}/brain/*/.system_generated/logs/`
    (`PLANNER_RESPONSE` entries) for today/week token + message tallies.
- **ETA** (`src/eta.js`): linear slope of utilization over recent samples in
  each provider's own history, scoped to the current reset window; returns safe / hit / unknown.

## Conventions and constraints

- **Keep zero npm dependencies.** Node stdlib only.
- **Windows-only by design** — foreground app, idle, media, volume, battery all
  use Windows APIs via PowerShell. Don't assume cross-platform.
- **Security model is deliberate, preserve it:** server binds loopback by default
  (phone reaches it via `adb reverse`). LAN mode (`LAN=1`, `start.ps1 -Lan`) is opt-in and currently has NO auth
  (`AUTH_MODE=none`): LAN devices can read everything and call every non-`local` POST, including `/answer` and
  `/decide`. Auth goes in `src/auth.js` only (one `authorize()` call per request in the router). Hook ingestion
  routes (`/question`, `/permission`, `/question-clear`, `/claude-status`, `/agy-status`, `/agy-activity`) are
  flagged `local: true` and refuse non-loopback callers in every mode. POST actions are a fixed whitelist
  (taskmgr, media keys, seek, volume 0-100/up/down/mute, audio device mute/select) each gated on an `X-Panel: 1`
  header so other browser sites can't trigger them; volume/media/device inputs are
  strictly validated server-side. `/relogin` runs a fixed `claude auth login`
  command with no phone-supplied input. The helper sends only the active window title
  (capped to 160 chars, for the Idle status card) and never sends process paths.
  `/answer` only accepts labels Claude itself offered (no free text from the phone);
  `/decide` only accepts the index of an option the hook offered. The phone can only ever answer a request that a laptop hook raised.
- **No build step.** `public/` is served verbatim from a fixed allowlist; plain
  `<link>`/`<script src>` (no ES modules) so demo mode (`?demo=1`) keeps working
  without a server, including from `file://`. One concern per file, server and UI alike.
- Moving `hooks/` changes the absolute hook paths: re-run all four installers (`install-question-hook.js`, `install-codex-ask-hook.js`, `install-agy-hooks.js`, `install-claude-statusline.js`) afterwards.
- Runtime files `.last-usage.json`, `.last-agy-usage.json`, and `.vol-cmd.json` are gitignored state, not
  config. `mockups/` is old landscape design exploration, also gitignored.

## Configuration

Env vars: `PORT` (8080), `POLL_MS` (120000), `CODEX_EXE` (`codex.exe`), `CLAUDE_DIR` (`~/.claude`), `CODEX_DIR` (`~/.codex`), `AGENTS_DIR` (`~/.agents`), `AGY_BIN` (`agy`), `GEMINI_DIR` (`~/.gemini`),
`USAGE_API_URL` (stub for testing), `CLAUDE_CODE_OAUTH_TOKEN` (overrides creds file),
`HOST` (`127.0.0.1`; `LAN=1` means `0.0.0.0`), `AUTH_MODE` (`none`), `CORS_ORIGIN` (`*` in LAN mode, off on loopback).
