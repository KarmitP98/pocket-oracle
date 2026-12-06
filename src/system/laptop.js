'use strict';
// Laptop vitals: CPU % (delta between samples), memory, uptime, battery (cached 20s).
// One shared sample serves every caller (GET /laptop from any device, the stream sampler): a fresh one is taken
// at most every SAMPLE_MS, so many clients can't shrink the CPU window into noise or multiply the work.
const os = require('os');
const { execFile } = require('child_process');

const SAMPLE_MS = 4000;
let prevCpu = null, batteryCache = { t: 0, v: null };
let last = null, lastAt = 0, inFlight = null;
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

async function sample() {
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

function laptopStats() {
  if (last && Date.now() - lastAt < SAMPLE_MS) return Promise.resolve(last);
  if (!inFlight) {
    inFlight = sample()
      .then((s) => { last = s; lastAt = Date.now(); return s; })
      .finally(() => { inFlight = null; });
  }
  return inFlight;
}

module.exports = { laptopStats };
