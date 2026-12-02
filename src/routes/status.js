'use strict';
// Read-only JSON endpoints polled by the phone.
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

// Legacy top-level Claude fields plus every provider under `providers`; ?provider=codex returns Codex alone.
function data(req, res, query) {
  const codexData = codex.snapshot();
  if (query.get('provider') === 'codex') { sendJson(res, codexData); return; }
  const claudeData = claude.snapshot();
  sendJson(res, { ...claudeData, providers: { claude: claudeData, codex: codexData, antigravity: agy.snapshot() } });
}

function context(req, res) {
  let commitStatus = null; try { commitStatus = commit.readCommitStatus(); } catch (_) {}
  queue.expire();
  const { ask, askWaiting } = queue.head(); // oldest first
  Promise.all([gitStatus(claude.getProjectCwd()), gitStatus(agy.getCwd())]).then(([gitClaude, gitAgy]) => {
    const ctx = helper.getCtx();
    const fresh = Date.now() - ctx.t < 5000; // helper alive?
    const clIso = claude.getLastActivity(), agIso = agy.getLastActivity();
    const clTs = clIso ? Date.parse(clIso) || 0 : 0;
    const agTs = agIso ? Date.parse(agIso) || 0 : 0;
    const recentProvider = agTs > clTs ? 'antigravity' : 'claude';
    const devProvider = fresh ? ctx.devProvider : null;
    sendJson(res, {
      app: fresh ? ctx.app : null, devProvider, recentProvider, usageProvider: devProvider || 'claude',
      locked: fresh && ctx.locked, idleSec: fresh ? ctx.idleSec : 0,
      media: fresh ? ctx.media : null, vol: fresh ? ctx.vol : null, helper: fresh,
      git: gitClaude, gitByProvider: { claude: gitClaude, antigravity: gitAgy },
      commit: commitStatus, ask, askWaiting,
    });
  });
}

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
  { method: 'GET', path: '/skills', handler: skills },
  { method: 'GET', path: '/laptop', handler: laptop },
];
