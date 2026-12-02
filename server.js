'use strict';
// Usage panel server. No deps. Binds 127.0.0.1 only.
const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { URL } = require('url');
const { execFile } = require('child_process');
const { readCodexUsage } = require('./codex-usage');

const PORT = Number(process.env.PORT || 8080);
const API_URL = process.env.USAGE_API_URL || 'https://api.anthropic.com/api/oauth/usage';
const POLL_MS = Number(process.env.POLL_MS || 120000);
const STALE_MS = 3 * POLL_MS;
const CLAUDE_DIR = process.env.CLAUDE_DIR || path.join(os.homedir(), '.claude');
const CRED_PATH = path.join(CLAUDE_DIR, '.credentials.json');

// state: ok | relogin | error | nodata
let cache = {
  fiveHour: null, sevenDay: null,
  resets: { fiveHour: null, sevenDay: null },
  fetchedAt: null, state: 'nodata', lastActivity: null, project: null, message: 'starting',
  breakdown: [], models: [], eta: { fiveHour: { status: 'unknown', ms: null }, sevenDay: { status: 'unknown', ms: null } },
};
let lastAttemptOk = false;
let backoffMs = 0;
const LAST_FILE = path.join(__dirname, '.last-usage.json');
try { // load previous reading; shown as stale until a fresh poll succeeds (lastAttemptOk stays false)
  const j = JSON.parse(fs.readFileSync(LAST_FILE, 'utf8'));
  if (j && j.fetchedAt) Object.assign(cache, j, { state: 'error', message: 'waiting for first poll' });
} catch (_) {}

function readToken() {
  if (process.env.CLAUDE_CODE_OAUTH_TOKEN) return { token: process.env.CLAUDE_CODE_OAUTH_TOKEN };
  let j;
  try { j = JSON.parse(fs.readFileSync(CRED_PATH, 'utf8')); }
  catch (e) { return { error: 'cannot read ' + CRED_PATH }; }
  const o = j && j.claudeAiOauth;
  if (!o || !o.accessToken) return { error: 'no claudeAiOauth.accessToken' };
  if (o.expiresAt && o.expiresAt < Date.now()) return { expired: true };
  return { token: o.accessToken };
}

function fetchUsage(token) {
  return new Promise((resolve, reject) => {
    const u = new URL(API_URL);
    const lib = u.protocol === 'http:' ? http : https;
    const req = lib.request(u, {
      method: 'GET',
      headers: {
        Authorization: 'Bearer ' + token,
        'anthropic-beta': 'oauth-2025-04-20',
        Accept: 'application/json',
      },
      timeout: 15000,
    }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; if (body.length > 1e6) req.destroy(); });
      res.on('end', () => resolve({ status: res.statusCode, body, retryAfter: Number(res.headers['retry-after']) || 0 }));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

function pick(w) {
  if (!w || typeof w.utilization !== 'number') return { u: null, r: null };
  return { u: Math.max(0, Math.min(100, w.utilization)), r: w.resets_at || null };
}

function projectOf(file) {
  // project = basename of first "cwd" in the transcript head
  try {
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(32768);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    const m = /"cwd":"((?:[^"\\]|\\.)*)"/.exec(buf.toString('utf8', 0, n));
    if (!m) return null;
    return JSON.parse('"' + m[1] + '"'); // full cwd
  } catch (_) { return null; }
}
const baseName = (p) => (p ? p.split(/[\\/]/).filter(Boolean).pop() || null : null);

function newestActivity() {
  // newest mtime of any *.jsonl under ~/.claude/projects (one level of subdirs)
  const root = path.join(CLAUDE_DIR, 'projects');
  let best = 0, bestFile = null;
  try {
    for (const d of fs.readdirSync(root, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const dir = path.join(root, d.name);
      for (const f of fs.readdirSync(dir)) {
        if (!f.endsWith('.jsonl')) continue;
        try {
          const p = path.join(dir, f), m = fs.statSync(p).mtimeMs;
          if (m > best) { best = m; bestFile = p; }
        } catch (_) {}
      }
    }
  } catch (_) {}
  if (!best) return { iso: null, project: null, cwd: null };
  const cwd = projectOf(bestFile);
  return { iso: new Date(best).toISOString(), project: baseName(cwd), cwd };
}

// ---- context: foreground app, idle time, now-playing (persistent helper) + git status ----
let projectCwd = null;
let commitRun = null; // live easy-commit run launched from the phone: { cwd, action, pid, prevApp, file, pos, step, done, summary, ... }
let ctx = { app: null, usageProvider: 'claude', locked: false, idleSec: 0, media: null, vol: null, t: 0 };
const VOL_CMD_FILE = path.join(__dirname, '.vol-cmd.json'); // server drops a command here, the helper applies it
function sendVolume(body) {
  // strict whitelist: set <0-100> | up | down | mute
  let c = null;
  if (body && body.action === 'set' && Number.isInteger(body.level) && body.level >= 0 && body.level <= 100) c = { action: 'set', level: body.level };
  else if (body && ['up', 'down', 'mute'].includes(body.action)) c = { action: body.action };
  if (!c) return false;
  try { fs.writeFileSync(VOL_CMD_FILE, JSON.stringify(c)); return true; } catch (_) { return false; }
}
const { spawn } = require('child_process');

function startHelper() {
  const ps = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
    path.join(__dirname, 'ctx-helper.ps1'), '-ParentPid', String(process.pid), '-CmdFile', VOL_CMD_FILE], { windowsHide: true });
  let buf = '';
  ps.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      try {
        const j = JSON.parse(line);
        ctx = { app: j.app || null, usageProvider: j.usageProvider === 'codex' ? 'codex' : 'claude',
          locked: !!j.locked, idleSec: j.idleSec || 0, media: j.media || null, vol: j.vol || null, t: Date.now() };
      } catch (_) {}
    }
  });
  ps.on('exit', () => setTimeout(startHelper, 5000)); // restart if it dies
  ps.on('error', () => {});
}

