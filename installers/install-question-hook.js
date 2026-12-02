// Installs (or removes) the global Claude Code hooks that mirror AskUserQuestion cards and permission
// requests to the phone panel.
//   node installers/install-question-hook.js              add/refresh PreToolUse + PostToolUse + PermissionRequest hooks in ~/.claude/settings.json
//   node installers/install-question-hook.js --uninstall  remove them
// Additive + idempotent: only entries whose command mentions question-hook.js are touched (including the
// throwaway proto-question-hook.js); everything else in settings.json is preserved. Backs up the file first.
const fs = require('fs');
const os = require('os');
const path = require('path');

const CLAUDE_DIR = process.env.CLAUDE_DIR || path.join(os.homedir(), '.claude');
const SETTINGS = path.join(CLAUDE_DIR, 'settings.json');
const HOOK = path.join(__dirname, '..', 'hooks', 'question-hook.js').replace(/\\/g, '/');
const MATCHER = 'AskUserQuestion';
const mine = (cmd) => /question-hook\.js/.test(String(cmd || ''));
const uninstall = process.argv.includes('--uninstall');

let s = {};
if (fs.existsSync(SETTINGS)) {
  try { s = JSON.parse(fs.readFileSync(SETTINGS, 'utf8')); } catch (e) { console.error('settings.json is not valid JSON, not touching it: ' + e.message); process.exit(1); }
  const bak = SETTINGS + '.bak-question-hook';
  if (!fs.existsSync(bak)) fs.copyFileSync(SETTINGS, bak);
}
s.hooks = s.hooks && typeof s.hooks === 'object' ? s.hooks : {};

function strip(event) {
  // drop our hook commands (and any matcher group left empty); keep everyone else's
  const groups = Array.isArray(s.hooks[event]) ? s.hooks[event] : [];
  const kept = [];
  for (const g of groups) {
    const hooks = (g.hooks || []).filter((h) => !mine(h.command));
    if (hooks.length) kept.push(Object.assign({}, g, { hooks }));
  }
  if (kept.length) s.hooks[event] = kept; else delete s.hooks[event];
}

for (const ev of ['PreToolUse', 'PostToolUse', 'PermissionRequest']) strip(ev);
if (!uninstall) {
  const add = (event, matcher, arg, timeout) => {
    s.hooks[event] = (s.hooks[event] || []).concat({ matcher, hooks: [{ type: 'command', command: 'node "' + HOOK + '" ' + arg, timeout }] });
  };
  add('PreToolUse', MATCHER, 'pre', 120); // holds while the phone answers; the hook itself gives up at 90s (QUESTION_PHONE_WAIT_S) and falls open
  add('PostToolUse', MATCHER, 'post', 10);
  add('PermissionRequest', '*', 'perm', 120); // fires only when a permission dialog would show; laptop answer kills this hook, which clears the phone
}
if (!Object.keys(s.hooks).length) delete s.hooks;

fs.writeFileSync(SETTINGS, JSON.stringify(s, null, 2) + '\n');
console.log((uninstall ? 'Removed' : 'Installed') + ' question hooks in ' + SETTINGS);
