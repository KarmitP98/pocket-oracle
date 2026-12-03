# Runs start.ps1 (server + phone link) hidden as soon as you sign in to Windows,
# via a per-user Scheduled Task with a logon trigger. No admin rights needed.
# (A Startup-folder shortcut is not used: Windows delays those by a minute or more.)
#   install:   powershell -ExecutionPolicy Bypass -File installers\install-autostart.ps1
#   remove:    powershell -ExecutionPolicy Bypass -File installers\install-autostart.ps1 -Uninstall
# The task holds an absolute path: re-run this if the checkout moves.
param([switch]$Uninstall)
$ErrorActionPreference = 'Stop'

$taskName = 'Pocket Oracle'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$script = Join-Path $root 'start.ps1'
$user = "$env:USERDOMAIN\$env:USERNAME"
# Older installs used a Startup-folder shortcut; always clear it so nothing starts twice.
$oldLnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Pocket Oracle.lnk'
if (Test-Path $oldLnk) { Remove-Item $oldLnk -Force; Write-Host "Removed old Startup shortcut." }

if ($Uninstall) {
    if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
        Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
        Write-Host "Removed scheduled task '$taskName'."
    } else { Write-Host 'Autostart was not installed.' }
    return
}

if (-not (Test-Path $script)) { throw "start.ps1 not found at $script" }
$ps = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'

# Windows Terminal (the Win11 default console) ignores -WindowStyle Hidden, so run
# PowerShell inside a headless conhost: no console window is ever shown, and node,
# adb and the helper inherit that hidden console.
$conhost = Join-Path $env:SystemRoot 'System32\conhost.exe'
$action = New-ScheduledTaskAction -Execute $conhost -WorkingDirectory $root `
    -Argument "--headless `"$ps`" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`""
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -StartWhenAvailable
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal `
    -Settings $settings -Description 'Pocket Oracle server and phone link' -Force | Out-Null

Write-Host "Installed scheduled task '$taskName'. Pocket Oracle starts at your next sign-in."