let gitCache = { t: 0, cwd: null, v: null };
function gitStatus(cwd) {
  return new Promise((resolve) => {
    if (!cwd) return resolve(null);
    if (gitCache.cwd === cwd && Date.now() - gitCache.t < 10000) return resolve(gitCache.v);
    execFile('git', ['-C', cwd, 'status', '--porcelain=v2', '--branch'], { timeout: 4000, windowsHide: true }, (err, out) => {
      let v = null;
      if (!err) {
        v = { branch: null, dirty: 0, ahead: 0, behind: 0 };
        for (const l of out.split('\n')) {
          if (l.startsWith('# branch.head ')) v.branch = l.slice(14).trim();
          else if (l.startsWith('# branch.ab ')) { const m = /\+(\d+) -(\d+)/.exec(l); if (m) { v.ahead = +m[1]; v.behind = +m[2]; } }
          else if (l && l[0] !== '#') v.dirty++;
        }
      }
      gitCache = { t: Date.now(), cwd, v }; resolve(v);
    });
  });
}

function mediaKey(action) {
  if (!['playpause', 'next', 'prev'].includes(action)) return false;
  execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'mediakey.ps1'), '-Action', action],
    { windowsHide: true, timeout: 8000 }, () => {});
  return true;
}

function openRelogin() {
  // Fixed command, no input. Opens a visible terminal that runs `claude auth login`
  // and stays open (cmd /k) so the interactive login can complete on the laptop.
  execFile('cmd.exe', ['/c', 'start', 'Claude login', 'cmd', '/k', 'claude', 'auth', 'login'], { windowsHide: true }, () => {});
  return true;
}

function cleanClaudeEnv() {
  // If this server was started from inside a Claude Code session (or the desktop app), it inherits that session's
  // CLAUDE_CODE_* / CLAUDECODE markers. The phone-launched `claude` would then think it is a child session and turn
  // TRANSCRIPT SAVING OFF ("inherited CLAUDE_CODE_CHILD_SESSION marker"), so the live status panel never finds a
  // transcript and sits on "Starting…". Launch it with a clean env. Auth (CLAUDE_CODE_OAUTH_TOKEN) is kept.
  const env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (k === 'CLAUDE_CODE_OAUTH_TOKEN') { env[k] = v; continue; }
    if (k === 'CLAUDECODE' || k === 'CLAUDE_PID' || k === 'CLAUDE_EFFORT' || /^CLAUDE_(CODE|AGENT|PREVIEW)_/.test(k)) continue;
    env[k] = v;
  }
  return env;
}

function runEasyCommit(action) {
  // action is a fixed id; map to one fixed easy-commit flag set. No caller-supplied command string.
  const flags = { commit: '', push: '-p', pr: '-p -pr', merge: '-p -pr -m' };
  if (typeof action !== 'string' || !Object.prototype.hasOwnProperty.call(flags, action)) return { ok: false, code: 400 };
  const cwd = projectCwd; // module-level var set in poll(); the active project repo
  if (!cwd) return { ok: false, code: 409 };
  const arg = '/easy-commit' + (flags[action] ? ' ' + flags[action] : '');
  // Visible INTERACTIVE terminal (no -p): the session runs easy-commit and can pause in
  // the window for the user to approve git/push/PR/merge. -p is print/non-interactive and
  // cannot prompt, so it gets blocked on the first git command. Pre-allow common git/gh/edit
  // so routine steps don't each prompt. `--allowedTools` is variadic, so it would otherwise
  // swallow the prompt; `--` ends option parsing and makes `arg` the positional prompt.
  // Start the tracked run first so prevApp is the app in front at launch time.
  commitRun = {
    cwd, action, since: Date.now(), pid: null, prevApp: ctx.app || null,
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
  const launchedCwd = cwd;
  execFile('powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', '(Start-Process cmd -ArgumentList ' + psList + ' -PassThru).Id'],
    { cwd, env: cleanClaudeEnv(), windowsHide: true, timeout: 15000 }, (_e, stdout) => {
      const pid = parseInt(String(stdout || '').trim(), 10);
      if (commitRun && commitRun.cwd === launchedCwd && commitRun.pid == null && Number.isInteger(pid)) commitRun.pid = pid;
    });
  return { ok: true, code: 204 };
}

