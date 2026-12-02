# Pocket Oracle structure

Pocket Oracle is a Windows usage and media panel for an Android phone connected over USB. Node serves the panel on loopback. The phone reaches it through adb reverse.

| Path | Purpose |
| --- | --- |
| `server.js` | Local HTTP API, Claude polling, Codex cache, pace estimates, and panel actions |
| `codex-usage.js` | Codex App Server quota client and response normalization |
| `index.html` | Single-file portrait panel and demo data |
| `ctx-helper.ps1` | Foreground provider, idle, media, and audio context |
| `open-agent-tab.ps1` | Tagged Windows Terminal tabs for Claude and Codex |
| `start.ps1`, `mediakey.ps1` | Phone link and media key actions |
| `question-hook.js`, `install-question-hook.js` | Claude question and permission sync |
| `README.md`, `CLAUDE.md`, `DESIGN_GUIDE.md`, `design-showcase.html` | Setup, architecture, and interface references |
| `docs/` | Dev, Media, and Idle screenshots |
| `package.json`, `LICENSE`, `.gitignore` | Project metadata, license, and ignored runtime files |
| `history/` | Project structure and [change log](CHANGES.md) |
