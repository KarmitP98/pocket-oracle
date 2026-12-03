# Pocket Oracle

Turn an old Android phone into a **context-aware second screen** for your Windows laptop.
The phone sits in portrait, plugged in over USB, and shows what matters right now:

| Screen | When it appears | What it shows |
|---|---|---|
| **Dev** (default) | any normal app in front | Claude Code, Codex, or Antigravity usage, reset times, pace, and laptop vitals. Tap the provider pill to pin a provider. |
| **Media** | a music app, or a browser that is playing something (YouTube...) | track, artist, progress, **play / pause / next / previous**, **volume slider + mute**, usage numbers |
| **Idle** | 2 minutes without input, or the screen is locked | a big clock and the two usage rings |

Tap a usage card for details (per-model limits, token activity), tap the clock to pin or release a screen,
tap CPU or Memory to open Task Manager on the laptop. When the token has expired, tap the "re-login Claude Code" prompt to open a terminal on the laptop running `claude auth login`.

<p align="center">
  <img src="docs/dev.png" width="30%" alt="Dev screen: usage rings and laptop vitals">
  <img src="docs/media.png" width="30%" alt="Media screen: now playing, controls, volume">
  <img src="docs/idle.png" width="30%" alt="Idle screen: big clock and usage rings">
</p>

Preview with `public/index.html?demo=1&mode=dev` in a browser. Add `&provider=codex` or `&provider=antigravity` to try each provider with sample data.

> **Heads up**
> - Claude usage comes from an **undocumented** Anthropic endpoint (`/api/oauth/usage`). It can change or disappear, and it
>   rate-limits (HTTP 429); the panel backs off and shows the last reading as "stale".
> - Antigravity usage uses **documented interfaces only**: `server.js` polls `agy usage --json` (Antigravity CLI v1.5.22+, zero tokens consumed) every `POLL_MS`, supplemented by local `transcript.jsonl` scanning and optional `statusLine` + global `hooks.json` for instant updates and project/git tracking across Antigravity App, CLI, and IDE. Last readings persist in `.last-agy-usage.json`.
> - Windows only (foreground app, idle time, media session, volume and battery use Windows APIs).
> - Not affiliated with Anthropic or Google.

## Requirements

