'use strict';
// Antigravity usage. Documented surfaces only: `agy usage --json` polling, the agy CLI statusLine hook
// (/agy-status), global activity hooks (/agy-activity) and local transcripts. Last good reading persists to
// .last-agy-usage.json.
const fs = require('fs');
const { execFile } = require('child_process');
const { AGY_BIN, STALE_MS, LAST_AGY_USAGE_FILE } = require('../config');
const { baseName } = require('../transcripts');
const { pushSample, etaFor } = require('../eta');
const activity = require('../activity/antigravity');
const { cacheWait, createUsagePoll } = require('./usage-poll');

const cache = {
  fiveHour: null, sevenDay: null,
  resets: { fiveHour: null, sevenDay: null },
  fetchedAt: null, state: 'nodata', lastActivity: null, project: null, message: 'run agy for quota',
  breakdown: [], models: [], eta: { fiveHour: { status: 'unknown', ms: null }, sevenDay: { status: 'unknown', ms: null } },
  planTier: null, contextPct: null, costUsd: null, activeModel: null,
};
let lastAttemptOk = false;
let agyCwd = null;
let lastScanAt = 0;
const hist = [];

try { // Reuse a recent reading across restarts, and show older readings as stale.
  const j = JSON.parse(fs.readFileSync(LAST_AGY_USAGE_FILE, 'utf8'));
  if (j && j.fetchedAt) {
    lastAttemptOk = cacheWait(j.fetchedAt) > 0;
    Object.assign(cache, j, { state: 'ok', message: '' });
  }
} catch (_) {}

// Transcript scan; also advances lastActivity to the newest transcript write.
function scanActivity() {
  lastScanAt = Date.now();
  const prev = cache.lastActivity ? Date.parse(cache.lastActivity) || 0 : 0;
  const newestMs = Math.max(prev, activity.scanAgyActivity());
  if (newestMs > 0) cache.lastActivity = new Date(newestMs).toISOString();
}

