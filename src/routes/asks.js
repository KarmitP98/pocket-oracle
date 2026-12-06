'use strict';
// Ask sync for Claude, Codex and Antigravity. /question and /permission come from each AI's global hooks and are
// HELD open until the phone answers (/answer, /decide), the laptop answers first (/question-clear, or the hook
// dies), or they expire. Any non-200 tells the hook to fall open. `provider` only changes the phone's wording.
const { sendStatus, readJsonBody } = require('../http-util');
const { normalizeQuestions, validateAnswers, normalizePermission, normalizeProvider } = require('../asks/validate');
const queue = require('../asks/queue');

function question(req, res) {
  readJsonBody(req, 64 * 1024, (b) => {
    const questions = b && typeof b.id === 'string' && b.id.length <= 200 ? normalizeQuestions(b.questions) : null;
    if (!questions) { sendStatus(res, 400); return; }
    queue.expire();
    if (!queue.canAccept(b.id)) { sendStatus(res, 409); return; }
    queue.hold({ id: b.id, kind: 'question', provider: normalizeProvider(b.provider), questions, since: Date.now(), res }, res);
  });
}

function permission(req, res) {
  readJsonBody(req, 16 * 1024, (b) => {
    const perm = normalizePermission(b);
    if (!perm) { sendStatus(res, 400); return; }
    queue.expire();
    if (!queue.canAccept(b.id)) { sendStatus(res, 409); return; }
    queue.hold(Object.assign({ id: b.id, kind: 'permission', provider: normalizeProvider(b.provider), since: Date.now(), res }, perm), res);
  });
}

function answer(req, res) {
  readJsonBody(req, 8 * 1024, (b) => {
    queue.expire();
    const item = b && queue.find((x) => x.kind === 'question' && x.id === b.id);
    if (!item) { sendStatus(res, 409); return; }
    const answers = validateAnswers(item.questions, b.answers);
    if (!answers) { sendStatus(res, 400); return; }
    queue.finish(item, 200, { answers });
    sendStatus(res, 204);
  });
}

// Phone's verdict on a permission request: the index of one option the hook offered. Nothing else is accepted.
function decide(req, res) {
  readJsonBody(req, 1024, (b) => {
    queue.expire();
    const item = b && queue.find((x) => x.kind === 'permission' && x.id === b.id);
    if (!item) { sendStatus(res, 409); return; }
    if (!Number.isInteger(b.option) || b.option < 0 || b.option >= item.options.length) { sendStatus(res, 400); return; }
    queue.finish(item, 200, { option: b.option });
    sendStatus(res, 204);
  });
}

// From the PostToolUse hook: the question was answered on the laptop, so release the phone.
function questionClear(req, res) {
  readJsonBody(req, 1024, (b) => {
    const item = b && queue.find((x) => x.id === b.id);
    if (item) queue.finish(item, 204);
    sendStatus(res, 204);
  });
}

module.exports = [
  { method: 'POST', path: '/question', panel: true, local: true, handler: question },
  { method: 'POST', path: '/permission', panel: true, local: true, handler: permission },
  { method: 'POST', path: '/answer', panel: true, handler: answer },
  { method: 'POST', path: '/decide', panel: true, handler: decide },
  { method: 'POST', path: '/question-clear', panel: true, local: true, handler: questionClear },
];
