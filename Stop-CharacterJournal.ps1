$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$scriptPath = Join-Path $root 'sync.py'
Get-CimInstance Win32_Process | Where-Object {
  $_.Name -match '^python(w)?\.exe$' -and $_.CommandLine -and $_.CommandLine.Contains($scriptPath) -and $_.CommandLine.Contains('--watch')
} | ForEach-Object { Stop-Process -Id $_.ProcessId }
$shortcut=Join-Path ([Environment]::GetFolderPath('Startup')) 'Serenity Character Journal.lnk'
if (Test-Path -LiteralPath $shortcut) { Remove-Item -LiteralPath $shortcut }
Write-Host 'Watcher stopped and startup shortcut removed. Addon and data were preserved.'
