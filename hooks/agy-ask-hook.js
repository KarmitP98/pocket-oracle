// Global Antigravity PreToolUse hook (App 2.0, CLI, IDE): mirror ask_question cards and run_command approvals to the phone
// panel (same queue + UI as Claude). Installed in ~/.gemini/config/hooks.json via `node installers/install-agy-hooks.js`.
//   ask_question -> phone answer comes back as {decision:'deny', reason:'A1: <label>...'} (Antigravity's own answer format);
//                   hooks can't inject a tool result, so the model reads the answers from the reason.
//   run_command  -> phone Yes = 'auto_approve' (still honors explicit user deny rules), No = 'deny'.
// Antigravity has no permission event, so every run_command waits here for the phone (up to QUESTION_PHONE_WAIT_S)
// while the user is away; at the laptop the server answers 204 at once so Antigravity's own prompt shows.
// FAILS OPEN: any problem prints {decision:'allow'}, which defers to Antigravity's normal policy and laptop prompt.
'use strict';
const path = require('path');
const { WAIT_MS, postJson, readStdinJson, parseAnswers, parseOption } = require('./ask-client');

const PROVIDER = 'antigravity';

function reply(obj) {
  try { process.stdout.write(JSON.stringify(obj || { decision: 'allow' }) + '\n'); } catch (_) {}
  process.exit(0);
}

// Transcript args are JSON-encoded strings ("\"git status\"", "[{...}]"); hook args may be raw. Accept both.
function decode(v) {
  if (typeof v !== 'string') return v;
  const t = v.trim();
  if (t[0] === '"' || t[0] === '[' || t[0] === '{') { try { return JSON.parse(t); } catch (_) {} }
  return v;
}
const str = (v) => { v = decode(v); return typeof v === 'string' ? v : ''; };

function toPanelQuestions(raw) {
  const qs = decode(raw);
  if (!Array.isArray(qs)) return null;
  return qs.map((q) => ({
    question: str(q && q.question),
    header: '',
    multiSelect: !!(q && q.is_multi_select === true),
    options: (q && Array.isArray(q.options) ? q.options : []).map((o) => (typeof o === 'string'
      ? { label: o, description: '' }
      : { label: str(o && o.label), description: str(o && o.description) })),
  }));
}

readStdinJson((j) => {
  const call = j && j.toolCall && typeof j.toolCall === 'object' ? j.toolCall : null;
  if (!call || typeof call.name !== 'string') return reply();
  const args = decode(call.args);
  const a = args && typeof args === 'object' ? args : {};
  const conv = typeof j.conversationId === 'string' ? j.conversationId : '';
  const callId = String(call.id || j.stepIdx || Date.now());
  const ws = Array.isArray(j.workspacePaths) && typeof j.workspacePaths[0] === 'string' ? j.workspacePaths[0] : '';
  const cwd = typeof j.cwd === 'string' && j.cwd ? j.cwd : ws;

  if (call.name === 'ask_question') {
    const questions = toPanelQuestions(a.questions);
    if (!questions) return reply();
    return postJson('/question', { id: conv + ':' + callId, provider: PROVIDER, questions }, WAIT_MS, (status, body) => {
      const answers = parseAnswers(status, body);
      if (!answers) return reply();
      const lines = questions.map((q, i) => {
        const v = answers[q.question];
        return 'A' + (i + 1) + ': ' + (Array.isArray(v) ? v.join(', ') : String(v));
      });
      reply({ decision: 'deny', reason: 'The user answered these questions on their phone panel. Treat these as their answers and continue; do not ask again.\n' + lines.join('\n') });
    });
  }

  if (call.name === 'run_command') {
    const summary = str(a.toolSummary), cmd = str(a.CommandLine) || str(a.command);
    const opts = [{ label: 'Yes', tone: 'allow' }, { label: 'No', tone: 'deny' }];
    const body = {
      id: conv + ':perm:' + callId, provider: PROVIDER, tool: 'run_command',
      detail: (summary ? '# ' + summary + '\n' : '') + cmd,
      where: cwd ? path.basename(cwd) : '', options: opts,
    };
    return postJson('/permission', body, WAIT_MS, (status, resp) => {
      const o = opts[parseOption(status, resp)];
      if (!o) return reply();
      reply(o.tone === 'deny' ? { decision: 'deny', reason: 'Denied from the phone panel' } : { decision: 'auto_approve', reason: 'Approved from the phone panel' });
    });
  }

  reply();
});
