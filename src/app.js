'use strict';
// Wires the HTTP server (loopback by default, LAN when HOST/LAN says so) and the background loops.
const http = require('http');
const os = require('os');
const { URL } = require('url');
const { PORT, HOST, IS_LOOPBACK_HOST, AUTH_MODE, API_URL } = require('./config');
const { handle } = require('./router');
const { startHelper } = require('./system/helper');
const claudeActivity = require('./activity/claude');
const claude = require('./providers/claude');
const codex = require('./providers/codex');
const agy = require('./providers/antigravity');
const events = require('./events');

// Runs fn now, then again `delay()` ms after each run settles, pushing fresh usage to stream subscribers.
function loop(fn, delay) {
  const run = () => fn().finally(() => { events.publish('usage'); setTimeout(run, delay()); });
  run();
}

// LAN mode: print the addresses other devices can use, and say plainly that nothing is gated.
function logLan() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) console.log('  LAN: http://' + a.address + ':' + PORT + '/api/v1');
    }
  }
  if (AUTH_MODE === 'none') console.warn('  WARNING: LAN mode with AUTH_MODE=none: any device on this network can read data and trigger actions, including answering AI permission prompts.');
}

function start() {
  const server = http.createServer(handle);
  server.listen(PORT, HOST, () => {
    console.log('usage-panel on http://' + HOST + ':' + PORT + ' -> ' + new URL(API_URL).host);
    if (!IS_LOOPBACK_HOST) logLan();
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
