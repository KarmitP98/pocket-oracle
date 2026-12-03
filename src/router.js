'use strict';
// Request dispatch: exact METHOD + path lookup in the route table, then static files, else 405/404.
// Routes flagged `panel` require the `X-Panel: 1` header. A custom header forces a CORS preflight, so other
// websites open in the phone's browser can't trigger laptop actions.
const { serveStatic } = require('./routes/static');
const { handleReloadEvents } = require('./reload-events');

const ROUTES = [
  ...require('./routes/actions'),
  ...require('./routes/asks'),
  ...require('./routes/antigravity'),
  ...require('./routes/claude'),
  ...require('./routes/status'),
];
const table = new Map(ROUTES.map((r) => [r.method + ' ' + r.path, r]));

function handle(req, res) {
  const [p, qs] = req.url.split('?');
  if (req.method === 'GET' && p === '/__reload') { handleReloadEvents(req, res); return; }
  const route = table.get(req.method + ' ' + p);
  if (route) {
    if (route.panel && req.headers['x-panel'] !== '1') { res.writeHead(403).end(); return; }
    route.handler(req, res, new URLSearchParams(qs));
    return;
  }
  if (req.method !== 'GET') { res.writeHead(405).end(); return; }
  if (!serveStatic(p, res)) res.writeHead(404).end();
}

module.exports = { handle };
