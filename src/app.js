'use strict';
// Wires the HTTP server (loopback only) and the background loops.
const http = require('http');
const { URL } = require('url');
const { PORT, API_URL } = require('./config');
const { handle } = require('./router');
const { startHelper } = require('./system/helper');
const claudeActivity = require('./activity/claude');
const claude = require('./providers/claude');
const codex = require('./providers/codex');
const agy = require('./providers/antigravity');

// Runs fn now, then again `delay()` ms after each run settles.
function loop(fn, delay) {
  const run = () => fn().finally(() => setTimeout(run, delay()));
  run();
}

function start() {
  const server = http.createServer(handle);
  server.listen(PORT, '127.0.0.1', () => {
    console.log('usage-panel on http://127.0.0.1:' + PORT + ' -> ' + new URL(API_URL).host);
    startHelper();
    const scan = () => { // local files only, no API calls
      try { claudeActivity.scanActivity(); } catch (e) { console.error('scan failed:', e.message); }
      try { agy.scanActivity(); } catch (e) { console.error('agy scan failed:', e.message); }
    };
    scan(); setInterval(scan, 60000);
    loop(claude.poll, claude.nextPollDelay);
    loop(codex.pollCodex, codex.nextPollDelay);
    loop(agy.pollAgy, agy.nextPollDelay);
  });
  return server;
}

module.exports = { start };
