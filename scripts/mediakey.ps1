# Presses one media key: playpause | next | prev. Fixed whitelist.
param([Parameter(Mandatory = $true)][ValidateSet('playpause', 'next', 'prev')][string]$Action)
Add-Type -TypeDefinition @"
using System.Runtime.InteropServices;
public class K { [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, System.UIntPtr extra); }
"@
$vk = @{ playpause = 0xB3; next = 0xB0; prev = 0xB1 }[$Action]
[K]::keybd_event([byte]$vk, 0, 0, [UIntPtr]::Zero)
[K]::keybd_event([byte]$vk, 0, 2, [UIntPtr]::Zero)