function niceBucketName(key, groupName, win) {
  const k = String(key || '').toLowerCase();
  const g = String(groupName || '').toLowerCase();
  const pool = (k.includes('3p') || g.includes('claude') || g.includes('gpt')) ? 'Claude/GPT'
    : (k.includes('gemini') || g.includes('gemini')) ? 'Gemini'
    : null;
  const wLabel = win === 'fiveHour' ? '5h' : win === 'sevenDay' ? 'Weekly' : '';
  if (pool && wLabel) return pool + ' ' + wLabel;
  return String(key || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim()
    .slice(0, 40);
}

function modelFamilyHint(modelStr) {
  const s = String(modelStr || '').toLowerCase();
  if (s.includes('gemini')) return 'gemini';
  if (s.includes('claude') || s.includes('gpt') || s.includes('openai')) return '3p';
  return '';
}

function validResetIso(iso) {
  if (typeof iso !== 'string') return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms > 86400000 ? iso : null; // ignore 1970-01-01 epoch placeholder for untouched pools
}

// entries: [{ key, family, label, kind: 'fiveHour'|'sevenDay', usedPct, resetIso }]
function applyQuotaEntries(entries, now) {
  if (!entries.length) return false;
  const fam = modelFamilyHint(cache.activeModel);
  const choose = (kind) => {
    const list = entries.filter((e) => e.kind === kind);
    if (!list.length) return null;
    if (fam) {
      const matched = list.filter((e) => e.family === fam || e.key.toLowerCase().includes(fam));
      if (matched.length) return matched.sort((a, b2) => b2.usedPct - a.usedPct)[0];
    }
    const used = list.filter((e) => e.usedPct > 0);
    if (used.length) return used.sort((a, b2) => b2.usedPct - a.usedPct)[0];
    const gem = list.find((e) => e.family === 'gemini');
    return gem || list[0];
  };
  const f = choose('fiveHour'), s = choose('sevenDay');
  cache.fiveHour = f ? f.usedPct : null;
  cache.sevenDay = s ? s.usedPct : null;
  cache.resets = { fiveHour: f ? f.resetIso : null, sevenDay: s ? s.resetIso : null };
  cache.fetchedAt = new Date(now).toISOString();
  cache.models = entries.map((e) => ({ name: e.label, pct: e.usedPct, reset: e.resetIso }));
  cache.breakdown = entries.map((e) => ({ name: e.label, pct: e.usedPct }));
  const lastH = hist[hist.length - 1];
  const changed = !lastH || (now - lastH.t >= 30000) ||
    Math.abs((cache.fiveHour || 0) - (lastH.f || 0)) >= 0.5 ||
    Math.abs((cache.sevenDay || 0) - (lastH.s || 0)) >= 0.5;
  if (changed) pushSample(hist, now, cache.fiveHour, cache.sevenDay, cache.resets);
  cache.eta = etaFor(hist, cache.fiveHour, cache.sevenDay, cache.resets);
  cache.state = 'ok'; cache.message = ''; lastAttemptOk = true;
  try { // remember last good reading across restarts (numbers only, no tokens or emails)
    fs.writeFileSync(LAST_AGY_USAGE_FILE, JSON.stringify({
      fiveHour: cache.fiveHour, sevenDay: cache.sevenDay, resets: cache.resets,
      fetchedAt: cache.fetchedAt, breakdown: cache.breakdown, models: cache.models,
      eta: cache.eta, planTier: cache.planTier,
    }));
  } catch (_) {}
  return true;
}

// `agy usage --json` (CLI v1.5.22+): zero tokens, no conversation started.
function refreshUsage() {
  return new Promise((resolve) => {
    execFile(AGY_BIN, ['usage', '--json'], { timeout: 15000, windowsHide: true, maxBuffer: 512 * 1024 }, (err, out, stderr) => {
      if (err) {
        lastAttemptOk = false;
        const msg = String((stderr || err.message || '')).trim();
        if (err.code === 'ENOENT') {
          if (!cache.fetchedAt) { cache.state = 'nodata'; cache.message = 'agy CLI not found'; }
        } else if (/auth|login|sign.?in|credential/i.test(msg)) {
          cache.state = 'relogin'; cache.message = 'agy auth required';
        } else {
          if (!cache.fetchedAt) cache.state = 'error';
          cache.message = msg.slice(0, 120) || 'agy usage failed';
        }
        return resolve();
      }
      let j = null;
      try { j = JSON.parse(String(out || '').trim()); } catch (_) {}
      const groups = j && j.command && j.command.data && Array.isArray(j.command.data.groups) ? j.command.data.groups : null;
      if (!groups) {
        lastAttemptOk = false;
        if (!cache.fetchedAt) { cache.state = 'nodata'; cache.message = 'no quota groups'; }
        return resolve();
      }
      const now = Date.now(), entries = [];
      for (const grp of groups) {
        const gName = grp && typeof grp.name === 'string' ? grp.name : '';
        const buckets = grp && Array.isArray(grp.buckets) ? grp.buckets : [];
        for (const b of buckets) {
          if (!b || typeof b.remaining_fraction !== 'number' || !Number.isFinite(b.remaining_fraction)) continue;
          const usedPct = Math.max(0, Math.min(100, (1 - b.remaining_fraction) * 100));
          const kind = b.window === '5h' || /5h|five.?hour/i.test(b.id || '') ? 'fiveHour' : 'sevenDay';
          const fam = /3p/i.test(b.id || '') || /claude|gpt/i.test(gName) ? '3p'
            : /gemini/i.test(b.id || '') || /gemini/i.test(gName) ? 'gemini' : '';
          entries.push({
            key: String(b.id || gName),
            family: fam,
            label: niceBucketName(b.id, gName, kind),
            kind,
            usedPct,
            resetIso: validResetIso(b.reset_time),
          });
        }
      }
      if (!applyQuotaEntries(entries, now)) {
        lastAttemptOk = false;
        if (!cache.fetchedAt) { cache.state = 'nodata'; cache.message = 'no quota buckets'; }
      }
      resolve();
    });
  });
}

// POST /agy-status body: the agy CLI statusLine payload (quota, context window, model, plan, cost).
function ingestStatus(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return false;
  const now = Date.now();
  const wsDir = b.workspace && typeof b.workspace === 'object' ? (b.workspace.project_dir || b.workspace.current_dir) : '';
  const cwd = (typeof wsDir === 'string' && wsDir) ? wsDir : (typeof b.cwd === 'string' && b.cwd ? b.cwd : '');
  if (cwd) { agyCwd = cwd.slice(0, 500); cache.project = baseName(agyCwd); }
  if (b.model && typeof b.model === 'object') {
    const mn = b.model.display_name || b.model.id;
    if (typeof mn === 'string' && mn) cache.activeModel = mn.slice(0, 80);
  }
  if (typeof b.plan_tier === 'string' && b.plan_tier) cache.planTier = b.plan_tier.slice(0, 40);
  if (b.context_window && typeof b.context_window === 'object' && typeof b.context_window.used_percentage === 'number' && Number.isFinite(b.context_window.used_percentage)) {
    cache.contextPct = Math.max(0, Math.min(100, b.context_window.used_percentage));
  }
  if (b.cost && typeof b.cost === 'object' && typeof b.cost.total_usd === 'number' && Number.isFinite(b.cost.total_usd) && b.cost.total_usd >= 0) {
    cache.costUsd = Math.round(b.cost.total_usd * 10000) / 10000;
  }
  cache.lastActivity = new Date(now).toISOString();

  if (b.quota && typeof b.quota === 'object' && !Array.isArray(b.quota)) {
    const entries = [];
    for (const [k, v] of Object.entries(b.quota)) {
      if (!v || typeof v !== 'object' || v.disabled === true) continue;
      if (typeof v.remaining_fraction !== 'number' || !Number.isFinite(v.remaining_fraction)) continue;
      const usedPct = Math.max(0, Math.min(100, (1 - v.remaining_fraction) * 100));
      let resetIso = validResetIso(v.reset_time);
      if (!resetIso && typeof v.reset_in_seconds === 'number' && Number.isFinite(v.reset_in_seconds) && v.reset_in_seconds > 0) {
        resetIso = new Date(now + v.reset_in_seconds * 1000).toISOString();
      }
      const remSec = typeof v.reset_in_seconds === 'number' && Number.isFinite(v.reset_in_seconds)
        ? v.reset_in_seconds
        : (resetIso ? (Date.parse(resetIso) - now) / 1000 : null);
      let kind = 'sevenDay';
      if (/5h|five.?hour|hourly|short/i.test(k)) kind = 'fiveHour';
      else if (/week|7d/i.test(k)) kind = 'sevenDay';
      else if (remSec != null && remSec <= 6 * 3600) kind = 'fiveHour';
      const fam = /3p|claude|gpt/i.test(k) ? '3p' : /gemini/i.test(k) ? 'gemini' : '';
      entries.push({ key: k, family: fam, label: niceBucketName(k, '', kind), kind, usedPct, resetIso });
    }
    applyQuotaEntries(entries, now);
  }
  return true;
}

// POST /agy-activity body: workspace + model from the global Antigravity hooks.
function ingestActivity(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return false;
  const cwd = (typeof b.cwd === 'string' && b.cwd) ? b.cwd : (typeof b.workspacePath === 'string' && b.workspacePath ? b.workspacePath : '');
  if (cwd) { agyCwd = cwd.slice(0, 500); cache.project = baseName(agyCwd); }
  if (typeof b.model === 'string' && b.model) cache.activeModel = b.model.slice(0, 80);
  cache.lastActivity = new Date().toISOString();
  if (Date.now() - lastScanAt > 5000) {
    try { scanActivity(); } catch (_) {}
  }
  return true;
}

// Public view served by /data.
function snapshot() {
  const age = cache.fetchedAt ? Date.now() - Date.parse(cache.fetchedAt) : Infinity;
  return {
    fiveHour: cache.fiveHour, sevenDay: cache.sevenDay, resets: cache.resets,
    fetchedAt: cache.fetchedAt, lastActivity: cache.lastActivity, project: cache.project,
    breakdown: cache.breakdown, models: cache.models, activity: activity.getActivity(), eta: cache.eta,
    state: cache.state, message: cache.message,
    stale: !lastAttemptOk || age > STALE_MS,
    planTier: cache.planTier, contextPct: cache.contextPct,
    costUsd: cache.costUsd, activeModel: cache.activeModel,
  };
}

const getCwd = () => agyCwd;
const getLastActivity = () => cache.lastActivity;

const { poll: pollAgy, nextPollDelay } = createUsagePoll(refreshUsage, () => cache.fetchedAt);

module.exports = { pollAgy, scanActivity, ingestStatus, ingestActivity, snapshot, getCwd, getLastActivity, nextPollDelay };
