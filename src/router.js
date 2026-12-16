'use strict';
// Request dispatch: exact METHOD + path lookup in the route table, then static files, else 405/404.
// Every path is also reachable under /api/v1 (e.g. /api/v1/context == /context); GET /api/v1 lists the routes.
// Gates, in order: auth seam (src/auth.js), `local` routes (loopback callers only: hook ingestion), then
// `panel` routes (require `X-Panel: 1`; a custom header forces a CORS preflight, so other websites can't
// trigger laptop actions unless CORS_ORIGIN allows them).
const { serveStatic } = require('./routes/static');
const { handleReloadEvents, INSTANCE_ID } = require('./reload-events');
const { authorize } = require('./auth');
const events = require('./events');
const { AUTH_MODE, CORS_ORIGIN } = require('./config');
const pkg = require('../package.json');

const API_PREFIX = '/api/v1';
const ROUTES = [
  ...require('./routes/actions'),
  ...require('./routes/asks'),
  ...require('./routes/antigravity'),
  ...require('./routes/claude'),
  ...require('./routes/status'),
  ...require('./routes/stream'),
];
const table = new Map(ROUTES.map((r) => [r.method + ' ' + r.path, r]));

function isLoopback(req) {
  const a = req.socket.remoteAddress || '';
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
}

function setCors(res) {
  if (!CORS_ORIGIN) return;
  res.setHeader('Access-Control-Allow-Origin', CORS_ORIGIN);
  res.setHeader('Access-Control-Allow-Headers', 'X-Panel, Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Max-Age', '600');
}

function discovery(res) {
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify({
    name: pkg.name, version: pkg.version, instance: INSTANCE_ID, auth: AUTH_MODE, base: API_PREFIX,
    endpoints: ROUTES.map((r) => ({ method: r.method, path: API_PREFIX + r.path, panel: !!r.panel, local: !!r.local })),
    stream: { path: API_PREFIX + '/stream', topics: events.topicNames() },
  }));
}

function handle(req, res) {
  let [p, qs] = req.url.split('?');
  const query = new URLSearchParams(qs);
  setCors(res);
  if (req.method === 'OPTIONS' && CORS_ORIGIN) { res.writeHead(204).end(); return; }
  if (p === API_PREFIX || p === API_PREFIX + '/') p = '';
  else if (p.startsWith(API_PREFIX + '/')) p = p.slice(API_PREFIX.length);

  const route = table.get(req.method + ' ' + p) || null;
  const auth = authorize(req, route, query);
  if (!auth.ok) { res.writeHead(auth.code || 401).end(); return; }

  if (p === '' && req.method === 'GET') { discovery(res); return; }
  if (req.method === 'GET' && p === '/__reload') { handleReloadEvents(req, res); return; }
  if (route) {
    if (route.local && !isLoopback(req)) { res.writeHead(403).end(); return; }
    if (route.panel && req.headers['x-panel'] !== '1') { res.writeHead(403).end(); return; }
    route.handler(req, res, query);
    return;
  }
  if (req.method !== 'GET') { res.writeHead(405).end(); return; }
  if (!serveStatic(p, res)) res.writeHead(404).end();
}

module.exports = { handle };
