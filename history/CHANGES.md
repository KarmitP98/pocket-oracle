# Pocket Oracle changes

## 2026-12-02

- Split `server.js` into single-purpose modules under `src/` and `index.html` into `public/index.html` plus `public/css/` and `public/js/` files. No behavior change. Move hooks to `hooks/`, installers to `installers/`, PowerShell helpers to `scripts/`; re-run both installers. Static files are served from a fixed allowlist.
- Add `codex-usage.js` for Codex App Server quota reads, and add separate Codex polling, cache, and pace estimates in `server.js`.
- Add desktop and tagged Windows Terminal detection in `ctx-helper.ps1`. Add `open-agent-tab.ps1` to launch dedicated Claude and Codex tabs.
- Switch Dev usage in `index.html` when focus changes. Keep Media and Idle on Claude. Add Codex demo and quota details.
- Update `README.md` and `CLAUDE.md` with setup and architecture. Record the current layout in [STRUCTURE.md](STRUCTURE.md).
- Merge the Antigravity worktree into main. Add Antigravity quota polling, activity hooks, and local cache. Use one Dev provider control for Claude, Codex, and Antigravity.
