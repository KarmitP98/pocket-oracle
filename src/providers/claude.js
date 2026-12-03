'use strict';
// Claude usage: polls the undocumented /api/oauth/usage endpoint with the Claude Code OAuth token.
// Never refreshes and never logs the token. Last good reading persists to .last-usage.json.
const http = require('http');
const https = require('https');
const fs = require('fs');
const { URL } = require('url');
const { API_URL, POLL_MS, STALE_MS, CRED_PATH, LAST_USAGE_FILE } = require('../config');
const { forEachClaudeTranscript, projectOf, baseName } = require('../transcripts');
const { isScratchPath } = require('../system/workspace');
const { sampleEta, etaFor } = require('../eta');
const { getActivity } = require('../activity/claude');
const { cacheWait, createUsagePoll } = require('./usage-poll');

// state: ok | relogin | error | nodata
const cache = {
  fiveHour: null, sevenDay: null,
  resets: { fiveHour: null, sevenDay: null },
  fetchedAt: null, state: 'nodata', lastActivity: null, project: null, message: 'starting',
  breakdown: [], models: [], eta: { fiveHour: { status: 'unknown', ms: null }, sevenDay: { status: 'unknown', ms: null } },
};
let lastAttemptOk = false;
let backoffMs = 0;
let projectCwd = null; // cwd of the newest Claude transcript: the active project repo
const hist = [];
// statusLine pushes (hooks/claude-status-hook.js) stand in for API polls while they keep arriving.
const STATUSLINE_FRESH_MS = 15 * 60000;
let statuslineAt = 0, sampleAt = 0, persistAt = 0;

try { // Reuse a recent reading across restarts, and show older readings as stale.
  const j = JSON.parse(fs.readFileSync(LAST_USAGE_FILE, 'utf8'));
  if (j && j.fetchedAt) {
    lastAttemptOk = cacheWait(j.fetchedAt) > 0;
    Object.assign(cache, j, { state: lastAttemptOk ? 'ok' : 'error', message: lastAttemptOk ? '' : 'waiting for first poll' });
  }
} catch (_) {}

function readToken() {
  if (process.env.CLAUDE_CODE_OAUTH_TOKEN) return { token: process.env.CLAUDE_CODE_OAUTH_TOKEN };
  let j;
  try { j = JSON.parse(fs.readFileSync(CRED_PATH, 'utf8')); }
  catch (e) { return { error: 'cannot read ' + CRED_PATH }; }
  const o = j && j.claudeAiOauth;
  if (!o || !o.accessToken) return { error: 'no claudeAiOauth.accessToken' };
  if (o.expiresAt && o.expiresAt < Date.now()) return { expired: true };
  return { token: o.accessToken };
}

