'use strict';
// Server-Sent Events hub. Topics register a snapshot function; publish(topic) pushes a fresh snapshot to every
// client subscribed to it. Named clients (/api/v1/stream) get `event: <topic>`; legacy clients (/context-events)
// get bare `data:` lines for their single topic so the phone UI needs no change.
const topics = new Map(); // name -> { snapshot, onFirst, onLast }
const clients = new Set(); // { res, topics: Set<string>, named: boolean }

function register(name, snapshot, hooks) {
  topics.set(name, Object.assign({ snapshot }, hooks || {}));
}

const topicNames = () => Array.from(topics.keys());

function countFor(name) {
  let n = 0;
  for (const c of clients) if (c.topics.has(name)) n++;
  return n;
}

function frameJson(c, name, json) {
  return (c.named ? 'event: ' + name + '\n' : '') + 'data: ' + json + '\n\n';
}
const frame = (c, name, data) => frameJson(c, name, JSON.stringify(data));

function drop(c) {
  if (!clients.delete(c)) return;
  for (const name of c.topics) {
    const t = topics.get(name);
    if (t && t.onLast && countFor(name) === 0) t.onLast();
  }
}

function send(c, text) {
  if (c.res.destroyed || c.res.writableEnded) { drop(c); return; }
  try { c.res.write(text); } catch (_) { drop(c); }
}

// Push `data` (or a fresh snapshot) to every subscriber of `name`. Snapshot is built only if someone listens,
// and skipped when identical to the last one pushed (the helper re-emits unchanged context several times a second).
function publish(name, data) {
  const t = topics.get(name);
  if (!t || countFor(name) === 0) return;
  let payload = data;
  if (payload === undefined) { try { payload = t.snapshot(); } catch (_) { return; } }
  const json = JSON.stringify(payload);
  if (json === t.last) return;
  t.last = json;
  for (const c of clients) if (c.topics.has(name)) send(c, frameJson(c, name, json));
}

// Open an SSE response and subscribe it to `wanted` (unknown names ignored). Sends each topic's snapshot now.
function subscribe(req, res, wanted, named) {
  const set = new Set(wanted.filter((n) => topics.has(n)));
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 1000\n\n');
  const c = { res, topics: set, named };
  clients.add(c);
  for (const name of set) {
    const t = topics.get(name);
    if (t.onFirst && countFor(name) === 1) t.onFirst();
    t.last = undefined; // this client's snapshot may be newer than the last push: never dedupe the next one
    let snap; try { snap = t.snapshot(); } catch (_) { continue; }
    if (snap !== undefined) send(c, frame(c, name, snap));
  }
  req.on('close', () => drop(c));
  res.on('error', () => drop(c));
  return c;
}

const keepAlive = setInterval(() => {
  for (const c of clients) send(c, ': keepalive\n\n');
}, 25000);
if (keepAlive.unref) keepAlive.unref();

module.exports = { register, publish, subscribe, topicNames };
