param([switch]$SyncOnly)
$ErrorActionPreference = 'Stop'
$source = (Resolve-Path -LiteralPath (Split-Path -Parent $PSScriptRoot)).ProviderPath
$target = Join-Path $env:LOCALAPPDATA 'codex-agy-style'
$desktop = [Environment]::GetFolderPath('Desktop')
$linkPath = Join-Path $desktop 'Codex (AGY Style).lnk'
$node = (Get-Command node.exe -ErrorAction Stop).Source
if (-not $SyncOnly) {
    $package = Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1
    if (-not $package) { throw 'Microsoft Store Codex was not found.' }
    if (-not (Test-Path -LiteralPath (Join-Path $env:SystemRoot 'System32\wscript.exe'))) { throw 'Windows Script Host was not found.' }
}

New-Item -ItemType Directory -Path $target -Force | Out-Null
foreach ($file in @('launch.mjs', 'package.json')) {
    Copy-Item -LiteralPath (Join-Path $source $file) -Destination (Join-Path $target $file) -Force
}
foreach ($folder in @('lib', 'renderer', 'vendor')) {
    $destination = Join-Path $target $folder
    New-Item -ItemType Directory -Path $destination -Force | Out-Null
    Get-ChildItem -LiteralPath (Join-Path $source $folder) -File | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $destination $_.Name) -Force
    }
}
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'start.vbs') -Destination (Join-Path $target 'start.vbs') -Force
[IO.File]::WriteAllText((Join-Path $target 'node-path.txt'), $node, [Text.Encoding]::Unicode)

Push-Location -LiteralPath $target
try {
    @'
import { join } from 'node:path';
import { settingsDirectory } from './launch.mjs';
import { openConfig } from './lib/config.mjs';
await openConfig(join(settingsDirectory(), 'config.json'));
'@ | & $node --input-type=module -
    if ($LASTEXITCODE -ne 0) { throw 'Could not initialize the enhancement settings.' }
} finally { Pop-Location }

if ($SyncOnly) {
    Get-Item -LiteralPath (Join-Path $target 'package.json')
    return
}

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($linkPath)
$shortcut.TargetPath = Join-Path $env:SystemRoot 'System32\wscript.exe'
$shortcut.WorkingDirectory = $target
$shortcut.Arguments = '/nologo "' + (Join-Path $target 'start.vbs') + '"'
$shortcut.Description = 'Launch Microsoft Store Codex with AGY Style'
$shortcut.IconLocation = (Join-Path $package.InstallLocation 'app\ChatGPT.exe') + ',0'
$shortcut.Save()
Get-Item -LiteralPath $linkPath