function fetchUsage(token) {
  return new Promise((resolve, reject) => {
    const u = new URL(API_URL);
    const lib = u.protocol === 'http:' ? http : https;
    const req = lib.request(u, {
      method: 'GET',
      headers: {
        Authorization: 'Bearer ' + token,
        'anthropic-beta': 'oauth-2025-04-20',
        Accept: 'application/json',
      },
      timeout: 15000,
    }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; if (body.length > 1e6) req.destroy(); });
      res.on('end', () => resolve({ status: res.statusCode, body, retryAfter: res.headers['retry-after'] }));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

function pick(w) {
  if (!w || typeof w.utilization !== 'number') return { u: null, r: null };
  return { u: Math.max(0, Math.min(100, w.utilization)), r: w.resets_at || null };
}

// Newest mtime of any Claude transcript, plus the project it belongs to (skipping internal scratch dirs).
function newestActivity() {
  const rows = [];
  forEachClaudeTranscript((p) => {
    try { rows.push({ p, m: fs.statSync(p).mtimeMs }); } catch (_) {}
  });
  if (!rows.length) return { iso: null, project: null, cwd: null };
  rows.sort((a, b) => b.m - a.m);
  const newestMs = rows[0].m;
  for (const r of rows) {
    const cwd = projectOf(r.p);
    if (cwd && !isScratchPath(cwd)) return { iso: new Date(newestMs).toISOString(), project: baseName(cwd), cwd };
  }
  const cwd = projectOf(rows[0].p);
  return { iso: new Date(newestMs).toISOString(), project: baseName(cwd), cwd };
}

async function poll() {
  const act = newestActivity();
  cache.lastActivity = act.iso; cache.project = act.project; projectCwd = act.cwd;
  if (statuslineWait() > 0) return Promise.resolve(); // fresh statusLine reading: skip the API call
  return usagePoll.poll();
}

const statuslineWait = () => Math.max(0, statuslineAt + STATUSLINE_FRESH_MS - Date.now());

function persist() {
  try { // remember last good reading so a restart doesn't blank the panel (numbers only, no token)
    fs.writeFileSync(LAST_USAGE_FILE, JSON.stringify({ fiveHour: cache.fiveHour, sevenDay: cache.sevenDay, resets: cache.resets,
      fetchedAt: cache.fetchedAt, breakdown: cache.breakdown, models: cache.models, eta: cache.eta }));
  } catch (_) {}
}

// Claude Code hands every statusLine command rate_limits { five_hour, seven_day: { used_percentage, resets_at (epoch s) } }.
function ingestStatusline(b) {
  const rl = b && typeof b === 'object' ? b.rate_limits : null;
  if (!rl || typeof rl !== 'object') return false;
  const win = (w) => {
    if (!w || typeof w.used_percentage !== 'number' || !Number.isFinite(w.used_percentage)) return null;
    const r = typeof w.resets_at === 'number' && Number.isFinite(w.resets_at) && w.resets_at > 0 ? new Date(w.resets_at * 1000).toISOString() : null;
    return { u: Math.max(0, Math.min(100, w.used_percentage)), r };
  };
  const f = win(rl.five_hour), s = win(rl.seven_day);
  if (!f && !s) return false;
  if (f) { cache.fiveHour = f.u; cache.resets.fiveHour = f.r; }
  if (s) { cache.sevenDay = s.u; cache.resets.sevenDay = s.r; }
  const now = Date.now();
  cache.fetchedAt = new Date(now).toISOString();
  statuslineAt = now;
  if (now - sampleAt >= 60000) { sampleAt = now; cache.eta = sampleEta(hist, cache.fiveHour, cache.sevenDay, cache.resets); }
  else cache.eta = etaFor(hist, cache.fiveHour, cache.sevenDay, cache.resets);
  cache.state = 'ok'; cache.message = ''; lastAttemptOk = true; backoffMs = 0;
  if (now - persistAt >= 60000) { persistAt = now; persist(); }
  return true;
}

async function refreshUsage() {
  const t = readToken();
  if (t.expired) { cache.state = 'relogin'; cache.message = 'token expired'; lastAttemptOk = false; return; }
  if (!t.token) { cache.state = 'error'; cache.message = t.error; lastAttemptOk = false; return; }
  try {
    const r = await fetchUsage(t.token);
    if (r.status === 401 || r.status === 403) {
      cache.state = 'relogin'; cache.message = 'HTTP ' + r.status; lastAttemptOk = false; return;
    }
    if (r.status === 429) {
      const retryAfter = /^\d+$/.test(r.retryAfter) ? Number(r.retryAfter) * 1000 : Date.parse(r.retryAfter) - Date.now();
      const exponentialDelay = Math.min((backoffMs || POLL_MS) * 2, 300000);
      backoffMs = Math.max(POLL_MS, exponentialDelay, Number.isFinite(retryAfter) ? retryAfter : 0);
      cache.state = 'error'; cache.message = 'HTTP 429 (backing off ' + Math.round(backoffMs / 1000) + 's)';
      lastAttemptOk = false; return;
    }
    if (r.status !== 200) { cache.state = 'error'; cache.message = 'HTTP ' + r.status; lastAttemptOk = false; return; }
    const j = JSON.parse(r.body);
    const f = pick(j.five_hour), s = pick(j.seven_day);
    if (f.u === null && s.u === null) { cache.state = 'nodata'; cache.message = 'no usage fields'; lastAttemptOk = false; return; }
    cache.fiveHour = f.u; cache.sevenDay = s.u;
    cache.resets = { fiveHour: f.r, sevenDay: s.r };
    cache.fetchedAt = new Date().toISOString();
    const rows = (j.seven_day_breakdown && j.seven_day_breakdown.rows) || [];
    cache.breakdown = rows
      .filter((x) => typeof x.percent_of_limit === 'number')
      .map((x) => ({ name: x.display_name || x.key, pct: x.percent_of_limit }));
    cache.models = [['seven_day_opus', 'Opus'], ['seven_day_sonnet', 'Sonnet'], ['seven_day_cowork', 'Cowork'], ['seven_day_oauth_apps', 'OAuth apps']]
      .map(([k, name]) => { const w = pick(j[k]); return w.u === null ? null : { name, pct: w.u, reset: w.r }; })
      .filter(Boolean);
    cache.eta = sampleEta(hist, f.u, s.u, cache.resets);
    cache.state = 'ok'; cache.message = ''; lastAttemptOk = true; backoffMs = 0;
    persist();
  } catch (e) {
    cache.state = 'error'; cache.message = String(e.message || e); lastAttemptOk = false;
  }
}

// Public view served by /data.
function snapshot() {
  const age = cache.fetchedAt ? Date.now() - Date.parse(cache.fetchedAt) : Infinity;
  return {
    fiveHour: cache.fiveHour, sevenDay: cache.sevenDay, resets: cache.resets,
    fetchedAt: cache.fetchedAt, lastActivity: cache.lastActivity, project: cache.project,
    breakdown: cache.breakdown, models: cache.models, activity: getActivity(), eta: cache.eta,
    state: cache.state, message: cache.message,
    stale: !lastAttemptOk || age > (statuslineWait() > 0 ? STATUSLINE_FRESH_MS : STALE_MS),
  };
}

const getProjectCwd = () => projectCwd;
const getLastActivity = () => cache.lastActivity;
const usagePoll = createUsagePoll(refreshUsage, () => cache.fetchedAt, () => backoffMs || POLL_MS);
const nextPollDelay = () => Math.max(usagePoll.nextPollDelay(), statuslineWait());

module.exports = { poll, snapshot, ingestStatusline, getProjectCwd, getLastActivity, nextPollDelay };
