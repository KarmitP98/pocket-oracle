param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('claude', 'codex', 'antigravity')]
    [string]$Provider
)
$ErrorActionPreference = 'Stop'
$terminal = Get-Command wt.exe -CommandType Application
$executable = if ($Provider -eq 'codex' -and $env:CODEX_EXE) {
    $env:CODEX_EXE
} elseif ($Provider -eq 'antigravity') {
    if ($env:AGY_BIN) { $env:AGY_BIN } else { 'agy.exe' }
} else {
    "$Provider.exe"
}
$agent = Get-Command $executable -CommandType Application
$title = switch ($Provider) {
    'codex'       { 'Pocket Oracle Codex' }
    'antigravity' { 'Pocket Oracle Antigravity' }
    default       { 'Pocket Oracle Claude' }
}
& $terminal.Source -w 0 new-tab --title $title --suppressApplicationTitle --startingDirectory (Get-Location).Path $agent.Source
