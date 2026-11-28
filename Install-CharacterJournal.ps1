param([switch]$Publish, [string]$Remote)
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$python = Join-Path (Split-Path (Get-Command python.exe -ErrorAction Stop).Source) "pythonw.exe"
if (-not (Test-Path -LiteralPath $python)) { throw "pythonw.exe not found" }
$game = 'C:\Program Files (x86)\World of Warcraft\_forever_'
$addon = Join-Path $root 'addon\SerenityCharacterJournal'
$target = Join-Path $game 'Interface\AddOns\SerenityCharacterJournal'
if (-not (Test-Path (Join-Path $addon 'SerenityCharacterJournal.toc'))) { throw 'Addon source not found.' }
New-Item -ItemType Directory -Path $target -Force | Out-Null
Get-ChildItem -LiteralPath $addon -File | Where-Object { $_.Extension -in '.toc','.lua' } | Copy-Item -Destination $target -Force
if ($Publish -and (-not $Remote)) { throw '-Publish requires -Remote with the authorized GitHub URL.' }
if ($Publish) {
  $actual = git -C $root remote get-url origin
  if ($LASTEXITCODE -ne 0 -or $actual -ne $Remote) { throw 'Origin does not match the requested URL.' }
}
$local=Join-Path $root '.local'
New-Item -ItemType Directory -Path $local -Force | Out-Null
$argsList = @(('"' + (Join-Path $root 'sync.py') + '"'),'--watch','--log-dir',('"'+$local+'"'))
if ($Publish) { $argsList += @('--publish','--remote',$Remote) }
# Startup folder shortcut starts the watcher only for the current Windows user.
$ws = New-Object -ComObject WScript.Shell
$startup = [Environment]::GetFolderPath('Startup')
$shortcut = $ws.CreateShortcut((Join-Path $startup 'Serenity Character Journal.lnk'))
$shortcut.TargetPath = $python
$shortcut.Arguments = ($argsList -join ' ')
$shortcut.WorkingDirectory = $root
$shortcut.WindowStyle = 7
$shortcut.Description = 'Watch WoW Forever SavedVariables and update the character journal.'
$shortcut.Save()
# Prevent duplicate watchers. Only terminate processes for our exact script.
$scriptPath = Join-Path $root 'sync.py'
$existing = Get-CimInstance Win32_Process | Where-Object {
  $_.Name -match '^python(w)?\.exe$' -and $_.CommandLine -and $_.CommandLine.Contains($scriptPath) -and $_.CommandLine.Contains('--watch')
}
foreach ($proc in $existing) { Stop-Process -Id $proc.ProcessId -ErrorAction Stop }
Start-Process -FilePath $python -ArgumentList ($argsList -join ' ') -WorkingDirectory $root -WindowStyle Hidden
Write-Host "Addon installed: $target"
Write-Host "Watcher installed for this Windows user; publishing enabled: $Publish"

