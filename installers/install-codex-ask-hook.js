// Installs (or removes) the global Codex hooks that mirror request_user_input questions and permission requests to the
// phone panel (same queue + UI as Claude's question hook).
//   node installers/install-codex-ask-hook.js              add/refresh PreToolUse + PostToolUse + PermissionRequest in ~/.codex/hooks.json
//   node installers/install-codex-ask-hook.js --uninstall  remove them
// Additive + idempotent: only entries whose command mentions codex-ask-hook.js are touched; everything else in hooks.json
// is preserved. Backs up the file first. Codex trusts hooks by hash, so run `/hooks` in Codex once to trust new/changed ones.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const CODEX_DIR = process.env.CODEX_DIR || path.join(os.homedir(), '.codex');
const HOOKS_FILE = path.join(CODEX_DIR, 'hooks.json');
const HOOK = path.join(__dirname, '..', 'hooks', 'codex-ask-hook.js').replace(/\\/g, '/');
const MATCHER = '^request_user_input$';
const mine = (cmd) => /codex-ask-hook\.js/.test(String(cmd || ''));
const uninstall = process.argv.includes('--uninstall');

let f = {};
if (fs.existsSync(HOOKS_FILE)) {
  try { f = JSON.parse(fs.readFileSync(HOOKS_FILE, 'utf8')); } catch (e) { console.error('hooks.json is not valid JSON, not touching it: ' + e.message); process.exit(1); }
  if (!f || typeof f !== 'object' || Array.isArray(f)) { console.error('hooks.json is not a JSON object, not touching it'); process.exit(1); }
  const bak = HOOKS_FILE + '.bak-ask-hook';
  if (!fs.existsSync(bak)) fs.copyFileSync(HOOKS_FILE, bak);
}
f.hooks = f.hooks && typeof f.hooks === 'object' ? f.hooks : {};

function strip(event) {
  // drop our hook commands (and any matcher group left empty); keep everyone else's
  const groups = Array.isArray(f.hooks[event]) ? f.hooks[event] : [];
  const kept = [];
  for (const g of groups) {
    const hooks = (g.hooks || []).filter((h) => !mine(h.command));
    if (hooks.length) kept.push(Object.assign({}, g, { hooks }));
  }
  if (kept.length) f.hooks[event] = kept; else delete f.hooks[event];
}

for (const ev of ['PreToolUse', 'PostToolUse', 'PermissionRequest']) strip(ev);
if (!uninstall) {
  const add = (event, matcher, arg, timeout) => {
    f.hooks[event] = (f.hooks[event] || []).concat({ matcher, hooks: [{ type: 'command', command: 'node "' + HOOK + '" ' + arg, timeout }] });
  };
  add('PreToolUse', MATCHER, 'pre', 120); // holds while the phone answers; the hook itself gives up at 90s (QUESTION_PHONE_WAIT_S)
  add('PostToolUse', MATCHER, 'post', 10);
  add('PermissionRequest', '.*', 'perm', 120);
}
if (!Object.keys(f.hooks).length) delete f.hooks;

fs.mkdirSync(CODEX_DIR, { recursive: true });
fs.writeFileSync(HOOKS_FILE, JSON.stringify(f, null, 2) + '\n');
console.log((uninstall ? 'Removed' : 'Installed') + ' Codex ask hooks in ' + HOOKS_FILE);
if (!uninstall) console.log('Next: open Codex and run /hooks once to review and trust the new hooks (Codex skips untrusted hooks).');
