'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');
const { createInterface } = require('node:readline');

let cachedCodexExe = null;

function discoverWindowsAppsCodex() {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-Command',
      '(Get-AppxPackage OpenAI.Codex -ErrorAction SilentlyContinue | Select-Object -First 1).InstallLocation'],
      { windowsHide: true, timeout: 5000 }, (err, out) => {
        if (err) return resolve(null);
        const dir = String(out || '').trim();
        if (!dir) return resolve(null);
        const candidate = path.join(dir, 'app', 'resources', 'codex.exe');
        try { if (fs.existsSync(candidate)) return resolve(candidate); } catch (_) {}
        resolve(null);
      });
  });
}

function readCodexUsageOnce(executable, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn(executable, ['app-server', '--listen', 'stdio://'], {
      windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
    });
    const lines = createInterface({ input: child.stdout });
    const timeout = setTimeout(() => finish('error', 'Codex request timed out'), timeoutMs);
    let finished = false;
    let expectedId = 1;

    function finish(state, message, usage, code) {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      lines.close();
      child.stdin.destroy();
      child.kill();
      resolve({ state, message, code, ...usage });
    }
    function send(method, id, params) {
      child.stdin.write(JSON.stringify({ method, id, params }) + '\n');
    }

    child.once('error', (error) => finish('error',
      error.code === 'ENOENT' ? 'Codex CLI not found' : 'Could not start Codex CLI', undefined, error.code));
    child.once('close', () => finish('error', 'Codex App Server closed'));
    child.stdin.on('error', () => finish('error', 'Codex App Server connection failed'));
    lines.on('line', (line) => {
      let reply;
      try { reply = JSON.parse(line); } catch (_) { return; }
      if (reply?.id !== expectedId || reply.method) return;
      if (reply.error || !reply.result) {
        const authError = /\b(401|unauthorized|not logged in|not signed in)\b|(?:chatgpt|openai).*(?:authentication|auth) is required/i;
        if (expectedId > 1 && authError.test(reply.error?.message || '')) finish('relogin', 'Sign in to Codex');
        else finish('error', 'Codex quota request failed');
        return;
      }
      if (expectedId === 1) {
        expectedId = 2;
        send('initialized', undefined, {});
        send('account/read', 2, { refreshToken: false });
      } else if (expectedId === 2) {
        const type = reply.result.account?.type;
        if (!type) return finish('relogin', 'Sign in to Codex');
        if (type === 'apiKey' || type === 'amazonBedrock') return finish('nodata', 'Use ChatGPT sign-in');
        expectedId = 3;
        send('account/rateLimits/read', 3);
      } else {
        const usage = normalizeRateLimits(reply.result);
        const hasUsage = usage.fiveHour !== null || usage.sevenDay !== null || usage.models.length > 0;
        if (hasUsage) finish('ok', '', usage);
        else finish('nodata', 'No Codex quota data');
      }
    });
    send('initialize', 1, { clientInfo: { name: 'pocket_oracle', version: '1.0.0' } });
  });
}

async function readCodexUsage(executable = process.env.CODEX_EXE || '', timeoutMs = 15000) {
  const explicit = Boolean(executable);
  const target = executable || cachedCodexExe || 'codex.exe';
  let result = await readCodexUsageOnce(target, timeoutMs);
  if (!explicit && result.code === 'ENOENT') {
    cachedCodexExe = null;
    const discovered = await discoverWindowsAppsCodex();
    if (discovered) {
      cachedCodexExe = discovered;
      result = await readCodexUsageOnce(discovered, timeoutMs);
    }
  }
  const { code, ...clean } = result;
  return clean;
}

function normalizeRateLimits(result) {
  const buckets = result.rateLimitsByLimitId || {};
  const primary = buckets.codex || result.rateLimits;
  function windows(bucket) {
    return [bucket?.primary, bucket?.secondary].filter((window) => Number.isFinite(window?.usedPercent));
  }
  function reset(window) {
    if (!Number.isFinite(window?.resetsAt)) return null;
    const date = new Date(window.resetsAt * 1000);
    return Number.isFinite(date.getTime()) ? date.toISOString() : null;
  }
  const main = windows(primary);
  const fiveHour = main.find((window) => window.windowDurationMins === 300);
  const sevenDay = main.find((window) => window.windowDurationMins === 10080);
  const models = [];
  function addDetails(bucket, id, entries) {
    for (const window of entries) {
      models.push({
        name: bucket.limitName || id,
        minutes: window.windowDurationMins ?? null,
        pct: window.usedPercent,
        reset: reset(window),
      });
    }
  }
  const mainId = primary?.limitId || 'codex';
  if (primary) addDetails(primary, mainId, main.filter((window) => window !== fiveHour && window !== sevenDay));
  for (const [id, bucket] of Object.entries(buckets)) {
    if (bucket && bucket !== primary && (bucket.limitId || id) !== mainId) addDetails(bucket, id, windows(bucket));
  }
  return {
    fiveHour: fiveHour?.usedPercent ?? null, sevenDay: sevenDay?.usedPercent ?? null,
    resets: { fiveHour: reset(fiveHour), sevenDay: reset(sevenDay) }, models,
  };
}

module.exports = { readCodexUsage };
