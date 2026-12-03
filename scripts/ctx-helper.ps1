# Long-running helper: prints one JSON line per second with the foreground app name,
# usage/dev provider, idle seconds, now-playing media and system volume. Also applies volume commands
# dropped in $CmdFile by the server (set / up / down / mute).
# Only Windows Terminal titles are checked locally against fixed Pocket Oracle tags; titles and paths are never emitted.
# Exits when the parent node process is gone.
param([int]$ParentPid = 0, [string]$CmdFile = '', [switch]$ForegroundOnly)
$ErrorActionPreference = 'SilentlyContinue'

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
public class W {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder text, int size);
  public static string TerminalTitle(IntPtr h) {
    StringBuilder text = new StringBuilder(64);
    GetWindowText(h, text, text.Capacity);
    return text.ToString();
  }
  [StructLayout(LayoutKind.Sequential)] public struct LII { public uint cb; public uint t; }
  [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LII p);
  [DllImport("kernel32.dll")] public static extern uint GetTickCount();
  public static uint IdleMs() { LII l = new LII(); l.cb = (uint)Marshal.SizeOf(l); GetLastInputInfo(ref l); return GetTickCount() - l.t; }
}
public static class ForegroundWatcher {
  const uint EVENT_SYSTEM_FOREGROUND = 3;
  static readonly AutoResetEvent changed = new AutoResetEvent(false);
  delegate void WinEventDelegate(IntPtr hook, uint eventType, IntPtr hwnd, int objectId, int childId, uint thread, uint time);
  static readonly WinEventDelegate callback = OnForeground;
  static IntPtr hook;
  [StructLayout(LayoutKind.Sequential)] struct Point { public int x, y; }
  [StructLayout(LayoutKind.Sequential)] struct Message { public IntPtr hwnd; public uint message; public UIntPtr wParam; public IntPtr lParam; public uint time; public Point point; }
  [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr module, WinEventDelegate callback, uint process, uint thread, uint flags);
  [DllImport("user32.dll")] static extern int GetMessage(out Message message, IntPtr hwnd, uint min, uint max);
  [DllImport("user32.dll")] static extern bool TranslateMessage(ref Message message);
  [DllImport("user32.dll")] static extern IntPtr DispatchMessage(ref Message message);
  static void OnForeground(IntPtr h, uint e, IntPtr hwnd, int obj, int child, uint thread, uint time) { changed.Set(); }
  public static void Start() {
    var t = new Thread(() => {
      hook = SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, IntPtr.Zero, callback, 0, 0, 0);
      Message message;
      while (GetMessage(out message, IntPtr.Zero, 0, 0) > 0) { TranslateMessage(ref message); DispatchMessage(ref message); }
    });
    t.IsBackground = true;
    t.Start();
  }
  public static bool Changed(int timeoutMs) { return changed.WaitOne(timeoutMs); }
}

