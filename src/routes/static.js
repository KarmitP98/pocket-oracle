'use strict';
// Serves the panel's static files from public/. The set of servable URLs is fixed at startup by listing public/;
// a request is matched by exact key lookup only, so no request path is ever joined onto the filesystem.
const fs = require('fs');
const path = require('path');
const { PUBLIC_DIR } = require('../config');
const { INSTANCE_ID } = require('../reload-events');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
};

function listFiles(dir, urlPrefix, out) {
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, d.name);
    if (d.isDirectory()) listFiles(full, urlPrefix + d.name + '/', out);
    else if (TYPES[path.extname(d.name)]) out.set(urlPrefix + d.name, full);
  }
  return out;
}

const FILES = listFiles(PUBLIC_DIR, '/', new Map()); // url path -> absolute file
FILES.set('/', path.join(PUBLIC_DIR, 'index.html'));
FILES.set('/dashboard', path.join(PUBLIC_DIR, 'dashboard.html'));

// Handles a GET for a static path; returns false when the path is not a public file.
function serveStatic(p, res) {
  const file = FILES.get(p);
  if (!file) return false;
  fs.readFile(file, (e, b) => { // read per request: edits show on reload without a restart
    if (e) { res.writeHead(500).end(path.basename(file) + ' missing'); return; }
    if (p === '/' || p === '/index.html') {
      const instance = '<script>window.__PANEL_SERVER_INSTANCE__=' + JSON.stringify(INSTANCE_ID) + ';</script>';
      b = Buffer.from(b.toString('utf8').replace('</head>', instance + '</head>'));
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-store' });
    res.end(b);
  });
  return true;
}

module.exports = { serveStatic };