- Windows 10/11, **Node.js 18.15+**
- An Android phone with Chrome, a USB cable, and [Android Platform Tools](https://developer.android.com/tools/releases/platform-tools) (`adb`) on your `PATH`
- Claude Code logged in on the laptop (`claude auth login`) so a token exists in `%USERPROFILE%\.claude\.credentials.json`

## Setup

1. On the phone: enable **Developer options**, then **USB debugging** and **Stay awake**. Keep brightness low.
2. Plug the phone into the laptop and accept the "Allow USB debugging" prompt. `adb devices` should list it as `device`.
3. Clone this repo.
4. Run the server on its own with `npm start`, then open <http://localhost:8080> on the laptop. Node watches `server.js`, `src/`, and `public/`; saving a change restarts the local server and reloads open panel pages automatically.
5. Optional, enable Antigravity hooks (live `agy` quota + App/CLI/IDE project/git sync, plus Antigravity questions and command approvals on the phone): run `node installers/install-agy-hooks.js` (remove later with `node installers/install-agy-hooks.js --uninstall`). To answer Claude questions and permission prompts from the phone, run `node installers/install-question-hook.js`; for Codex, run `node installers/install-codex-ask-hook.js`, then run `/hooks` in Codex once to trust the new hooks. Every installer takes `--uninstall`. Re-run all installers if you move the checkout.
6. Run `powershell -ExecutionPolicy Bypass -File start.ps1`. It starts the server, forwards the port over USB,
   locks the phone to portrait and opens the page in Chrome on the phone. Tap the screen once for fullscreen.
7. Optional, run at login: `powershell -ExecutionPolicy Bypass -File installers\install-autostart.ps1` registers a per-user logon Scheduled Task that runs `start.ps1` hidden right after sign-in (remove with `-Uninstall`; re-run if you move the checkout).

`start.ps1` starts the watched server first, so the panel works on the laptop even if `adb` is missing or hangs. It re-applies the
USB port forward every 10 seconds and redoes the phone setup whenever the phone reconnects. Connected panel pages reload after each watched change.

## Codex usage

Install a Windows Codex CLI with `codex.exe` on PATH, or set `CODEX_EXE` to the full executable path before starting the panel. Run `codex login` and sign in with ChatGPT. The panel uses that sign-in through the local Codex App Server.

Dev shows Codex when its desktop window or a tagged Codex terminal tab has focus. Claude and Antigravity also follow focus. Tap the provider pill to override automatic selection. Media and Idle show Claude Code usage.

For terminal sessions, run the launcher from the project you want to open. Use the full script path when running it outside the panel repo.

```powershell
.\scripts\open-agent-tab.ps1 codex
.\scripts\open-agent-tab.ps1 claude
.\scripts\open-agent-tab.ps1 antigravity
```

Windows Terminal needs `showTerminalTitleInTitlebar` enabled. It is on by default. The launcher creates a dedicated tab with a fixed title so switching tabs switches the Dev provider.

## How it works

```
phone (Chrome)  <-- USB / adb reverse -->  server.js (127.0.0.1:8080)  -->  api.anthropic.com
                                               |
                                               +-- Codex App Server over local stdio
                                               +-- Antigravity CLI and local hooks
                                               +-- scripts/ctx-helper.ps1  foreground app, idle time, now playing, volume
                                               +-- git, battery, CPU, memory, transcript token stats (local files)
```

- `server.js` - entry point; starts `src/app.js`. Zero-dependency Node server. `npm start` and `start.ps1` use Node watch mode for `server.js`, `src/`, and `public/`. Served panel pages use a local event stream to detect restarts and reload automatically. Polls usage every 120 s by default, caches the last Claude and Antigravity readings on disk, serves the page and a small JSON API.
- `src/` - server modules, one job each: `config.js`, `router.js`, `routes/` (HTTP endpoints), `providers/` (Claude, Codex, Antigravity usage), `activity/` (transcript token stats), `asks/` (phone question / permission queue), `commit/` (Easy Commit runs), `system/` (helper, git, laptop vitals, fixed actions).
- `public/` - the UI (portrait only, plain HTML / CSS / JS, no build). `index.html` holds the markup; `css/` and `js/` hold one file per screen or concern, loaded in order.
- `hooks/` and `installers/` - optional Claude ask sync and Antigravity telemetry hooks, and the scripts that install them.
- `scripts/ctx-helper.ps1` - persistent PowerShell helper. Reads foreground app, idle time, media, and volume. It checks Windows Terminal titles locally against fixed tags and sends the provider ID.
- `scripts/mediakey.ps1` - presses play / pause / next / previous. `scripts/open-agent-tab.ps1` opens tagged agent tabs.
- `start.ps1` - launcher and phone-link keeper.
- `docs/` - screenshots used in this README (rendered from demo mode).

## Security notes

- The server binds to `127.0.0.1` only; the phone reaches it through `adb reverse`, nothing is exposed to your network.
- Your Claude token is read from the local credentials file (or `CLAUDE_CODE_OAUTH_TOKEN`), is only sent to `api.anthropic.com`, and is never logged. If it has expired the panel shows "re-login Claude Code"; it never refreshes tokens itself.
- Actions the phone can trigger are a fixed list: open Task Manager, media keys, volume (set 0-100 / up / down / mute), and opening a terminal that runs `claude auth login` (shown only when your token has expired). Each is a fixed command with no phone-supplied input and needs a custom `X-Panel` header, so other websites in your browser cannot trigger them.

## Configuration

Environment variables: `PORT` (8080), `POLL_MS` (120000), `CODEX_EXE` (defaults to `codex.exe`), `CLAUDE_DIR` (`~/.claude`), `AGY_BIN` (`agy`), `GEMINI_DIR` (`~/.gemini`), `USAGE_API_URL` (to test against a stub), `CLAUDE_CODE_OAUTH_TOKEN` (overrides the credentials file).

## License

MIT
