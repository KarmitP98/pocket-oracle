'use strict';
// Phone-launched /easy-commit run: launch a visible interactive CLI (claude, codex, or agy) in the active project,
// tail the new session's transcript for live step/summary, and close the window on request.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { CODEX_DIR, GEMINI_DIR, AGY_BIN } = require('../config');
const { forEachClaudeTranscript, projectOf, sameDir, tailLines } = require('../transcripts');

const QUIESCE_MS = 10000;          // no new transcript activity this long => the run is done
const MAX_AGE_MS = 30 * 60 * 1000; // hard cap so a run can never get permanently stuck
const FLAGS = { commit: '', push: '-p', pr: '-p -pr', merge: '-p -pr -m' };
const PROVIDERS = { claude: 1, codex: 1, antigravity: 1 };
const AGY_BRAIN_ROOTS = [
  path.join(GEMINI_DIR, 'antigravity-cli', 'brain'),
  path.join(GEMINI_DIR, 'antigravity', 'brain'),
];

// live run: { provider, cwd, action, since, pid, prevApp, file, pos, step, done, summary, seenStep, lastSeen, lastMtime }
let commitRun = null;

const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// If this server was started from inside a Claude Code session (or the desktop app), it inherits that session's
// CLAUDE_CODE_* / CLAUDECODE markers. The phone-launched `claude` would then think it is a child session and turn
// TRANSCRIPT SAVING OFF ("inherited CLAUDE_CODE_CHILD_SESSION marker"), so the live status panel never finds a
// transcript and sits on "Starting…". Launch it with a clean env. Auth (CLAUDE_CODE_OAUTH_TOKEN) is kept.
function cleanClaudeEnv() {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (k === 'CLAUDE_CODE_OAUTH_TOKEN') { env[k] = v; continue; }
    if (k === 'CLAUDECODE' || k === 'CLAUDE_PID' || k === 'CLAUDE_EFFORT' || /^CLAUDE_(CODE|AGENT|PREVIEW)_/.test(k)) continue;
    env[k] = v;
  }
  return env;
}

function unquoteJsonStr(s) {
  if (typeof s !== 'string') return '';
  const t = s.trim();
  if (t.startsWith('"') && t.endsWith('"')) {
    try { return JSON.parse(t); } catch (_) { return t.slice(1, -1); }
  }
  return t;
}

function buildCliArgs(provider, cwd, arg) {
  // Always `cd /d <cwd>` first so cmd starts in the workspace even if cmd AutoRun or quoting quirks apply;
  // starting the command after /k with `cd` (never a quote) also avoids cmd.exe stripping outer quotes.
  const prefix = ['/k', 'cd', '/d', cwd, '&&'];
  if (provider === 'antigravity') {
    return [...prefix, AGY_BIN || 'agy', '--add-dir', cwd, '--prompt-interactive', arg];
  }
  if (provider === 'codex') {
    const codexBin = process.env.CODEX_EXE || 'codex';
    return [...prefix, codexBin, '-C', cwd, arg];
  }
  // Claude Code: visible interactive terminal with routine git/gh/edit pre-allowed; `--` ends variadic --allowedTools.
  return [...prefix, 'claude', '--add-dir', cwd, '--allowedTools', 'Bash(git *),Bash(gh *),Edit,Write', '--', arg];
}

