'use strict';
// Read-only JSON endpoints and the context event stream used by the phone.
const { sendJson } = require('../http-util');
const claude = require('../providers/claude');
const codex = require('../providers/codex');
const agy = require('../providers/antigravity');
const helper = require('../system/helper');
const { gitStatus } = require('../system/git');
const { laptopStats } = require('../system/laptop');
const { listSkillsByProvider } = require('../system/skills');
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
  const foreground = helper.getForegroundContext();
  const fresh = Date.now() - ctx.t < 5000; // helper alive?
  const clIso = claude.getLastActivity(), agIso = agy.getLastActivity();
  const clTs = clIso ? Date.parse(clIso) || 0 : 0;
  const agTs = agIso ? Date.parse(agIso) || 0 : 0;
  const recentProvider = agTs > clTs ? 'antigravity' : 'claude';
  const devProvider = fresh ? ctx.devProvider : null;
  return {
    app: fresh ? ctx.app : null, windowTitle: fresh ? ctx.windowTitle : null, devProvider, recentProvider, usageProvider: devProvider || 'claude',
    windowId: foreground && !foreground.locked && foreground.app ? foreground.windowId : null,
    locked: fresh && ctx.locked, idleSec: fresh ? ctx.idleSec : 0,
    media: fresh ? ctx.media : null, vol: fresh ? ctx.vol : null,
    mic: fresh && !!ctx.mic, cam: fresh && !!ctx.cam,
    micMuted: fresh && !!ctx.micMuted, camOff: fresh && !!ctx.camOff,
    camName: fresh ? ctx.camName : null,
    devices: fresh ? ctx.devices : { out: [], in: [] },
    helper: fresh,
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
  sendJson(res, listSkillsByProvider());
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
