'use strict';
// POST actions the phone triggers on the laptop. All panel-gated; inputs strictly whitelisted.
const { sendStatus, readJsonBody } = require('../http-util');
const { openTaskMgr, mediaKey, openRelogin, endProcess } = require('../system/actions');
const helper = require('../system/helper');
const agy = require('../providers/antigravity');
const { resolveCurrentWorkspace } = require('../system/workspace');
const commit = require('../commit/easy-commit');

const SMALL_BODY = 200;

module.exports = [
  { method: 'POST', path: '/open-taskmgr', panel: true, handler: (req, res) => { openTaskMgr(); sendStatus(res, 204); } },
  { method: 'POST', path: '/end-process', panel: true, handler: (req, res) => {
    readJsonBody(req, SMALL_BODY, (b) => {
      const ctx = helper.getCtx();
      const pid = helper.getForegroundPid();
      if (!ctx.helper || ctx.locked || !ctx.app || !pid) { sendStatus(res, 409); return; }
      if (b && typeof b.app === 'string' && b.app && b.app !== ctx.app) { sendStatus(res, 409); return; }
      sendStatus(res, endProcess(pid, ctx.app).code);
    });
  } },
  { method: 'POST', path: '/relogin', panel: true, handler: (req, res) => { openRelogin(); sendStatus(res, 204); } },
  { method: 'POST', path: '/volume', panel: true, handler: (req, res) => {
    readJsonBody(req, SMALL_BODY, (b) => sendStatus(res, helper.sendVolume(b) ? 204 : 400));
  } },
  { method: 'POST', path: '/media', panel: true, handler: (req, res) => {
    readJsonBody(req, SMALL_BODY, (b) => sendStatus(res, mediaKey(b && b.action) ? 204 : 400));
  } },
  { method: 'POST', path: '/seek', panel: true, handler: (req, res) => {
    readJsonBody(req, SMALL_BODY, (b) => sendStatus(res, helper.sendSeek(b) ? 204 : 400));
  } },
  { method: 'POST', path: '/device', panel: true, handler: (req, res) => {
    readJsonBody(req, 512, (b) => sendStatus(res, helper.sendDevice(b) ? 204 : 400));
  } },
  { method: 'POST', path: '/run-skill', panel: true, handler: (req, res) => {
    readJsonBody(req, SMALL_BODY, (b) => {
      const provider = (b && b.provider != null) ? b.provider : 'claude';
      const ctx = helper.getCtx();
      const cwd = resolveCurrentWorkspace({ agy, focusedProvider: ctx.devProvider });
      const result = commit.runEasyCommit(b && b.action, cwd, ctx.app, provider);
      sendStatus(res, result.code);
    });
  } },
  { method: 'POST', path: '/commit-close', panel: true, handler: (req, res) => { commit.closeCommit(); sendStatus(res, 204); } },
];