// action is a fixed id mapped to one fixed easy-commit flag set; provider selects the CLI toolkit (claude|codex|antigravity);
// cwd is the active project; prevApp is the app in front at launch (restored on close).
function runEasyCommit(action, cwd, prevApp, provider) {
  const prov = provider == null ? 'claude' : provider;
  if (typeof prov !== 'string' || !Object.prototype.hasOwnProperty.call(PROVIDERS, prov)) return { ok: false, code: 400 };
  if (typeof action !== 'string' || !Object.prototype.hasOwnProperty.call(FLAGS, action)) return { ok: false, code: 400 };
  if (!cwd || typeof cwd !== 'string' || /[&|<>^"\r\n]/.test(cwd)) return { ok: false, code: 409 };
  try { if (!fs.statSync(cwd).isDirectory()) return { ok: false, code: 409 }; } catch (_) { return { ok: false, code: 409 }; }
  const arg = '/easy-commit' + (FLAGS[action] ? ' ' + FLAGS[action] : '');
  // Start the tracked run first so prevApp is the app in front at launch time.
  commitRun = {
    provider: prov, cwd, action, since: Date.now(), pid: null, prevApp: prevApp || null,
    file: null, pos: 0, step: null, done: false, summary: null,
    seenStep: false, lastSeen: Date.now(), lastMtime: 0,
  };
  // Launch cmd via PowerShell Start-Process -WorkingDirectory -PassThru so the terminal always starts in cwd
  // and we learn the window's PID. Start-Process joins -ArgumentList items with plain spaces without quoting,
  // so wrap items containing spaces/parens in double quotes.
  const winq = (s) => (/[\s()]/.test(s) ? '"' + s + '"' : s);
  const psArgs = buildCliArgs(prov, cwd, arg).map(winq);
  const psList = psArgs.map((s) => "'" + String(s).replace(/'/g, "''") + "'").join(',');
  const psCwd = "'" + cwd.replace(/'/g, "''") + "'";
  const env = prov === 'claude' ? cleanClaudeEnv() : process.env;
  execFile('powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
      '(Start-Process cmd -WorkingDirectory ' + psCwd + ' -ArgumentList ' + psList + ' -PassThru).Id'],
    { cwd, env, windowsHide: true, timeout: 15000 }, (_e, stdout) => {
      const pid = parseInt(String(stdout || '').trim(), 10);
      if (commitRun && commitRun.cwd === cwd && commitRun.provider === prov && commitRun.pid == null && Number.isInteger(pid)) {
        commitRun.pid = pid;
      }
    });
  return { ok: true, code: 204 };
}

function stepLabel(cmd, desc) {
  if (desc) return String(desc).trim().slice(0, 80);
  const c = String(cmd || '').trim();
  if (/\bgh\s+pr\s+merge\b/.test(c)) return 'Merging';
  if (/\bgh\s+pr\s+create\b/.test(c)) return 'Opening PR';
  if (/\bgit\s+push\b/.test(c)) return 'Pushing';
  if (/\bgit\s+commit\b/.test(c)) return 'Committing';
  if (/\bgit\s+add\b/.test(c)) return 'Staging';
  if (/\bgit\s+(status|diff|log|rev-parse|branch|fetch|ls-remote|symbolic-ref|remote)\b/.test(c)) return 'Inspecting repo';
  return c ? c.split(/\s+/).slice(0, 3).join(' ') : 'Working';
}

// Match on BIRTH time so we track the freshly launched session rather than an existing older session in the same repo.
function findClaudeCommitFile() {
  let bestBirth = 0, bestFile = null;
  forEachClaudeTranscript((p) => {
    let bt; try { bt = fs.statSync(p).birthtimeMs; } catch (_) { return; }
    if (bt + 5000 < commitRun.since) return;
    if (bt <= bestBirth) return;
    if (sameDir(projectOf(p), commitRun.cwd) === false) return;
    bestBirth = bt; bestFile = p;
  });
  return bestFile;
}

function findAgyCommitFile() {
  let bestBirth = 0, bestFile = null;
  for (const root of AGY_BRAIN_ROOTS) {
    let entries;
    try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch (_) { continue; }
    for (const d of entries) {
      if (!d.isDirectory()) continue;
      const p = path.join(root, d.name, '.system_generated', 'logs', 'transcript.jsonl');
      let bt; try { bt = fs.statSync(p).birthtimeMs; } catch (_) { continue; }
      if (bt + 5000 < commitRun.since || bt <= bestBirth) continue;
      bestBirth = bt; bestFile = p;
    }
  }
  return bestFile;
}

function codexSessionMatchesCwd(filePath, cwd) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(4096);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    const firstLine = buf.toString('utf8', 0, n).split(/\r?\n/, 1)[0];
    const j = JSON.parse(firstLine);
    if (!j || j.type !== 'session_meta' || !j.payload) return true;
    if (j.payload.source && j.payload.source.subagent) return false;
    if (j.payload.cwd && sameDir(j.payload.cwd, cwd) === false) return false;
    return true;
  } catch (_) {
    return true;
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch (_) {} }
  }
}

function findCodexCommitFile() {
  let bestBirth = 0, bestFile = null;
  const now = new Date();
  const days = [now, new Date(now.getTime() - 86400000)];
  for (const dt of days) {
    const dir = path.join(
      CODEX_DIR, 'sessions',
      String(dt.getFullYear()),
      String(dt.getMonth() + 1).padStart(2, '0'),
      String(dt.getDate()).padStart(2, '0')
    );
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { continue; }
    for (const e of entries) {
      if (!e.isFile() || !e.name.endsWith('.jsonl')) continue;
      const p = path.join(dir, e.name);
      let bt; try { bt = fs.statSync(p).birthtimeMs; } catch (_) { continue; }
      if (bt + 5000 < commitRun.since || bt <= bestBirth) continue;
      if (!codexSessionMatchesCwd(p, commitRun.cwd)) continue;
      bestBirth = bt; bestFile = p;
    }
  }
  return bestFile;
}

function findCommitFile() {
  if (commitRun.provider === 'antigravity') return findAgyCommitFile();
  if (commitRun.provider === 'codex') return findCodexCommitFile();
  return findClaudeCommitFile();
}

function onClaudeLine(line) {
  let j; try { j = JSON.parse(line); } catch (_) { return; }
  if (j.type !== 'assistant' || !j.message || !Array.isArray(j.message.content)) return;
  for (const b of j.message.content) {
    if (b.type === 'tool_use' && (b.name === 'Bash' || b.name === 'PowerShell') && b.input) { // Windows sessions may use either shell tool
      commitRun.step = stepLabel(b.input.command, b.input.description);
      commitRun.seenStep = true;
    } else if (b.type === 'text' && b.text && b.text.trim()) {
      commitRun.summary = b.text.trim().replace(/\s+/g, ' ').slice(0, 400);
    }
  }
}

function onAgyLine(line) {
  let j; try { j = JSON.parse(line); } catch (_) { return; }
  if (j.type !== 'PLANNER_RESPONSE') return;
  if (Array.isArray(j.tool_calls)) {
    for (const tc of j.tool_calls) {
      if (!tc || !tc.args) continue;
      if (tc.name === 'run_command' || tc.name === 'shell' || tc.name === 'Bash') {
        const cmd = unquoteJsonStr(tc.args.CommandLine || tc.args.command || '');
        const desc = unquoteJsonStr(tc.args.toolSummary || tc.args.description || '');
        commitRun.step = stepLabel(cmd, desc);
        commitRun.seenStep = true;
      }
    }
  }
  if (typeof j.content === 'string' && j.content.trim()) {
    commitRun.summary = j.content.trim().replace(/\s+/g, ' ').slice(0, 400);
  }
}

function onCodexLine(line) {
  let j; try { j = JSON.parse(line); } catch (_) { return; }
  const p = j && j.payload;
  if (!p || typeof p !== 'object') return;
  if (j.type === 'response_item' && p.type === 'function_call') {
    let args = null;
    if (typeof p.arguments === 'string') { try { args = JSON.parse(p.arguments); } catch (_) {} }
    else if (p.arguments && typeof p.arguments === 'object') args = p.arguments;
    const cmd = args && (args.cmd || args.command || (Array.isArray(args.command) ? args.command.join(' ') : ''));
    if (cmd) {
      commitRun.step = stepLabel(Array.isArray(cmd) ? cmd.join(' ') : cmd, args.description);
      commitRun.seenStep = true;
    }
  } else if (j.type === 'event_msg' && p.type === 'agent_message' && typeof p.message === 'string' && p.message.trim()) {
    commitRun.summary = p.message.trim().replace(/\s+/g, ' ').slice(0, 400);
  } else if (j.type === 'response_item' && p.type === 'message' && p.role === 'assistant' && Array.isArray(p.content)) {
    for (const c of p.content) {
      if (c && typeof c.text === 'string' && c.text.trim()) {
        commitRun.summary = c.text.trim().replace(/\s+/g, ' ').slice(0, 400);
      }
    }
  }
}

function onTranscriptLine(line) {
  if (commitRun.provider === 'antigravity') return onAgyLine(line);
  if (commitRun.provider === 'codex') return onCodexLine(line);
  return onClaudeLine(line);
}

// Status for /context: { active, done, provider, action, step, summary } or null when no run.
function readCommitStatus() {
  if (!commitRun) return null;
  if (Date.now() - commitRun.since > MAX_AGE_MS) { commitRun = null; return null; }
  if (!commitRun.file) commitRun.file = findCommitFile();
  if (commitRun.file) {
    try { const mtime = fs.statSync(commitRun.file).mtimeMs; if (mtime > commitRun.lastMtime) { commitRun.lastMtime = mtime; commitRun.lastSeen = Date.now(); } } catch (_) {}
    tailLines(commitRun.file, commitRun, onTranscriptLine);
    // quiet transcript => done. Any sign of progress counts (a shell step OR the assistant's wrap-up text), so a run
    // that used a different tool name can't sit on "Starting…" forever.
    if ((commitRun.seenStep || commitRun.summary) && !commitRun.done && Date.now() - commitRun.lastSeen > QUIESCE_MS) commitRun.done = true;
  }
  // The launched window is gone (closed by hand) and the run never produced a step: nothing more will arrive.
  if (!commitRun.done && Number.isInteger(commitRun.pid) && !pidAlive(commitRun.pid) && Date.now() - commitRun.since > 15000) commitRun.done = true;
  // Never found a transcript for this run after 3 minutes: stop claiming "Starting…" and let the user dismiss it.
  if (!commitRun.done && !commitRun.file && Date.now() - commitRun.since > 180000) { commitRun.done = true; commitRun.summary = commitRun.summary || 'Could not track this run; check the laptop terminal.'; }
  return { active: !commitRun.done, done: commitRun.done, since: commitRun.since, provider: commitRun.provider, action: commitRun.action, step: commitRun.step, summary: commitRun.summary };
}

// Kill the launched window and best-effort bring back the app that was in front at launch.
function closeCommit() {
  const run = commitRun; commitRun = null;
  if (!run) return;
  if (Number.isInteger(run.pid)) {
    execFile('taskkill', ['/PID', String(run.pid), '/T', '/F'], { windowsHide: true, timeout: 8000 }, () => {});
  }
  const app = run.prevApp;
  if (app && /^[A-Za-z0-9 ._-]{1,64}$/.test(app)) {
    const name = app.replace(/\.exe$/i, '').replace(/'/g, "''");
    const ps =
      "$p=Get-Process -Name '" + name + "' -ErrorAction SilentlyContinue | " +
      "Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1; " +
      "if($p){ Add-Type -Namespace W -Name N -MemberDefinition '" +
      "[DllImport(\"user32.dll\")] public static extern bool SetForegroundWindow(IntPtr h); " +
      "[DllImport(\"user32.dll\")] public static extern bool ShowWindowAsync(IntPtr h,int c);'; " +
      "[W.N]::ShowWindowAsync($p.MainWindowHandle,9); [W.N]::SetForegroundWindow($p.MainWindowHandle) }";
    execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', ps], { windowsHide: true, timeout: 8000 }, () => {});
  }
}

module.exports = { runEasyCommit, readCommitStatus, closeCommit };
