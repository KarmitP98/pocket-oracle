'use strict';
// Fixed laptop actions the phone can trigger. No caller-supplied command strings.
const path = require('path');
const { execFile } = require('child_process');
const { SCRIPTS_DIR } = require('../config');

function openTaskMgr() {
  execFile('cmd.exe', ['/c', 'start', '', 'taskmgr.exe'], { windowsHide: true }, () => {});
}

function mediaKey(action) {
  if (!['playpause', 'next', 'prev'].includes(action)) return false;
  execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(SCRIPTS_DIR, 'mediakey.ps1'), '-Action', action],
    { windowsHide: true, timeout: 8000 }, () => {});
  return true;
}

// Opens a visible terminal that runs `claude auth login` and stays open (cmd /k) so the interactive login can
// complete on the laptop.
function openRelogin() {
  execFile('cmd.exe', ['/c', 'start', 'Claude login', 'cmd', '/k', 'claude', 'auth', 'login'], { windowsHide: true }, () => {});
}

const PROTECTED_APPS = new Set([
  'dwm', 'csrss', 'winlogon', 'lsass', 'svchost', 'smss', 'services',
  'lockapp', 'logonui', 'searchhost', 'shellexperiencehost', 'startmenuexperiencehost',
  'system', 'idle', 'applicationframehost',
]);

function closeWindow({ pid, hwnd, app }, callback) {
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid || !hwnd) { callback(409); return; }
  const name = String(app || '').trim().toLowerCase().replace(/\.exe$/, '');
  if (!name || PROTECTED_APPS.has(name)) { callback(403); return; }
  execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File',
    path.join(SCRIPTS_DIR, 'close-window.ps1'), '-ExpectedPid', String(pid), '-ExpectedHwnd', hwnd,
    ...(name === 'explorer' ? ['-ExplorerFolderOnly'] : [])],
  { windowsHide: true, timeout: 8000 }, (err) => {
    if (!err) { callback(204); return; }
    if (err.code === 3) { callback(409); return; }
    if (err.code === 4) { callback(403); return; }
    callback(err.killed ? 504 : 500);
  });
}

module.exports = { openTaskMgr, mediaKey, openRelogin, closeWindow };
