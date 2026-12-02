# Pocket Oracle structure

Pocket Oracle is a Windows usage and media panel for an Android phone connected over USB. Node serves the panel on loopback. The phone reaches it through adb reverse.

| Path | Purpose |
| --- | --- |
| `server.js` | Entry point; starts `src/app.js` |
| `src/config.js`, `src/app.js`, `src/router.js`, `src/http-util.js` | Settings and paths, server start and loops, route table with the `X-Panel` gate, response helpers |
| `src/routes/` | HTTP endpoints: actions, asks, Antigravity ingestion, status JSON, static files |
| `src/providers/` | Claude, Codex (with its App Server client), and Antigravity usage caches and polling |
| `src/activity/` | Claude and Antigravity transcript token tallies |
| `src/asks/` | Phone question and permission validation and held-request queue |
| `src/commit/` | Phone-launched Easy Commit runs |
| `src/system/` | ctx-helper child and volume, git status, laptop vitals, fixed laptop actions |
| `src/eta.js`, `src/transcripts.js` | Pace estimates; shared transcript readers |
| `public/index.html` | Panel markup and ordered asset links |
| `public/css/` | One stylesheet per screen or concern, linked in cascade order |
| `public/js/` | One script per concern; `demo.js` first, `main.js` last wires the page |
| `hooks/` | Claude question and permission sync, optional Antigravity quota and activity hooks |
| `installers/` | Install or remove the hooks |
| `scripts/` | `ctx-helper.ps1` context, `mediakey.ps1` media keys, `open-agent-tab.ps1` tagged terminal tabs |
| `start.ps1` | Launcher and phone link |
| `README.md`, `CLAUDE.md`, `DESIGN_GUIDE.md`, `design-showcase.html` | Setup, architecture, and interface references |
| `docs/` | Dev, Media, and Idle screenshots |
| `package.json`, `LICENSE`, `.gitignore` | Project metadata, license, and ignored runtime files |
| `history/` | Project structure and [change log](CHANGES.md) |
