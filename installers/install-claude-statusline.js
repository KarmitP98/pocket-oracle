// Wraps Claude Code's statusLine so the 5h / 7d usage it already receives feeds the panel (no usage API call).
// Your existing statusLine command keeps running unchanged inside the wrapper.
//
// Usage:
//   node installers/install-claude-statusline.js              install/refresh (wraps the current statusLine command)
//   node installers/install-claude-statusline.js --uninstall  restore the original statusLine command
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const CLAUDE_DIR = process.env.CLAUDE_DIR || path.join(os.homedir(), '.claude');
const SETTINGS = path.join(CLAUDE_DIR, 'settings.json');
const HOOK = path.join(__dirname, '..', 'hooks', 'claude-status-hook.js').replace(/\\/g, '/');
const MARK = /claude-status-hook\.js/;
const B64 = /--then-b64\s+(\S+)/;

let s;
try { s = JSON.parse(fs.readFileSync(SETTINGS, 'utf8')); }
catch (e) { console.error(SETTINGS + ' is missing or not valid JSON, not touching it: ' + e.message); process.exit(1); }
if (!s || typeof s !== 'object' || Array.isArray(s)) { console.error('expected a JSON object in ' + SETTINGS); process.exit(1); }

const cur = s.statusLine && typeof s.statusLine === 'object' ? String(s.statusLine.command || '') : '';
const wrapped = MARK.test(cur);
const original = wrapped && B64.test(cur) ? Buffer.from(cur.match(B64)[1], 'base64').toString('utf8') : (wrapped ? '' : cur);

const bak = SETTINGS + '.bak-usage-panel';
if (!fs.existsSync(bak)) fs.copyFileSync(SETTINGS, bak);

if (process.argv.includes('--uninstall')) {
  if (!wrapped) { console.log('No Pocket Oracle statusLine wrapper found in ' + SETTINGS); process.exit(0); }
  if (original) s.statusLine.command = original; else delete s.statusLine;
  fs.writeFileSync(SETTINGS, JSON.stringify(s, null, 2) + '\n');
  console.log('Restored statusLine in ' + SETTINGS);
  process.exit(0);
}

const arg = original ? ' --then-b64 ' + Buffer.from(original, 'utf8').toString('base64') : '';
s.statusLine = Object.assign({ type: 'command' }, s.statusLine, { command: 'node "' + HOOK + '"' + arg });
fs.writeFileSync(SETTINGS, JSON.stringify(s, null, 2) + '\n');
console.log('Installed statusLine wrapper in ' + SETTINGS + (original ? ' (wrapping: ' + original + ')' : ''));
