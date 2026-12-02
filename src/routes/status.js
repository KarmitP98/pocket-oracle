'use strict';
// Read-only JSON endpoints and the context event stream used by the phone.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { CLAUDE_DIR, GEMINI_DIR } = require('../config');
const { sendJson } = require('../http-util');
const claude = require('../providers/claude');
const codex = require('../providers/codex');
const agy = require('../providers/antigravity');
const helper = require('../system/helper');
const { gitStatus } = require('../system/git');
const { laptopStats } = require('../system/laptop');
const commit = require('../commit/easy-commit');
const queue = require('../asks/queue');
const contextClients = new Set();
let gitSnapshot = { claude: null, antigravity: null };
let gitRefreshAt = 0;
let gitRefresh = null;

// Legacy top-level Claude fields plus every provider under `providers`; ?provider=codex returns Codex alone.
function data(req, res, query) {
  const codexData = codex.snapshot();
  if (query.get('provider') === 'codex') { sendJson(res, codexData); return; }
  const claudeData = claude.snapshot();
  sendJson(res, { ...claudeData, providers: { claude: claudeData, codex: codexData, antigravity: agy.snapshot() } });
}

function contextSnapshot() {
  let commitStatus = null; try { commitStatus = commit.readCommitStatus(); } catch (_) {}
  queue.expire();
  const { ask, askWaiting } = queue.head(); // oldest first
  const ctx = helper.getCtx();
  const fresh = Date.now() - ctx.t < 5000; // helper alive?
  const clIso = claude.getLastActivity(), agIso = agy.getLastActivity();
  const clTs = clIso ? Date.parse(clIso) || 0 : 0;
  const agTs = agIso ? Date.parse(agIso) || 0 : 0;
  const recentProvider = agTs > clTs ? 'antigravity' : 'claude';
  const devProvider = fresh ? ctx.devProvider : null;
  return {
    app: fresh ? ctx.app : null, devProvider, recentProvider, usageProvider: devProvider || 'claude',
    locked: fresh && ctx.locked, idleSec: fresh ? ctx.idleSec : 0,
    media: fresh ? ctx.media : null, vol: fresh ? ctx.vol : null, helper: fresh,
    git: gitSnapshot.claude, gitByProvider: gitSnapshot,
    commit: commitStatus, ask, askWaiting,
  };
}

function publishContext() {
  const event = 'data: ' + JSON.stringify(contextSnapshot()) + '\n\n';
  for (const res of contextClients) {
    if (res.destroyed || res.writableEnded) { contextClients.delete(res); continue; }
    try { res.write(event); } catch (_) { contextClients.delete(res); }
  }
}

function refreshGit() {
  if (gitRefresh || Date.now() - gitRefreshAt < 10000) return;
  gitRefreshAt = Date.now();
  gitRefresh = Promise.all([gitStatus(claude.getProjectCwd()), gitStatus(agy.getCwd())])
    .then(([gitClaude, gitAgy]) => {
      gitSnapshot = { claude: gitClaude, antigravity: gitAgy };
      publishContext();
    })
    .catch(() => {})
    .finally(() => { gitRefresh = null; });
}

helper.onContext(() => {
  publishContext();
  refreshGit();
});

function context(req, res) {
  sendJson(res, contextSnapshot());
  refreshGit();
}

function contextEvents(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  });
  res.write('retry: 1000\n\n');
  contextClients.add(res);
  res.write('data: ' + JSON.stringify(contextSnapshot()) + '\n\n');
  refreshGit();
  req.on('close', () => contextClients.delete(res));
}

const keepAlive = setInterval(() => {
  for (const res of contextClients) {
    if (res.destroyed || res.writableEnded) contextClients.delete(res);
    else res.write(': keepalive\n\n');
  }
}, 25000);
if (keepAlive.unref) keepAlive.unref();

function skills(req, res) {
  const hasSkill = (...dirs) => dirs.some((d) => fs.existsSync(path.join(d, 'easy-commit', 'SKILL.md')));
  const agentsSkills = path.join(os.homedir(), '.agents', 'skills');
  const claudeInstalled = hasSkill(path.join(CLAUDE_DIR, 'skills'));
  const agyInstalled = hasSkill(agentsSkills, path.join(GEMINI_DIR, 'antigravity', 'skills'));
  const codexInstalled = hasSkill(agentsSkills, path.join(os.homedir(), '.codex', 'skills'));
  sendJson(res, {
    env: fs.existsSync(CLAUDE_DIR) ? 'claude-code' : null,
    skills: [{ name: 'easy-commit', installed: claudeInstalled }],
    byProvider: {
      antigravity: [{ name: 'easy-commit', installed: agyInstalled }],
      codex: [{ name: 'easy-commit', installed: codexInstalled }],
      claude: [{ name: 'easy-commit', installed: claudeInstalled }],
    },
  });
}

function laptop(req, res) {
  laptopStats().then((s) => sendJson(res, s)).catch(() => { res.writeHead(500).end('{}'); });
}

module.exports = [
  { method: 'GET', path: '/data', handler: data },
  { method: 'GET', path: '/context', handler: context },
  { method: 'GET', path: '/context-events', handler: contextEvents },
  { method: 'GET', path: '/skills', handler: skills },
  { method: 'GET', path: '/laptop', handler: laptop },
];
