'use strict';
// Phone-launched /easy-commit run: launch a visible interactive `claude` in the active project, tail the new
// session's transcript for live step/summary, and close the window on request.
const fs = require('fs');
const { execFile } = require('child_process');
const { forEachClaudeTranscript, projectOf, sameDir, tailLines } = require('../transcripts');

const QUIESCE_MS = 10000;          // no new transcript activity this long => the run is done
const MAX_AGE_MS = 30 * 60 * 1000; // hard cap so a run can never get permanently stuck
const FLAGS = { commit: '', push: '-p', pr: '-p -pr', merge: '-p -pr -m' };

// live run: { cwd, action, since, pid, prevApp, file, pos, step, done, summary, seenStep, lastSeen, lastMtime }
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

// action is a fixed id mapped to one fixed easy-commit flag set; cwd is the active project; prevApp is the app in
// front at launch (restored on close).
function runEasyCommit(action, cwd, prevApp) {
  if (typeof action !== 'string' || !Object.prototype.hasOwnProperty.call(FLAGS, action)) return { ok: false, code: 400 };
  if (!cwd) return { ok: false, code: 409 };
  const arg = '/easy-commit' + (FLAGS[action] ? ' ' + FLAGS[action] : '');
  // Visible INTERACTIVE terminal (no -p): the session runs easy-commit and can pause in
  // the window for the user to approve git/push/PR/merge. -p is print/non-interactive and
  // cannot prompt, so it gets blocked on the first git command. Pre-allow common git/gh/edit
  // so routine steps don't each prompt. `--allowedTools` is variadic, so it would otherwise
  // swallow the prompt; `--` ends option parsing and makes `arg` the positional prompt.
  // Start the tracked run first so prevApp is the app in front at launch time.
  commitRun = {
    cwd, action, since: Date.now(), pid: null, prevApp: prevApp || null,
    file: null, pos: 0, step: null, done: false, summary: null,
    seenStep: false, lastSeen: Date.now(), lastMtime: 0,
  };
  // Launch cmd via PowerShell Start-Process -PassThru so we learn the window's PID (plain
  // `cmd /c start` detaches and the real PID is lost). Args are our own (whitelisted action,
  // local cwd) — each is single-quoted for PowerShell. The cmd window is still visible/interactive.
  // Start-Process joins -ArgumentList items with plain spaces and does NOT quote them, so any item containing a space
  // (the "/easy-commit -p -pr" prompt, the allowedTools list, a cwd like "E:\AI Programming") would be split into
  // separate words and the flags silently lost. Wrap those in double quotes ourselves (none of our values contain ").
  const winq = (s) => (/[\s()]/.test(s) ? '"' + s + '"' : s);
  const psArgs = ['/k', 'claude', '--add-dir', cwd, '--allowedTools', 'Bash(git *),Bash(gh *),Edit,Write', '--', arg].map(winq);
  const psList = psArgs.map((s) => "'" + String(s).replace(/'/g, "''") + "'").join(',');
  execFile('powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', '(Start-Process cmd -ArgumentList ' + psList + ' -PassThru).Id'],
    { cwd, env: cleanClaudeEnv(), windowsHide: true, timeout: 15000 }, (_e, stdout) => {
      const pid = parseInt(String(stdout || '').trim(), 10);
      if (commitRun && commitRun.cwd === cwd && commitRun.pid == null && Number.isInteger(pid)) commitRun.pid = pid;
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

// The phone-launched `claude` starts a FRESH session, i.e. a NEW transcript file created at/after
// launch. The user's own Claude session can run in the SAME repo (same cwd) while driving the
// phone, and its file is OLDER — so match on BIRTH time, not mtime. Matching mtime would track
// whichever session was most recently written, which is often the user's main session.
function findCommitFile() {
  let bestBirth = 0, bestFile = null;
  forEachClaudeTranscript((p) => {
    let bt; try { bt = fs.statSync(p).birthtimeMs; } catch (_) { return; }
    if (bt + 5000 < commitRun.since) return; // created before this launch => not our session
    if (bt <= bestBirth) return;
    if (sameDir(projectOf(p), commitRun.cwd) === false) return;
    bestBirth = bt; bestFile = p;
  });
  return bestFile;
}

function onTranscriptLine(line) {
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

// Status for /context: { active, done, action, step, summary } or null when no run.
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
  return { active: !commitRun.done, done: commitRun.done, action: commitRun.action, step: commitRun.step, summary: commitRun.summary };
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
