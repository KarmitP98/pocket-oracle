# Starts the usage panel server, then keeps the phone link alive:
#   - server starts first, so the panel works even if adb is missing or hangs
#   - every adb call has a timeout and unsticks the adb server if it hangs
#   - when the phone (re)connects: port forward, stay awake, portrait lock, open the page
param([switch]$Wait,   # kept for compatibility with the startup shortcut; no longer needed
      [switch]$Lan)    # also serve the local network (LAN=1; no auth yet, see docs/API.md)
$ErrorActionPreference = 'Stop'
$port = 8080
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path

if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'node not found.' }
$hasAdb = [bool](Get-Command adb -ErrorAction SilentlyContinue)
if (-not $hasAdb) { Write-Host 'adb not found: panel runs on the laptop only. Install Android Platform Tools for the phone.' }

function Invoke-Adb([string[]]$AdbArgs, [int]$TimeoutSec = 15) {
    if (-not $hasAdb) { return $null }
    $job = Start-Job -ScriptBlock { param($a) & adb @a 2>&1 } -ArgumentList (, $AdbArgs)
    if (Wait-Job $job -Timeout $TimeoutSec) {
        $out = Receive-Job $job; Remove-Job $job -Force; return , $out
    }
    Stop-Job $job; Remove-Job $job -Force
    Get-Process adb -ErrorAction SilentlyContinue | Stop-Process -Force   # unstick the adb server
    return $null
}

if ($Lan) { $env:LAN = '1'; Write-Host 'LAN mode: other devices on this network can reach the panel (no auth). Windows Firewall may ask to allow node.' }
$watchArgs = @('--watch', '--watch-path=server.js', '--watch-path=src', '--watch-path=public', "`"$dir\server.js`"")
$srv = Start-Process node -ArgumentList $watchArgs -WorkingDirectory $dir -PassThru -NoNewWindow
Write-Host "Server running (pid $($srv.Id)). Ctrl+C to stop."

$ready = $false
try {
    while (-not $srv.HasExited) {
        $devs = Invoke-Adb @('devices')
        $hasDev = $devs -and ($devs | Where-Object { $_ -match '\sdevice$' })
        if ($hasDev) {
            # adb reverse is dropped on unplug, so re-apply it every round
            [void](Invoke-Adb @('reverse', "tcp:$port", "tcp:$port"))
            if (-not $ready) {
                [void](Invoke-Adb @('shell', 'svc', 'power', 'stayon', 'usb'))
                [void](Invoke-Adb @('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0'))
                [void](Invoke-Adb @('shell', 'settings', 'put', 'system', 'user_rotation', '0'))   # 0 = portrait
                [void](Invoke-Adb @('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', "http://localhost:$port", 'com.android.chrome'))
                $ready = $true
                Write-Host 'Phone connected.'
            }
        } else {
            $ready = $false   # phone gone: redo the setup when it comes back
        }
        Start-Sleep -Seconds 10
    }
} finally {
    if (-not $srv.HasExited) { & taskkill.exe /PID $srv.Id /T /F | Out-Null }
}
