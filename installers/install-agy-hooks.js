// Installs (or removes) Antigravity telemetry hooks for Pocket Oracle:
//   1. Antigravity CLI statusLine (~/.gemini/antigravity-cli/settings.json) -> agy-status-hook.js (live quota + context)
//   2. Global Antigravity hooks (~/.gemini/config/hooks.json) -> agy-activity-hook.js (live project/git/model across App, CLI, IDE)
//   3. Global Antigravity PreToolUse hook (same file)     -> agy-ask-hook.js (ask_question + run_command mirrored to the phone)
//
// Usage:
//   node installers/install-agy-hooks.js              install/refresh hooks (additive, preserves existing settings/hooks)
//   node installers/install-agy-hooks.js --force      also overwrite an existing custom agy statusLine command
//   node installers/install-agy-hooks.js --uninstall  remove Pocket Oracle hooks only
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const GEMINI_DIR = process.env.GEMINI_DIR || path.join(os.homedir(), '.gemini');
const CLI_SETTINGS = path.join(GEMINI_DIR, 'antigravity-cli', 'settings.json');
const GLOBAL_HOOKS = path.join(GEMINI_DIR, 'config', 'hooks.json');
const STATUS_HOOK = path.join(__dirname, '..', 'hooks', 'agy-status-hook.js').replace(/\\/g, '/');
const ACTIVITY_HOOK = path.join(__dirname, '..', 'hooks', 'agy-activity-hook.js').replace(/\\/g, '/');
const ASK_HOOK = path.join(__dirname, '..', 'hooks', 'agy-ask-hook.js').replace(/\\/g, '/');
const HOOK_KEY = 'pocket-oracle-activity';
const ASK_KEY = 'pocket-oracle-ask';
const ASK_MATCHER = '^(ask_question|run_command)$';

const uninstall = process.argv.includes('--uninstall');
const force = process.argv.includes('--force');
const isStatusMine = (cmd) => /agy-status-hook\.js/.test(String(cmd || ''));
const isActivityMine = (cmd) => /agy-activity-hook\.js/.test(String(cmd || ''));
const isAskMine = (cmd) => /agy-ask-hook\.js/.test(String(cmd || ''));

function readJsonOrEmpty(file, label) {
  if (!fs.existsSync(file)) return { exists: false, data: {} };
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('expected JSON object');
    return { exists: true, data: parsed };
  } catch (e) {
    console.error(label + ' (' + file + ') is not valid JSON, not touching it: ' + e.message);
    process.exit(1);
  }
}

function backupOnce(file) {
  if (!fs.existsSync(file)) return;
  const bak = file + '.bak-usage-panel';
  if (!fs.existsSync(bak)) fs.copyFileSync(file, bak);
}

function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n');
}

// ---- 1. Antigravity CLI statusLine (~/.gemini/antigravity-cli/settings.json) ----
(function updateCliSettings() {
  const { exists, data: s } = readJsonOrEmpty(CLI_SETTINGS, 'Antigravity CLI settings.json');
  const existingCmd = s.statusLine && typeof s.statusLine === 'object' ? s.statusLine.command : null;

  if (uninstall) {
    if (!exists || !isStatusMine(existingCmd)) {
      console.log('No Pocket Oracle statusLine found in ' + CLI_SETTINGS);
      return;
    }
    backupOnce(CLI_SETTINGS);
    delete s.statusLine;
    writeJson(CLI_SETTINGS, s);
    console.log('Removed statusLine hook from ' + CLI_SETTINGS);
    return;
  }

  if (existingCmd && !isStatusMine(existingCmd) && !force) {
    console.warn('Skipped ' + CLI_SETTINGS + ': existing custom statusLine command detected (' + existingCmd + ').');
    console.warn('Re-run with --force to replace it, or pipe stdin into `node "' + STATUS_HOOK + '"` from your script.');
    return;
  }

  backupOnce(CLI_SETTINGS);
  s.statusLine = {
    type: 'command',
    command: 'node "' + STATUS_HOOK + '"',
    stack_with_default: true,
  };
  writeJson(CLI_SETTINGS, s);
  console.log('Installed agy statusLine hook in ' + CLI_SETTINGS);
})();

// ---- 2. Global Antigravity hooks (~/.gemini/config/hooks.json) ----
(function updateGlobalHooks() {
  const { exists, data: h } = readJsonOrEmpty(GLOBAL_HOOKS, 'Antigravity global hooks.json');

  if (uninstall) {
    if (!exists) {
      console.log('No global hooks file at ' + GLOBAL_HOOKS);
      return;
    }
    let changed = false;
    for (const key of [HOOK_KEY, ASK_KEY]) {
      if (Object.prototype.hasOwnProperty.call(h, key)) {
        delete h[key];
        changed = true;
      }
    }
    for (const [k, def] of Object.entries(h)) {
      if (!def || typeof def !== 'object') continue;
      for (const ev of ['SessionStart', 'PostInvocation', 'Stop']) {
        if (!Array.isArray(def[ev])) continue;
        const kept = def[ev].filter((item) => !isActivityMine(item && item.command));
        if (kept.length !== def[ev].length) {
          changed = true;
          if (kept.length) def[ev] = kept; else delete def[ev];
        }
      }
      if (Array.isArray(def.PreToolUse)) { // matcher groups: { matcher, hooks: [...] }
        const groups = [];
        for (const g of def.PreToolUse) {
          const hs = g && Array.isArray(g.hooks) ? g.hooks.filter((x) => !isAskMine(x && x.command)) : null;
          if (hs && hs.length !== g.hooks.length) { changed = true; if (hs.length) groups.push(Object.assign({}, g, { hooks: hs })); }
          else groups.push(g);
        }
        if (groups.length) def.PreToolUse = groups; else delete def.PreToolUse;
      }
      if (Object.keys(def).filter((x) => x !== 'enabled').length === 0) delete h[k];
    }
    if (!changed) {
      console.log('No Pocket Oracle hooks found in ' + GLOBAL_HOOKS);
      return;
    }
    backupOnce(GLOBAL_HOOKS);
    writeJson(GLOBAL_HOOKS, h);
    console.log('Removed activity hooks from ' + GLOBAL_HOOKS);
    return;
  }

  backupOnce(GLOBAL_HOOKS);
  const handler = { type: 'command', command: 'node "' + ACTIVITY_HOOK + '"', timeout: 5 };
  h[HOOK_KEY] = {
    SessionStart: [Object.assign({}, handler)],
    PostInvocation: [Object.assign({}, handler)],
    Stop: [Object.assign({}, handler)],
  };
  // Ask sync: questions + command approvals to the phone. Holds while the phone answers; the hook gives up at 90s.
  h[ASK_KEY] = {
    PreToolUse: [{ matcher: ASK_MATCHER, hooks: [{ type: 'command', command: 'node "' + ASK_HOOK + '"', timeout: 120 }] }],
  };
  writeJson(GLOBAL_HOOKS, h);
  console.log('Installed global activity + ask hooks in ' + GLOBAL_HOOKS);
})();
