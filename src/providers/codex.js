'use strict';
// Codex usage: polls the local Codex App Server and keeps its own cache + ETA history.
const { readCodexUsage } = require('./codex-client');
const { STALE_MS } = require('../config');
const { sampleEta } = require('../eta');
const { createUsagePoll } = require('./usage-poll');

const history = [];
let usage = { state: 'loading', fetchedAt: null };

async function refreshUsage() {
  const next = await readCodexUsage();
  if (next.state === 'error') {
    usage = { ...usage, ...next };
  } else if (next.state === 'ok') {
    usage = { ...next, fetchedAt: new Date().toISOString(),
      eta: sampleEta(history, next.fiveHour, next.sevenDay, next.resets) };
  } else {
    history.length = 0;
    usage = { ...next, fetchedAt: null };
  }
}

// Public view served by /data and /data?provider=codex.
function snapshot() {
  const age = usage.fetchedAt ? Date.now() - Date.parse(usage.fetchedAt) : Infinity;
  return { fiveHour: null, sevenDay: null, resets: {}, models: [],
    ...usage, stale: usage.state !== 'ok' || age > STALE_MS };
}

const { poll: pollCodex, nextPollDelay } = createUsagePoll(refreshUsage, () => usage.fetchedAt);

module.exports = { pollCodex, snapshot, nextPollDelay };
