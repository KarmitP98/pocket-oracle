'use strict';
// FIFO of held hook requests (questions + permissions). Each item keeps its hook's HTTP response open until the
// phone answers, the laptop answers first, or it expires. Oldest first, capped.
const MAX_AGE_MS = 5 * 60 * 1000; // backstop only: the hook gives up after ~90s itself, this just guarantees a dead hook can never pin the phone
const MAX = 8;
const { EventEmitter } = require('events');
const changes = new EventEmitter(); // 'change' whenever an ask is added or removed
const pending = []; // { id, kind: 'question'|'permission', since, res, ...payload }

function remove(item) {
  const i = pending.indexOf(item);
  if (i >= 0) { pending.splice(i, 1); changes.emit('change'); }
}

// Queue full or id already queued: caller answers 409.
const canAccept = (id) => pending.length < MAX && !pending.some((x) => x.id === id);

// Keep the hook's request open. If the hook dies (laptop answered first, or the session ended) drop it from the phone.
function hold(item, res) {
  pending.push(item);
  changes.emit('change');
  res.on('close', () => { if (!res.writableEnded) remove(item); });
}

// Remove from the queue and finish the held hook request (200 + result, or an empty code the hook treats as "fall open").
function finish(item, code, body) {
  remove(item);
  if (!item.res || item.res.writableEnded) return;
  try {
    if (body) { item.res.writeHead(code, { 'Content-Type': 'application/json' }); item.res.end(JSON.stringify(body)); }
    else { item.res.writeHead(code); item.res.end(); }
  } catch (_) {}
}

function expire() {
  const now = Date.now();
  for (const it of pending.slice()) if (now - it.since > MAX_AGE_MS) finish(it, 204);
}

const find = (pred) => pending.find(pred);

// What the phone may see: never the held response, never internal fields.
function publicAsk(it) {
  return it.kind === 'question'
    ? { id: it.id, kind: 'question', provider: it.provider, questions: it.questions }
    : { id: it.id, kind: 'permission', provider: it.provider, tool: it.tool, detail: it.detail, where: it.where, options: it.options };
}

// Oldest ask for the phone plus how many more wait behind it.
function head() {
  return { ask: pending.length ? publicAsk(pending[0]) : null, askWaiting: Math.max(0, pending.length - 1) };
}

module.exports = { canAccept, hold, finish, expire, find, head, onChange: (fn) => changes.on('change', fn) };
