# Long-running helper: prints one JSON line per second with the foreground app name,
# idle seconds, now-playing media and system volume. Also applies volume commands
# dropped in $CmdFile by the server (set / up / down / mute). Reads app NAME only (never window titles).
# Exits when the parent node process is gone.
param([int]$ParentPid = 0, [string]$CmdFile = '')
$ErrorActionPreference = 'SilentlyContinue'

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class W {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [StructLayout(LayoutKind.Sequential)] public struct LII { public uint cb; public uint t; }
  [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LII p);
  [DllImport("kernel32.dll")] public static extern uint GetTickCount();
  public static uint IdleMs() { LII l = new LII(); l.cb = (uint)Marshal.SizeOf(l); GetLastInputInfo(ref l); return GetTickCount() - l.t; }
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

function Get-Media {
  if (-not $mgr) { return $null }
  try {
    $s = $mgr.GetCurrentSession()
    if (-not $s) { return $null }
    $p = Await ($s.TryGetMediaPropertiesAsync()) $propType
    $tl = $s.GetTimelineProperties()
    $status = [string]$s.GetPlaybackInfo().PlaybackStatus
    return @{
      title = $p.Title; artist = $p.Artist; album = $p.AlbumTitle; status = $status
      pos = [math]::Round(($tl.Position - $tl.StartTime).TotalSeconds)
      end = [math]::Round(($tl.EndTime - $tl.StartTime).TotalSeconds)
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
    }
  } catch {}
}

$termHosts = @('windowsterminal', 'wt', 'cmd', 'powershell', 'pwsh', 'conhost', 'code', 'cursor', 'alacritty', 'wezterm-gui', 'mintty')
$lastDevPid = 0; $lastDevProv = $null

function Get-DevProvider($fgPid, $fgApp) {
  if (-not $fgApp) { return $null }
  $la = $fgApp.ToLowerInvariant()
  if ($la -eq 'antigravity' -or $la -eq 'agy') { return 'antigravity' }
  if ($la -eq 'claude') { return 'claude' }
  if ($termHosts -notcontains $la) { return $null }
  try {
    # Fast path: skip CIM query if neither CLI is running at all.
    $targets = @(Get-Process -Name agy, claude -ErrorAction SilentlyContinue)
    if ($targets.Count -eq 0) { return $null }
    $procs = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name
    $parentMap = @{}
    foreach ($p in $procs) { $parentMap[[int]$p.ProcessId] = [int]$p.ParentProcessId }
    $hasAgy = $false; $hasClaude = $false
    foreach ($p in $procs) {
      $pn = [string]$p.Name
      $isAgy = $pn -ieq 'agy.exe' -or $pn -ieq 'agy'
      $isClaude = $pn -ieq 'claude.exe' -or $pn -ieq 'claude'
      if (-not $isAgy -and -not $isClaude) { continue }
      $cur = [int]$p.ProcessId
      for ($d = 0; $d -lt 12; $d++) {
        if ($cur -eq $fgPid) {
          if ($isAgy) { $hasAgy = $true }
          if ($isClaude) { $hasClaude = $true }
          break
        }
        if (-not $parentMap.ContainsKey($cur)) { break }
        $nxt = $parentMap[$cur]
        if ($nxt -le 0 -or $nxt -eq $cur) { break }
        $cur = $nxt
      }
    }
    if ($hasAgy -and -not $hasClaude) { return 'antigravity' }
    if ($hasClaude -and -not $hasAgy) { return 'claude' }
  } catch {}
  return $null
}

$media = $null; $n = 0; $tick = 0
while ($true) {
  if ($CmdFile -and (Test-Path $CmdFile)) {
    try { $c = Get-Content $CmdFile -Raw | ConvertFrom-Json; Remove-Item $CmdFile -Force; Apply-Cmd $c; $tick = 0 } catch { Remove-Item $CmdFile -Force }
  }
  if ($tick -le 0) {
    if ($ParentPid -gt 0 -and -not (Get-Process -Id $ParentPid)) { break }
    $fg = [W]::GetForegroundWindow()
    $app = $null; $locked = $false; $devProvider = $null
    if ($fg -eq [IntPtr]::Zero) { $locked = $true }
    else {
      $procId = 0; [void][W]::GetWindowThreadProcessId($fg, [ref]$procId)
      $app = (Get-Process -Id $procId).ProcessName
      if ($app -eq 'LockApp' -or $app -eq 'LogonUI') { $locked = $true }
      else {
        $la = if ($app) { $app.ToLowerInvariant() } else { '' }
        if ($la -eq 'antigravity' -or $la -eq 'agy' -or $la -eq 'claude' -or $procId -ne $lastDevPid -or ($n % 2 -eq 0)) {
          $lastDevProv = Get-DevProvider ([int]$procId) $app
          $lastDevPid = [int]$procId
        }
        $devProvider = $lastDevProv
      }
    }
    if ($n % 2 -eq 0) { $media = Get-Media }
    $n++
    $o = @{ app = $app; devProvider = $devProvider; locked = $locked; idleSec = [math]::Round([W]::IdleMs() / 1000); media = $media; vol = (Get-Vol) }
    [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 4))
    $tick = 4
  }
  $tick--
  Start-Sleep -Milliseconds 250
}