[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IAudioEndpointVolume {
  int f0(); int f1(); int f2(); int f3();
  int SetMasterVolumeLevelScalar(float fLevel, Guid ctx);
  int f5();
  int GetMasterVolumeLevelScalar(out float pfLevel);
  int f7(); int f8(); int f9(); int f10();
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid ctx);
  int GetMute(out bool pbMute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMMDevice { int Activate(ref Guid id, int clsCtx, IntPtr p, out IAudioEndpointVolume aev); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IMMDeviceEnumerator { int f0(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice dev); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] public class MMDeviceEnumeratorCom { }
public class Audio {
  static IAudioEndpointVolume V() {
    IMMDeviceEnumerator en = (IMMDeviceEnumerator)(new MMDeviceEnumeratorCom());
    IMMDevice dev; en.GetDefaultAudioEndpoint(0, 1, out dev);
    Guid iid = typeof(IAudioEndpointVolume).GUID; IAudioEndpointVolume v; dev.Activate(ref iid, 23, IntPtr.Zero, out v); return v;
  }
  public static int Get() { float f; V().GetMasterVolumeLevelScalar(out f); return (int)Math.Round(f * 100); }
  public static void Set(int pct) { V().SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(100, pct)) / 100f, Guid.Empty); }
  public static bool Muted() { bool b; V().GetMute(out b); return b; }
  public static void Mute(bool b) { V().SetMute(b, Guid.Empty); }
}
"@

function Get-Media {
  if (-not $mgr) { return $null }
  try {
    $s = $mgr.GetCurrentSession()
    if (-not $s) { return $null }
    $p = Await ($s.TryGetMediaPropertiesAsync()) $propType
    $tl = $s.GetTimelineProperties()
    $pb = $s.GetPlaybackInfo()
    $status = [string]$pb.PlaybackStatus
    $rate = if ($null -ne $pb.PlaybackRate -and $pb.PlaybackRate -gt 0) { [double]$pb.PlaybackRate } else { 1.0 }
    $end = ($tl.EndTime - $tl.StartTime).TotalSeconds
    # Sources (Chrome/YouTube) only refresh Position on seek/state change; Position is the value at
    # LastUpdatedTime, so project it forward to now while playing.
    $pos = ($tl.Position - $tl.StartTime).TotalSeconds
    if ($status -eq 'Playing' -and $tl.LastUpdatedTime.Year -gt 1970) {
      $el = ([DateTimeOffset]::UtcNow - $tl.LastUpdatedTime).TotalSeconds
      if ($el -gt 0) { $pos += $el * $rate }
    }
    if ($pos -lt 0) { $pos = 0 }
    if ($end -gt 0 -and $pos -gt $end) { $pos = $end }
    return @{
      title = $p.Title; artist = $p.Artist; album = $p.AlbumTitle; status = $status
      pos = [math]::Round($pos, 2); end = [math]::Round($end); rate = [math]::Round($rate, 3)
    }
  } catch { return $null }
}

function Get-Vol {
  try { return @{ level = [Audio]::Get(); muted = [Audio]::Muted() } } catch { return $null }
}

# Fixed whitelist of volume commands: set <0-100> | up | down | mute (toggle)
function Apply-Cmd($c) {
  try {
    switch ($c.action) {
      'set'  { $l = [int]$c.level; [Audio]::Set($l); if ($l -gt 0) { [Audio]::Mute($false) } }
      'up'   { [Audio]::Set([Audio]::Get() + 5); [Audio]::Mute($false) }
      'down' { [Audio]::Set([Audio]::Get() - 5) }
      'mute' { [Audio]::Mute(-not [Audio]::Muted()) }
      'seek' {
        # seek <seconds>: absolute position in the current media session, clamped to its length
        $s = $mgr.GetCurrentSession()
        if ($s) {
          $tl = $s.GetTimelineProperties()
          $t = [double]$c.pos
          $e = ($tl.EndTime - $tl.StartTime).TotalSeconds
          if ($e -gt 0 -and $t -gt $e) { $t = $e }
          if ($t -lt 0) { $t = 0 }
          $ticks = [long][math]::Round(($tl.StartTime.TotalSeconds + $t) * 10000000)
          [void](Await ($s.TryChangePlaybackPositionAsync($ticks)) ([bool]))
        }
      }
    }
  } catch {}
}

$termHosts = @('windowsterminal', 'wt', 'cmd', 'powershell', 'pwsh', 'conhost', 'code', 'cursor', 'alacritty', 'wezterm-gui', 'mintty')
# The costly Win32_Process ancestry scan (only reached for a generic terminal/editor) is cached per
# foreground pid and only re-runs on a pid change or after this window, so it never fires every poll.
$DEV_REFRESH_MS = 10000
$script:cimPid = -1; $script:cimAt = 0; $script:cimProv = $null

function Get-DirectDevProvider($fgHwnd, $fgProc) {
  if (-not $fgProc) { return $null }
  $fgApp = $fgProc.ProcessName
  if (-not $fgApp) { return $null }
  $la = $fgApp.ToLowerInvariant()
  if ($la -eq 'antigravity' -or $la -eq 'agy') { return 'antigravity' }
  if ($la -eq 'codex' -or ($la -eq 'chatgpt' -and $fgProc.Path -match '\\WindowsApps\\OpenAI\.Codex_[^\\]+\\app\\ChatGPT\.exe$')) { return 'codex' }
  if ($la -eq 'claude') { return 'claude' }
  if ($la -eq 'windowsterminal') {
    switch ([W]::TerminalTitle($fgHwnd)) {
      'Pocket Oracle Codex' { return 'codex' }
      'Pocket Oracle Claude' { return 'claude' }
      'Pocket Oracle Antigravity' { return 'antigravity' }
    }
  }
  return $null
}

function Get-DevProvider($fgHwnd, $fgPid, $fgProc) {
  $direct = Get-DirectDevProvider $fgHwnd $fgProc
  if ($direct) { return $direct }
  if (-not $fgProc -or -not $fgProc.ProcessName) { return $null }
  $la = $fgProc.ProcessName.ToLowerInvariant()
  if ($termHosts -notcontains $la) { return $null }
  # Generic terminal/editor: this is the only path that enumerates the process table. Serve a cached
  # result for the same foreground pid until DEV_REFRESH_MS elapses, so the scan runs at most once per
  # window instead of on every poll.
  $now = [Environment]::TickCount64
  if ($fgPid -eq $script:cimPid -and ($now - $script:cimAt) -lt $DEV_REFRESH_MS) { return $script:cimProv }
  $script:cimPid = $fgPid; $script:cimAt = $now; $script:cimProv = $null
  try {
    # Fast path: skip CIM query if no agent CLI is running at all.
    $targets = @(Get-Process -Name agy, claude, codex -ErrorAction SilentlyContinue)
    if ($targets.Count -eq 0) { return $null }
    # One snapshot, bounded by a timeout so a WMI stall can never block the emit loop.
    $procs = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name -OperationTimeoutSec 3
    $parentMap = @{}
    foreach ($p in $procs) { $parentMap[[int]$p.ProcessId] = [int]$p.ParentProcessId }
    $hasAgy = $false; $hasClaude = $false; $hasCodex = $false
    foreach ($p in $procs) {
      $pn = [string]$p.Name
      $isAgy = $pn -ieq 'agy.exe' -or $pn -ieq 'agy'
      $isClaude = $pn -ieq 'claude.exe' -or $pn -ieq 'claude'
      $isCodex = $pn -ieq 'codex.exe' -or $pn -ieq 'codex'
      if (-not $isAgy -and -not $isClaude -and -not $isCodex) { continue }
      $cur = [int]$p.ProcessId
      for ($d = 0; $d -lt 12; $d++) {
        if ($cur -eq $fgPid) {
          if ($isAgy) { $hasAgy = $true }
          if ($isClaude) { $hasClaude = $true }
          if ($isCodex) { $hasCodex = $true }
          break
        }
        if (-not $parentMap.ContainsKey($cur)) { break }
        $nxt = $parentMap[$cur]
        if ($nxt -le 0 -or $nxt -eq $cur) { break }
        $cur = $nxt
      }
    }
    if ($hasAgy) { $script:cimProv = 'antigravity' }
    elseif ($hasCodex) { $script:cimProv = 'codex' }
    elseif ($hasClaude) { $script:cimProv = 'claude' }
  } catch {}
  return $script:cimProv
}

function PublishForeground {
  $fg = [W]::GetForegroundWindow()
  $app = $null; $locked = $false; $devProvider = $null; $proc = $null; $procId = 0
  if ($fg -eq [IntPtr]::Zero) { $locked = $true }
  else {
    [void][W]::GetWindowThreadProcessId($fg, [ref]$procId)
    try { $proc = Get-Process -Id $procId -ErrorAction Stop; $app = $proc.ProcessName } catch {}
    if ($app -eq 'LockApp' -or $app -eq 'LogonUI') { $locked = $true }
  }
  if ($proc -and -not $locked) {
    $devProvider = Get-DirectDevProvider $fg $proc
  }
  $o = @{ type = 'foreground'; app = $app; devProvider = $devProvider; locked = $locked; idleSec = [math]::Round([W]::IdleMs() / 1000) }
  [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 3))
  if ($proc -and -not $locked -and -not $devProvider) {
    $devProvider = Get-DevProvider $fg ([int]$procId) $proc
    if ($devProvider) {
      $o.devProvider = $devProvider
      [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 3))
    }
  }
}

