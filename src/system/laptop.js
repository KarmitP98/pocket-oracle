'use strict';
// Laptop vitals on demand: CPU % (delta between calls), memory, uptime, battery (cached 20s).
const os = require('os');
const { execFile } = require('child_process');

let prevCpu = null, batteryCache = { t: 0, v: null };
const cpuSnap = () => os.cpus().reduce((a, c) => {
  const t = c.times; a.idle += t.idle; a.total += t.user + t.nice + t.sys + t.idle + t.irq; return a;
}, { idle: 0, total: 0 });

function battery() {
  return new Promise((resolve) => {
    if (Date.now() - batteryCache.t < 20000) return resolve(batteryCache.v);
    execFile('powershell.exe', ['-NoProfile', '-Command',
      'Get-CimInstance Win32_Battery | Select-Object EstimatedChargeRemaining,BatteryStatus | ConvertTo-Json -Compress'],
      { timeout: 8000, windowsHide: true }, (err, out) => {
        let v = null;
        try {
          const b = JSON.parse(out);
          if (b && typeof b.EstimatedChargeRemaining === 'number')
            v = { pct: b.EstimatedChargeRemaining, charging: [2, 6, 7, 8, 9, 11].includes(b.BatteryStatus) };
        } catch (_) {}
        batteryCache = { t: Date.now(), v }; resolve(v);
      });
  });
}

async function laptopStats() {
  const a = prevCpu || cpuSnap();
  if (!prevCpu) await new Promise((r) => setTimeout(r, 500));
  const b = cpuSnap(); prevCpu = b;
  const dt = b.total - a.total, di = b.idle - a.idle;
  return {
    cpu: dt > 0 ? Math.round((1 - di / dt) * 100) : null,
    mem: { total: os.totalmem(), free: os.freemem() },
    uptime: os.uptime(), battery: await battery(),
  };
}

module.exports = { laptopStats };