// ---- live easy-commit status: tail the launched session's transcript ----
const COMMIT_QUIESCE_MS = 10000;          // no new transcript activity this long => the run is done
const COMMIT_MAX_AGE_MS = 30 * 60 * 1000; // hard cap so a run can never get permanently stuck

function commitStepLabel(cmd, desc) {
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

// Windows paths differ in case and slash style between process cwd and the transcript's "cwd"; compare normalised.
const normDir = (d) => String(d || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const sameDir = (a, b) => normDir(a) === normDir(b);
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

function findCommitFile() {
  // The phone-launched `claude` starts a FRESH session, i.e. a NEW transcript file created at/after
  // launch. The user's own Claude session can run in the SAME repo (same cwd) while driving the
  // phone, and its file is OLDER — so match on BIRTH time, not mtime. Matching mtime would track
  // whichever session was most recently written, which is often the user's main session.
  const root = path.join(CLAUDE_DIR, 'projects');
  let bestBirth = 0, bestFile = null;
  try {
    for (const d of fs.readdirSync(root, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const dir = path.join(root, d.name);
      for (const f of fs.readdirSync(dir)) {
        if (!f.endsWith('.jsonl')) continue;
        const p = path.join(dir, f);
        let bt; try { bt = fs.statSync(p).birthtimeMs; } catch (_) { continue; }
        if (bt + 5000 < commitRun.since) continue; // created before this launch => not our session
        if (bt <= bestBirth) continue;
        if (sameDir(projectOf(p), commitRun.cwd) === false) continue;
        bestBirth = bt; bestFile = p;
      }
    }
  } catch (_) {}
  return bestFile;
}

function readCommitStatus() {
  if (!commitRun) return null;
  if (Date.now() - commitRun.since > COMMIT_MAX_AGE_MS) { commitRun = null; return null; }
  if (!commitRun.file) commitRun.file = findCommitFile();
  if (commitRun.file) {
    let size = commitRun.pos, mtime = commitRun.lastMtime;
    try { const st = fs.statSync(commitRun.file); size = st.size; mtime = st.mtimeMs; } catch (_) {}
    if (mtime > commitRun.lastMtime) { commitRun.lastMtime = mtime; commitRun.lastSeen = Date.now(); }
    if (size > commitRun.pos) {
      const fd = fs.openSync(commitRun.file, 'r');
      try {
        const buf = Buffer.alloc(size - commitRun.pos);
        fs.readSync(fd, buf, 0, buf.length, commitRun.pos);
        const lastNl = buf.lastIndexOf(10);
        if (lastNl >= 0) {
          const text = buf.toString('utf8', 0, lastNl + 1);
          commitRun.pos += lastNl + 1;
          for (const line of text.split('\n')) {
            if (!line) continue;
            let j; try { j = JSON.parse(line); } catch (_) { continue; }
            if (j.type !== 'assistant' || !j.message || !Array.isArray(j.message.content)) continue;
            for (const b of j.message.content) {
              if (b.type === 'tool_use' && (b.name === 'Bash' || b.name === 'PowerShell') && b.input) { // Windows sessions may use either shell tool
                commitRun.step = commitStepLabel(b.input.command, b.input.description);
                commitRun.seenStep = true;
              } else if (b.type === 'text' && b.text && b.text.trim()) {
                commitRun.summary = b.text.trim().replace(/\s+/g, ' ').slice(0, 400);
              }
            }
          }
        }
      } finally { fs.closeSync(fd); }
    }
    // quiet transcript => done. Any sign of progress counts (a shell step OR the assistant's wrap-up text), so a run
    // that used a different tool name can't sit on "Starting…" forever.
    if ((commitRun.seenStep || commitRun.summary) && !commitRun.done && Date.now() - commitRun.lastSeen > COMMIT_QUIESCE_MS) commitRun.done = true;
  }
  // The launched window is gone (closed by hand) and the run never produced a step: nothing more will arrive.
  if (!commitRun.done && Number.isInteger(commitRun.pid) && !pidAlive(commitRun.pid) && Date.now() - commitRun.since > 15000) commitRun.done = true;
  // Never found a transcript for this run after 3 minutes: stop claiming "Starting…" and let the user dismiss it.
  if (!commitRun.done && !commitRun.file && Date.now() - commitRun.since > 180000) { commitRun.done = true; commitRun.summary = commitRun.summary || 'Could not track this run; check the laptop terminal.'; }
  return { active: !commitRun.done, done: commitRun.done, action: commitRun.action, step: commitRun.step, summary: commitRun.summary };
}

function closeCommit() {
  const run = commitRun; commitRun = null;
  if (!run) return;
  if (Number.isInteger(run.pid)) {
    execFile('taskkill', ['/PID', String(run.pid), '/T', '/F'], { windowsHide: true, timeout: 8000 }, () => {});
  }
  // Best-effort: bring the app that was in front at launch back to the foreground.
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

// ---- laptop Claude asks -> phone: multiple-choice questions AND permission requests ----
// Global hooks (question-hook.js) POST each ask here and keep that request OPEN. The phone shows the oldest
// pending ask; a tap (/answer for questions, /decide for permissions) resolves the held request and the hook
// hands the result back to Claude. If the laptop answers first the held hook is killed (permission) or
// /question-clear arrives from the PostToolUse hook (question), and the item drops off the phone.
// FIFO queue, capped; anything beyond the cap gets 409 and shows only on the laptop.
const Q_MAX_AGE_MS = 5 * 60 * 1000; // backstop only: the hook gives up after ~90s itself, this just guarantees a dead hook can never pin the phone
const PENDING_MAX = 8;
let pending = []; // oldest first: { id, kind: 'question'|'permission', since, res, ...payload }

function normalizeQuestions(raw) {
  // Accept only the AskUserQuestion shape; keep just what the phone needs. Question text and labels are
  // returned verbatim as answer keys/values, so they are rejected (never truncated) when oversized.
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 4) return null;
  const out = [];
  for (const q of raw) {
    if (!q || typeof q.question !== 'string' || !q.question || q.question.length > 1000) return null;
    if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 4) return null;
    const options = [];
    for (const o of q.options) {
      if (!o || typeof o.label !== 'string' || !o.label || o.label.length > 300) return null;
      options.push({ label: o.label, description: typeof o.description === 'string' ? o.description.slice(0, 400) : '' });
    }
    out.push({ question: q.question, header: typeof q.header === 'string' ? q.header.slice(0, 40) : '', multiSelect: q.multiSelect === true, options });
  }
  return out;
}

function validateAnswers(questions, answers) {
  // Every question answered, every value one of the labels Claude itself offered. Phone can't inject free text.
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return null;
  const out = {};
  for (const q of questions) {
    if (!Object.prototype.hasOwnProperty.call(answers, q.question)) return null;
    const v = answers[q.question], labels = q.options.map((o) => o.label);
    if (q.multiSelect) {
      if (!Array.isArray(v) || v.length < 1 || v.length > labels.length || new Set(v).size !== v.length) return null;
      if (!v.every((x) => typeof x === 'string' && labels.includes(x))) return null;
      out[q.question] = v;
    } else {
      if (typeof v !== 'string' || !labels.includes(v)) return null;
      out[q.question] = v;
    }
  }
  return out;
}

function normalizePermission(b) {
  // Display-only fields. Nothing here is ever executed or echoed back as an instruction to Claude.
  if (!b || typeof b.id !== 'string' || !b.id || b.id.length > 200) return null;
  if (typeof b.tool !== 'string' || !b.tool || b.tool.length > 100) return null;
  const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  // options mirror the laptop dialog's wording; the phone answers by INDEX into this list, never with free text
  if (!Array.isArray(b.options) || b.options.length < 2 || b.options.length > 8) return null;
  const options = [];
  for (const o of b.options) {
    if (!o || typeof o.label !== 'string' || !o.label || (o.tone !== 'allow' && o.tone !== 'deny')) return null;
    options.push({ label: o.label.slice(0, 400), tone: o.tone });
  }
  return { tool: b.tool, detail: str(b.detail, 4000), where: str(b.where, 80), options };
}

function removePending(item) { const i = pending.indexOf(item); if (i >= 0) pending.splice(i, 1); }

function holdPending(item, res) {
  // Keep the hook's request open. If the hook dies (laptop answered first, or the session ended) drop it from the phone.
  pending.push(item);
  res.on('close', () => { if (!res.writableEnded) removePending(item); });
}

function finishPending(item, code, body) {
  // Remove from the queue and finish the held hook request (200 + result, or an empty code the hook treats as "fall open").
  removePending(item);
  if (!item.res || item.res.writableEnded) return;
  try {
    if (body) { item.res.writeHead(code, { 'Content-Type': 'application/json' }); item.res.end(JSON.stringify(body)); }
    else { item.res.writeHead(code); item.res.end(); }
  } catch (_) {}
}

function expirePending() {
  const now = Date.now();
  for (const it of pending.slice()) if (now - it.since > Q_MAX_AGE_MS) finishPending(it, 204);
}

function publicAsk(it) {
  // What the phone may see: never the held response, never internal fields.
  return it.kind === 'question'
    ? { id: it.id, kind: 'question', questions: it.questions }
    : { id: it.id, kind: 'permission', tool: it.tool, detail: it.detail, where: it.where, options: it.options };
}

function readJsonBody(req, res, cap, cb) {
  let body = '', dead = false;
  req.on('data', (c) => { body += c; if (body.length > cap && !dead) { dead = true; req.destroy(); } });
  req.on('end', () => { if (dead) return; let b = null; try { b = JSON.parse(body); } catch (_) {} cb(b); });
}

// ---- activity: per-model token/message tallies from transcripts (incremental) ----
const scanState = new Map(); // file -> { pos, recs: Map(messageId -> rec) }
let activity = { today: null, week: null, byModel: [] };
const dayKey = (d) => d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();

function readNew(file, st) {
  let size;
  try { size = fs.statSync(file).size; } catch (_) { return; }
  if (size < st.pos) { st.pos = 0; st.recs.clear(); } // file replaced
  if (size === st.pos) return;
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(size - st.pos);
    fs.readSync(fd, buf, 0, buf.length, st.pos);
    const lastNl = buf.lastIndexOf(10);
    if (lastNl < 0) return; // no complete line yet
    const text = buf.toString('utf8', 0, lastNl + 1);
    st.pos += lastNl + 1;
    for (const line of text.split('\n')) {
      if (!line || line.indexOf('"usage"') < 0) continue;
      let j; try { j = JSON.parse(line); } catch (_) { continue; }
      const m = j.message;
      if (j.type !== 'assistant' || !m || !m.usage || !m.model || m.model[0] === '<') continue;
      const u = m.usage, id = m.id || j.uuid;
      const prev = st.recs.get(id);
      const out = u.output_tokens || 0;
      if (prev && prev.out > out) continue; // keep the fullest snapshot of a streamed message
      st.recs.set(id, {
        ts: Date.parse(j.timestamp), model: m.model, sid: j.sessionId, cwd: j.cwd,
        inp: (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0),
        out, cache: u.cache_read_input_tokens || 0,
      });
    }
  } finally { fs.closeSync(fd); }
}

function scanActivity() {
  const root = path.join(CLAUDE_DIR, 'projects'), now = new Date();
  const todayKey = dayKey(now);
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).getTime();
  try {
    for (const d of fs.readdirSync(root, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      const dir = path.join(root, d.name);
      for (const f of fs.readdirSync(dir)) {
        if (!f.endsWith('.jsonl')) continue;
        const p = path.join(dir, f);
        try { if (fs.statSync(p).mtimeMs < weekStart) continue; } catch (_) { continue; }
        let st = scanState.get(p);
        if (!st) { st = { pos: 0, recs: new Map() }; scanState.set(p, st); }
        readNew(p, st);
      }
    }
  } catch (_) {}
  const mk = () => ({ msgs: 0, out: 0, inp: 0, cache: 0, sessions: new Set(), projects: {} });
  const today = mk(), week = mk(), models = {};
  for (const st of scanState.values()) for (const r of st.recs.values()) {
    if (!(r.ts >= weekStart)) continue;
    const isToday = dayKey(new Date(r.ts)) === todayKey;
    const mm = models[r.model] || (models[r.model] = { model: r.model, todayMsgs: 0, todayOut: 0, weekMsgs: 0, weekOut: 0 });
    for (const [agg, on] of [[week, true], [today, isToday]]) {
      if (!on) continue;
      agg.msgs++; agg.out += r.out; agg.inp += r.inp; agg.cache += r.cache;
      if (r.sid) agg.sessions.add(r.sid);
      const pn = r.cwd ? r.cwd.split(/[\\/]/).filter(Boolean).pop() : null;
      if (pn) agg.projects[pn] = (agg.projects[pn] || 0) + 1;
    }
    mm.weekMsgs++; mm.weekOut += r.out;
    if (isToday) { mm.todayMsgs++; mm.todayOut += r.out; }
  }
  const fin = (a) => ({
    msgs: a.msgs, out: a.out, inp: a.inp, cache: a.cache, sessions: a.sessions.size,
    projects: Object.entries(a.projects).sort((x, y) => y[1] - x[1]).slice(0, 5).map(([name, msgs]) => ({ name, msgs })),
  });
  activity = { today: fin(today), week: fin(week), byModel: Object.values(models).sort((a, b) => b.weekMsgs - a.weekMsgs) };
}

// ---- laptop stats (on demand) ----
let prevCpu = null, batteryCache = { t: 0, v: null };
const cpuSnap = () => os.cpus().reduce((a, c) => {
  const t = c.times; a.idle += t.idle; a.total += t.user + t.nice + t.sys + t.idle + t.irq; return a;
}, { idle: 0, total: 0 });

function battery() {
  return new Promise((resolve) => {
    if (Date.now() - batteryCache.t < 20000) return resolve(batteryCache.v);
    execFile('powershell.exe', ['-NoProfile', '-Command',
      'Get-CimInstance Win32_Battery | Select-Object EstimatedChargeRemaining,BatteryStatus | ConvertTo-Json -Compress'],
      { timeout: 8000, windowsHide: true }, (err, out) => {
        let v = null;
        try {
          const b = JSON.parse(out);
          if (b && typeof b.EstimatedChargeRemaining === 'number')
            v = { pct: b.EstimatedChargeRemaining, charging: [2, 6, 7, 8, 9, 11].includes(b.BatteryStatus) };
        } catch (_) {}
        batteryCache = { t: Date.now(), v }; resolve(v);
      });
  });
}

async function laptopStats() {
  const a = prevCpu || cpuSnap();
  if (!prevCpu) await new Promise((r) => setTimeout(r, 500));
  const b = cpuSnap(); prevCpu = b;
  const dt = b.total - a.total, di = b.idle - a.idle;
  return {
    cpu: dt > 0 ? Math.round((1 - di / dt) * 100) : null,
    mem: { total: os.totalmem(), free: os.freemem() },
    uptime: os.uptime(), battery: await battery(),
  };
}

// ---- time-to-limit estimate: slope of utilization over recent samples ----
const hist = []; // { t, f, s, fw, sw }  (fw/sw = window id, minute-rounded reset time)
const codexHistory = [];
let codexUsage = { state: 'loading', fetchedAt: null };
const HIST_MS = 6 * 3600e3;
const winId = (iso) => (iso ? Math.round(Date.parse(iso) / 60000) : null);

function computeEta(history, key, wkey, lookbackMs, cur, resetIso) {
  if (cur == null || !resetIso) return { status: 'unknown', ms: null };
  const now = Date.now(), wid = winId(resetIso);
  const pts = history.filter((h) => h[wkey] === wid && now - h.t <= lookbackMs && h[key] != null);
  if (pts.length < 2) return { status: 'unknown', ms: null };
  const dt = now - pts[0].t, dv = cur - pts[0][key];
  if (dt < 5 * 60000) return { status: 'unknown', ms: null };
  if (dv <= 0) return { status: 'safe', ms: null };
  const ms = (100 - cur) / (dv / dt);
  if (now + ms >= Date.parse(resetIso)) return { status: 'safe', ms: null };
  return { status: 'hit', ms: Math.round(ms) };
}

function sampleEta(history, fiveHour, sevenDay, resets) {
  const now = Date.now(), f = resets.fiveHour, s = resets.sevenDay;
  history.push({ t: now, f: fiveHour, s: sevenDay, fw: winId(f), sw: winId(s) });
  while (history.length && now - history[0].t > HIST_MS) history.shift();
  return {
    fiveHour: computeEta(history, 'f', 'fw', 45 * 60000, fiveHour, f),
    sevenDay: computeEta(history, 's', 'sw', 6 * 3600e3, sevenDay, s),
  };
}

async function pollCodex() {
  const usage = await readCodexUsage();
  if (usage.state === 'error') {
    codexUsage = { ...codexUsage, ...usage };
  } else if (usage.state === 'ok') {
    codexUsage = { ...usage, fetchedAt: new Date().toISOString(),
      eta: sampleEta(codexHistory, usage.fiveHour, usage.sevenDay, usage.resets) };
  } else {
    codexHistory.length = 0;
    codexUsage = { ...usage, fetchedAt: null };
  }
}

async function poll() {
  const act = newestActivity();
  cache.lastActivity = act.iso; cache.project = act.project; projectCwd = act.cwd;
  const t = readToken();
  if (t.expired) { cache.state = 'relogin'; cache.message = 'token expired'; lastAttemptOk = false; return; }
  if (!t.token) { cache.state = 'error'; cache.message = t.error; lastAttemptOk = false; return; }
  try {
    const r = await fetchUsage(t.token);
    if (r.status === 401 || r.status === 403) {
      cache.state = 'relogin'; cache.message = 'HTTP ' + r.status; lastAttemptOk = false; return;
    }
    if (r.status === 429) {
      // rate limited: back off (honour Retry-After, else double up to 5 min); keep last good values
      backoffMs = Math.min(Math.max(r.retryAfter * 1000, (backoffMs || POLL_MS) * 2), 300000);
      cache.state = 'error'; cache.message = 'HTTP 429 (backing off ' + Math.round(backoffMs / 1000) + 's)';
      lastAttemptOk = false; return;
    }
    if (r.status !== 200) { cache.state = 'error'; cache.message = 'HTTP ' + r.status; lastAttemptOk = false; return; }
    const j = JSON.parse(r.body);
    const f = pick(j.five_hour), s = pick(j.seven_day);
    if (f.u === null && s.u === null) { cache.state = 'nodata'; cache.message = 'no usage fields'; lastAttemptOk = false; return; }
    cache.fiveHour = f.u; cache.sevenDay = s.u;
    cache.resets = { fiveHour: f.r, sevenDay: s.r };
    cache.fetchedAt = new Date().toISOString();
    const rows = (j.seven_day_breakdown && j.seven_day_breakdown.rows) || [];
    cache.breakdown = rows
      .filter((x) => typeof x.percent_of_limit === 'number')
      .map((x) => ({ name: x.display_name || x.key, pct: x.percent_of_limit }));
    cache.models = [['seven_day_opus', 'Opus'], ['seven_day_sonnet', 'Sonnet'], ['seven_day_cowork', 'Cowork'], ['seven_day_oauth_apps', 'OAuth apps']]
      .map(([k, name]) => { const w = pick(j[k]); return w.u === null ? null : { name, pct: w.u, reset: w.r }; })
      .filter(Boolean);
    cache.eta = sampleEta(hist, f.u, s.u, cache.resets);
    cache.state = 'ok'; cache.message = ''; lastAttemptOk = true; backoffMs = 0;
    try { // remember last good reading so a restart doesn't blank the panel (numbers only, no token)
      fs.writeFileSync(LAST_FILE, JSON.stringify({ fiveHour: cache.fiveHour, sevenDay: cache.sevenDay, resets: cache.resets,
        fetchedAt: cache.fetchedAt, breakdown: cache.breakdown, models: cache.models, eta: cache.eta }));
    } catch (_) {}
  } catch (e) {
    cache.state = 'error'; cache.message = String(e.message || e); lastAttemptOk = false;
  }
}

const indexPath = path.join(__dirname, 'index.html');
const server = http.createServer((req, res) => {
  const p = req.url.split('?')[0];
  if (req.method === 'POST' && p === '/open-taskmgr') {
    // Fixed action, no input used. Custom header forces a CORS preflight, so other websites can't trigger it.
    if (req.headers['x-panel'] !== '1') { res.writeHead(403).end(); return; }
    execFile('cmd.exe', ['/c', 'start', '', 'taskmgr.exe'], { windowsHide: true }, () => {});
    res.writeHead(204).end();
    return;
  }
  if (req.method === 'POST' && p === '/volume') {
    if (req.headers['x-panel'] !== '1') { res.writeHead(403).end(); return; }
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 200) req.destroy(); });
    req.on('end', () => {
      let b = null; try { b = JSON.parse(body); } catch (_) {}
      res.writeHead(sendVolume(b) ? 204 : 400).end();
    });
    return;
  }
  if (req.method === 'POST' && p === '/relogin') {
    // Fixed action, no input used. Custom header forces a CORS preflight, so other websites can't trigger it.
    if (req.headers['x-panel'] !== '1') { res.writeHead(403).end(); return; }
    openRelogin();
    res.writeHead(204).end();
    return;
  }
  if (req.method === 'POST' && p === '/media') {
    if (req.headers['x-panel'] !== '1') { res.writeHead(403).end(); return; }
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 200) req.destroy(); });
    req.on('end', () => {
      let a = null; try { a = JSON.parse(body).action; } catch (_) {}
      res.writeHead(mediaKey(a) ? 204 : 400).end();
    });
    return;
  }
  if (req.method === 'POST' && p === '/run-skill') {
    if (req.headers['x-panel'] !== '1') { res.writeHead(403).end(); return; }
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 200) req.destroy(); });
    req.on('end', () => {
      let a = null; try { a = JSON.parse(body).action; } catch (_) {}
      const result = runEasyCommit(a);
      res.writeHead(result.code).end();
    });
    return;
  }
  if (req.method === 'POST' && p === '/commit-close') {
    if (req.headers['x-panel'] !== '1') { res.writeHead(403).end(); return; }
    closeCommit();
    res.writeHead(204).end();
    return;
  }
  if (req.method === 'POST' && p === '/question') {
    // Called by the global PreToolUse hook. The response is HELD open until the phone answers (/answer),
    // the laptop answers first (/question-clear), or it expires. Any non-200 tells the hook to fall open.
    if (req.headers['x-panel'] !== '1') { res.writeHead(403).end(); return; }
    readJsonBody(req, res, 64 * 1024, (b) => {
      const questions = b && typeof b.id === 'string' && b.id.length <= 200 ? normalizeQuestions(b.questions) : null;
      if (!questions) { res.writeHead(400).end(); return; }
      expirePending();
      if (pending.length >= PENDING_MAX || pending.some((x) => x.id === b.id)) { res.writeHead(409).end(); return; }
      holdPending({ id: b.id, kind: 'question', questions, since: Date.now(), res }, res);
    });
    return;
  }
  if (req.method === 'POST' && p === '/permission') {
    // Called by the global PermissionRequest hook; held open like /question. Resolved by /decide, or dropped
    // the moment the laptop dialog is answered (Claude Code kills the hook, which closes this connection).
    if (req.headers['x-panel'] !== '1') { res.writeHead(403).end(); return; }
    readJsonBody(req, res, 16 * 1024, (b) => {
      const perm = normalizePermission(b);
      if (!perm) { res.writeHead(400).end(); return; }
      expirePending();
      if (pending.length >= PENDING_MAX || pending.some((x) => x.id === b.id)) { res.writeHead(409).end(); return; }
      holdPending(Object.assign({ id: b.id, kind: 'permission', since: Date.now(), res }, perm), res);
    });
    return;
  }
  if (req.method === 'POST' && p === '/answer') {
    if (req.headers['x-panel'] !== '1') { res.writeHead(403).end(); return; }
    readJsonBody(req, res, 8 * 1024, (b) => {
      expirePending();
      const item = b && pending.find((x) => x.kind === 'question' && x.id === b.id);
      if (!item) { res.writeHead(409).end(); return; }
      const answers = validateAnswers(item.questions, b.answers);
      if (!answers) { res.writeHead(400).end(); return; }
      finishPending(item, 200, { answers });
      res.writeHead(204).end();
    });
    return;
  }
  if (req.method === 'POST' && p === '/decide') {
    // Phone's verdict on a permission request: the index of one option the hook offered. Nothing else is accepted.
    if (req.headers['x-panel'] !== '1') { res.writeHead(403).end(); return; }
    readJsonBody(req, res, 1024, (b) => {
      expirePending();
      const item = b && pending.find((x) => x.kind === 'permission' && x.id === b.id);
      if (!item) { res.writeHead(409).end(); return; }
      if (!Number.isInteger(b.option) || b.option < 0 || b.option >= item.options.length) { res.writeHead(400).end(); return; }
      finishPending(item, 200, { option: b.option });
      res.writeHead(204).end();
    });
    return;
  }
  if (req.method === 'POST' && p === '/question-clear') {
    // Called by the PostToolUse hook: the question was answered (on the laptop), so release the phone.
    if (req.headers['x-panel'] !== '1') { res.writeHead(403).end(); return; }
    readJsonBody(req, res, 1024, (b) => {
      const item = b && pending.find((x) => x.id === b.id);
      if (item) finishPending(item, 204);
      res.writeHead(204).end();
    });
    return;
  }
  if (req.method !== 'GET') { res.writeHead(405).end(); return; }
  if (p === '/data') {
    if (new URLSearchParams(req.url.split('?')[1]).get('provider') === 'codex') {
      const age = codexUsage.fetchedAt ? Date.now() - Date.parse(codexUsage.fetchedAt) : Infinity;
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ fiveHour: null, sevenDay: null, resets: {}, models: [],
        ...codexUsage, stale: codexUsage.state !== 'ok' || age > STALE_MS }));
      return;
    }
    const age = cache.fetchedAt ? Date.now() - Date.parse(cache.fetchedAt) : Infinity;
    const out = {
      fiveHour: cache.fiveHour, sevenDay: cache.sevenDay, resets: cache.resets,
      fetchedAt: cache.fetchedAt, lastActivity: cache.lastActivity, project: cache.project,
      breakdown: cache.breakdown, models: cache.models, activity, eta: cache.eta,
      state: cache.state, message: cache.message,
      stale: !lastAttemptOk || age > STALE_MS,
    };
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(out));
  } else if (p === '/context') {
    let commit = null; try { commit = readCommitStatus(); } catch (_) {}
    expirePending();
    const ask = pending.length ? publicAsk(pending[0]) : null; // oldest first
    const askWaiting = Math.max(0, pending.length - 1);
    gitStatus(projectCwd).then((git) => {
      const fresh = Date.now() - ctx.t < 5000; // helper alive?
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ app: fresh ? ctx.app : null, locked: fresh && ctx.locked, idleSec: fresh ? ctx.idleSec : 0,
        usageProvider: fresh ? ctx.usageProvider : 'claude',
        media: fresh ? ctx.media : null, vol: fresh ? ctx.vol : null, helper: fresh, git, commit, ask, askWaiting }));
    });
  } else if (p === '/skills') {
    const out = {
      env: fs.existsSync(CLAUDE_DIR) ? 'claude-code' : null,
      skills: [{ name: 'easy-commit', installed: fs.existsSync(path.join(CLAUDE_DIR, 'skills', 'easy-commit', 'SKILL.md')) }],
    };
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(out));
  } else if (p === '/laptop') {
    laptopStats().then((s) => {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(s));
    }).catch(() => { res.writeHead(500).end('{}'); });
  } else if (p === '/' || p === '/index.html') {
    fs.readFile(indexPath, (e, b) => {
      if (e) { res.writeHead(500).end('index.html missing'); return; }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(b);
    });
  } else { res.writeHead(404).end(); }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('usage-panel on http://127.0.0.1:' + PORT + ' -> ' + new URL(API_URL).host);
  startHelper();
  const scan = () => { try { scanActivity(); } catch (e) { console.error('scan failed:', e.message); } };
  scan(); setInterval(scan, 60000); // local files only, no API calls
  const loop = () => poll().finally(() => setTimeout(loop, backoffMs || POLL_MS));
  loop();
  const codexLoop = () => pollCodex().finally(() => setTimeout(codexLoop, POLL_MS));
  codexLoop();
});
