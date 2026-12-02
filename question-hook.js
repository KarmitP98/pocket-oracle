// Claude Code hook: mirror Claude's asks to the phone panel and take the phone's answer back.
//   node question-hook.js pre    PreToolUse        (matcher AskUserQuestion): multiple-choice card -> phone, inject answer
//   node question-hook.js post   PostToolUse       (matcher AskUserQuestion): laptop answered -> clear phone
//   node question-hook.js perm   PermissionRequest (matcher *): allow / allow-for-session / deny from the phone
// FAILS OPEN: any problem (server down, bad payload, timeout, laptop answered first) prints nothing and
// exits 0, so Claude shows its normal laptop card/dialog. Zero deps; talks to the loopback panel server only.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = parseInt(process.env.PORT, 10) || 8080;
// How long the phone gets to answer. In a terminal `claude` the laptop QUESTION card is hidden while this hook runs, so
// after the window we fall open and the normal laptop card shows (the phone screen clears when we hang up).
const WAIT_MS = (Number(process.env.QUESTION_PHONE_WAIT_S) > 0 ? Number(process.env.QUESTION_PHONE_WAIT_S) : 90) * 1000;
const mode = process.argv[2] === 'post' ? 'post' : process.argv[2] === 'perm' ? 'perm' : 'pre';

function postJson(urlPath, obj, timeoutMs, cb) {
  const data = JSON.stringify(obj);
  const req = http.request({
    host: '127.0.0.1', port: PORT, path: urlPath, method: 'POST', timeout: timeoutMs,
    headers: { 'X-Panel': '1', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
  }, (res) => {
    let b = '';
    res.on('data', (c) => { b += c; });
    res.on('end', () => cb(res.statusCode, b));
    res.on('error', () => cb(0, ''));
  });
  req.on('timeout', () => { req.destroy(); });
  req.on('error', () => cb(0, ''));
  req.end(data);
}

// ---- permission requests ----
function describe(tool, input) {
  // Human-readable summary of what Claude wants to do. Display only.
  input = input && typeof input === 'object' ? input : {};
  const s = (v) => (typeof v === 'string' ? v : '');
  if (tool === 'Bash') return (s(input.description) ? '# ' + s(input.description) + '\n' : '') + s(input.command);
  if (s(input.file_path)) return s(input.file_path);
  if (s(input.notebook_path)) return s(input.notebook_path);
  if (s(input.url)) return s(input.url);
  if (s(input.query)) return s(input.query);
  try { return JSON.stringify(input, null, 1).slice(0, 1500); } catch (_) { return ''; }
}

// The phone mirrors the laptop dialog's options word for word: "Yes", one "Yes, and ..." per suggestion Claude offers, "No".
// Claude Code gives hooks no option labels, so they are rebuilt here from permission_suggestions using the terminal UI's
// own wording. Each suggestion is applied exactly as Claude offered it (same destination), just like clicking it on the laptop.
function suggestionLabel(s, tool) {
  const scope = s.destination === 'session' ? 'for this session' : 'from this project';
  if (s.type === 'addDirectories' && Array.isArray(s.directories) && s.directories.length)
    return 'Yes, and always allow access to ' + s.directories.join(', ') + ' ' + scope;
  if (s.type === 'addRules' && s.behavior === 'allow' && Array.isArray(s.rules) && s.rules.length) {
    if (s.destination === 'session' && s.rules.every((r) => !r.ruleContent)) return 'Yes, for this session';
    const rs = s.rules.map((r) => (r.ruleContent ? String(r.ruleContent) : "any " + String(r.toolName || tool) + " command"));
    return s.rules.every((r) => r.ruleContent) ? "Yes, and don't ask again for: " + rs.join(', ') : "Yes, and don't ask again for " + rs.join(', ');
  }
  if (s.type === 'setMode' && typeof s.mode === 'string' && s.mode) return 'Yes, and switch to ' + s.mode + ' mode';
  return null;
}

function buildOptions(suggestions, tool) {
  const opts = [{ label: 'Yes', tone: 'allow', perms: null }];
  for (const s of Array.isArray(suggestions) ? suggestions.slice(0, 4) : []) {
    const label = s && typeof s === 'object' ? suggestionLabel(s, tool) : null;
    if (label) opts.push({ label, tone: 'allow', perms: [s] });
  }
  opts.push({ label: 'No', tone: 'deny', perms: null });
  return opts;
}

// Claude Code does NOT kill this hook when the laptop dialog is answered first (verified), so a stale prompt would sit on
// the phone until the window ends. Instead watch this session's transcript: once the tool call we're asking about has a
// tool_result (allowed, denied or interrupted on the laptop) we hang up, and the server drops it from the phone.
// Best effort: if the transcript can't be read or matched, the window above is still the backstop.
const canon = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, kk) => { o[kk] = x[kk]; return o; }, {}) : x));
function watchResolved(transcriptPath, tool, input, startedMs, onResolved) {
  if (!transcriptPath) return;
  const want = canon(input);
  setInterval(() => {
    let text = '';
    try {
      const size = fs.statSync(transcriptPath).size, n = Math.min(size, 256 * 1024), fd = fs.openSync(transcriptPath, 'r');
      try { const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, size - n); text = b.toString('utf8'); } finally { fs.closeSync(fd); }
    } catch (_) { return; }
    let useId = null; const done = new Set();
    for (const l of text.split('\n')) { // a partial first line just fails to parse and is skipped
      if (!l) continue;
      let j; try { j = JSON.parse(l); } catch (_) { continue; }
      const c = j.message && j.message.content; if (!Array.isArray(c)) continue;
      for (const b of c) {
        if (b.type === 'tool_use' && b.name === tool && canon(b.input) === want && Date.parse(j.timestamp) >= startedMs - 15000) useId = b.id; // last match wins
        else if (b.type === 'tool_result') done.add(b.tool_use_id);
      }
    }
    if (useId && done.has(useId)) onResolved();
  }, 700);
}