if ($ForegroundOnly) {
  [ForegroundWatcher]::Start()
  PublishForeground
  while ($true) {
    $changed = [ForegroundWatcher]::Changed(250)
    if ($ParentPid -gt 0 -and -not (Get-Process -Id $ParentPid)) { break }
    if ($changed) { PublishForeground }
  }
  exit
}

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, $type) {
  $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op)); [void]$t.Wait(5000); $t.Result
}
$mgrType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$propType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
$mgr = $null
try { $mgr = Await ($mgrType::RequestAsync()) $mgrType } catch {}

$media = $null; $volume = $null; $n = 0; $tick = 0
while ($true) {
  if ($CmdFile -and (Test-Path $CmdFile)) {
    try { $c = Get-Content $CmdFile -Raw | ConvertFrom-Json; Remove-Item $CmdFile -Force; Apply-Cmd $c; $tick = 0 } catch { Remove-Item $CmdFile -Force }
  }
  if ($tick -le 0) {
    if ($ParentPid -gt 0 -and -not (Get-Process -Id $ParentPid)) { break }
    if ($n % 2 -eq 0) { $media = Get-Media }
    $n++
    $volume = Get-Vol
    $o = @{ type = 'metrics'; idleSec = [math]::Round([W]::IdleMs() / 1000); media = $media; vol = $volume }
    [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 4))
    $tick = 4
  }
  $tick--
}
