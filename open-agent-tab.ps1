param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('claude', 'codex')]
    [string]$Provider
)
$ErrorActionPreference = 'Stop'
$terminal = Get-Command wt.exe -CommandType Application
$executable = if ($Provider -eq 'codex' -and $env:CODEX_EXE) {
    $env:CODEX_EXE
} else {
    "$Provider.exe"
}
$agent = Get-Command $executable -CommandType Application
$title = if ($Provider -eq 'codex') { 'Pocket Oracle Codex' } else { 'Pocket Oracle Claude' }
& $terminal.Source -w 0 new-tab --title $title --suppressApplicationTitle --startingDirectory (Get-Location).Path $agent.Source
