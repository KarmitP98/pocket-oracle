'use strict';
// Separate foreground-event and metric helpers keep screen switches clear of blocking media reads.
// Volume commands go the other way through VOL_CMD_FILE, which the helper applies.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { EventEmitter } = require('events');
const { SCRIPTS_DIR, VOL_CMD_FILE } = require('../config');

const PROVIDERS = ['claude', 'codex', 'antigravity'];
const events = new EventEmitter();
let foregroundOnline = false;
let ctx = {
  app: null, pid: null, hwnd: null, windowId: null, windowTitle: null, devProvider: null, locked: false, idleSec: 0,
  media: null, vol: null, mic: false, cam: false,
  micMuted: false, camOff: false, camName: 'Camera', devices: { out: [], in: [] }, t: 0,
};

function startChild(extraArgs, foregroundOnly) {
  const ps = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
    path.join(SCRIPTS_DIR, 'ctx-helper.ps1'), '-ParentPid', String(process.pid), '-CmdFile', VOL_CMD_FILE, ...extraArgs], { windowsHide: true });
  let buf = '';
  ps.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      try {
        const j = JSON.parse(line);
        if (foregroundOnly && j.type !== 'foreground') continue;
        if (!foregroundOnly && j.type !== 'metrics') continue;
        const dp = PROVIDERS.includes(j.devProvider) ? j.devProvider : null;
        const normDevs = (arr) => Array.isArray(arr)
          ? arr.filter((x) => x && typeof x.id === 'string' && typeof x.name === 'string')
            .map((x) => ({ id: x.id, name: x.name, active: !!x.active }))
          : [];
        if (foregroundOnly) {
          const pid = Number.isInteger(j.pid) && j.pid > 0 ? j.pid : null;
          const hwnd = typeof j.hwnd === 'string' && /^-?[1-9]\d{0,18}$/.test(j.hwnd) ? j.hwnd : null;
          const sameWindow = foregroundOnline && ctx.pid === pid && ctx.hwnd === hwnd;
          const windowId = pid && hwnd ? (sameWindow ? ctx.windowId : randomUUID()) : null;
          ctx = {
            ...ctx, app: j.app || null, pid, hwnd, windowId,
            windowTitle: j.windowTitle || null, devProvider: dp, locked: !!j.locked, idleSec: j.idleSec || 0, t: Date.now(),
          };
          foregroundOnline = true;
        } else {
          ctx = {
            ...ctx,
            idleSec: j.idleSec || 0, media: j.media || null, vol: j.vol || null,
            mic: !!j.mic, cam: !!j.cam,
            micMuted: !!j.micMuted, camOff: !!j.camOff,
            camName: typeof j.camName === 'string' && j.camName ? j.camName : 'Camera',
            devices: j.devices && typeof j.devices === 'object'
              ? { out: normDevs(j.devices.out), in: normDevs(j.devices.in) }
              : ctx.devices,
            t: Date.now(),
          };
        }
        events.emit('context', ctx);
      } catch (_) {}
    }
  });
  ps.on('exit', () => {
    if (foregroundOnly) { foregroundOnline = false; events.emit('context', ctx); }
    setTimeout(() => startChild(extraArgs, foregroundOnly), 5000);
  }); // restart if it dies
  ps.on('error', () => {});
}

function startHelper() {
  startChild([], false); // media, volume, and idle snapshots
  startChild(['-ForegroundOnly'], true); // isolated from media reads so screen changes cannot wait on them
}

// Strict whitelist: set <0-100> | up | down | mute.
function sendVolume(body) {
  let c = null;
  if (body && body.action === 'set' && Number.isInteger(body.level) && body.level >= 0 && body.level <= 100) c = { action: 'set', level: body.level };
  else if (body && ['up', 'down', 'mute'].includes(body.action)) c = { action: body.action };
  if (!c) return false;
  try { fs.writeFileSync(VOL_CMD_FILE, JSON.stringify(c)); return true; } catch (_) { return false; }
}

// Strict whitelist: seek <finite seconds 0..86400>; the helper clamps to the track length.
function sendSeek(body) {
  if (!body || typeof body.pos !== 'number' || !Number.isFinite(body.pos) || body.pos < 0 || body.pos > 86400) return false;
  try { fs.writeFileSync(VOL_CMD_FILE, JSON.stringify({ action: 'seek', pos: body.pos })); return true; } catch (_) { return false; }
}

// Strict whitelist: mic toggle, cam toggle, or switching default out/in audio endpoint to a known device id.
function sendDevice(body) {
  if (!body || typeof body !== 'object') return false;
  let c = null;
  if (body.kind === 'mic' && body.action === 'toggle') c = { action: 'mic-mute' };
  else if (body.kind === 'cam' && body.action === 'toggle') c = { action: 'cam-toggle' };
  else if ((body.kind === 'out' || body.kind === 'in') && typeof body.id === 'string') {
    const list = (ctx.devices && ctx.devices[body.kind]) || [];
    if (list.some((d) => d.id === body.id)) c = { action: 'set-device', id: body.id };
  }
  if (!c) return false;
  try { fs.writeFileSync(VOL_CMD_FILE, JSON.stringify(c)); return true; } catch (_) { return false; }
}

const getCtx = () => foregroundOnline ? { ...ctx, t: Date.now() } : ctx;
const getForegroundContext = () => foregroundOnline ? ctx : null;

module.exports = { startHelper, sendVolume, sendSeek, sendDevice, getCtx, getForegroundContext, onContext: (fn) => events.on('context', fn) };