let raw = '';
process.stdin.on('data', (d) => { raw += d; });
process.stdin.on('end', () => {
  let j = null;
  try { j = JSON.parse(raw); } catch (_) {}
  if (!j) return process.exit(0);

  if (mode === 'perm') {
    // AskUserQuestion / ExitPlanMode are handled elsewhere (or need updatedInput); never touch them here.
    if (j.hook_event_name !== 'PermissionRequest' || typeof j.tool_name !== 'string' || ['AskUserQuestion', 'ExitPlanMode'].includes(j.tool_name)) return process.exit(0);
    const opts = buildOptions(j.permission_suggestions, j.tool_name);
    const id = String(j.session_id || '') + ':perm:' + crypto.randomUUID(); // this event carries no tool_use_id
    const body = {
      id, tool: j.tool_name, detail: describe(j.tool_name, j.tool_input),
      where: j.cwd ? path.basename(String(j.cwd)) : '', options: opts.map((o) => ({ label: o.label, tone: o.tone })),
    };
    watchResolved(j.transcript_path, j.tool_name, j.tool_input, Date.now(), () => process.exit(0)); // laptop answered first: hang up
    return postJson('/permission', body, WAIT_MS, (status, resp) => {
      if (status !== 200) return process.exit(0);
      let idx = -1;
      try { idx = JSON.parse(resp).option; } catch (_) {}
      const o = Number.isInteger(idx) ? opts[idx] : null;
      let out = null;
      if (o && o.tone === 'deny') out = { behavior: 'deny', message: 'Denied from the phone panel', interrupt: false };
      else if (o) out = o.perms ? { behavior: 'allow', updatedPermissions: o.perms } : { behavior: 'allow' };
      if (!out) return process.exit(0);
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: out } }));
      process.exit(0);
    });
  }

  if (j.tool_name !== 'AskUserQuestion' || !j.tool_use_id) return process.exit(0);
  const id = String(j.session_id || '') + ':' + j.tool_use_id;

  if (mode === 'post') return postJson('/question-clear', { id }, 3000, () => process.exit(0));

  const questions = j.tool_input && j.tool_input.questions;
  if (!Array.isArray(questions)) return process.exit(0);
  postJson('/question', { id, questions }, WAIT_MS, (status, body) => {
    if (status !== 200) return process.exit(0); // 204 cleared/expired, 400/409 rejected, 0 unreachable
    let answers = null;
    try { answers = JSON.parse(body).answers; } catch (_) {}
    if (!answers || typeof answers !== 'object') return process.exit(0);
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'allow',
        permissionDecisionReason: 'Answered from the phone panel',
        updatedInput: { questions, answers },
      },
    }));
    process.exit(0);
  });
});
