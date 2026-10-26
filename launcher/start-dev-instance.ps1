# Dev-instance launcher — double-click "Gym Tracker Dev.exe" (built from this
# script) instead of running this .ps1 directly. Unlike start-gym-tracker.ps1
# (production), this does NOT go through the control server on :4999 — the
# dev instance is local-only by design, controlled only from this laptop via
# launcher/dev-instance.js. This just runs `npm run devinstance:start`
# (which builds shared+server+web into dist-dev/ and starts the server on
# :4001 / web on :5174) and keeps the window open long enough to show the
# build output, since a build failure needs to be visible, not hidden.
#
# Closing this window does NOT stop the dev instance — it runs detached, same
# as production. Stop it with `npm run devinstance:stop` (or the "Gym Tracker
# Dev Stop.exe" launcher, if built).

$ErrorActionPreference = "Stop"

# Resolve the project root from wherever this launcher (script or compiled
# .exe) actually lives — same approach as start-gym-tracker.ps1, since the
# compiled exe is meant to ship in the project root while this .ps1 source
# lives one level under it in `launcher/`.
$exeDir = Split-Path -Parent ([System.Diagnostics.Process]::GetCurrentProcess().MainModule.FileName)
if (Test-Path (Join-Path $exeDir "package.json")) {
    $root = $exeDir
} elseif (Test-Path (Join-Path $exeDir "..\package.json")) {
    $root = Resolve-Path (Join-Path $exeDir "..") | Select-Object -ExpandProperty Path
} elseif ($PSScriptRoot -and (Test-Path (Join-Path $PSScriptRoot "..\package.json"))) {
    $root = Resolve-Path (Join-Path $PSScriptRoot "..") | Select-Object -ExpandProperty Path
} else {
    Write-Host "Could not find package.json near this launcher — checked:" -ForegroundColor Red
    Write-Host "  $exeDir"
    Write-Host "  $(Split-Path -Parent $exeDir)"
    Write-Host "Move Gym Tracker Dev.exe back to the project root, or edit this script's path logic." -ForegroundColor Red
    Start-Sleep -Seconds 15
    exit 1
}

Write-Host "Gym Tracker DEV instance launcher"
Write-Host "Project folder: $root"
Write-Host "This is separate from production — different port, different database, no effect on real users."
Write-Host ""

Push-Location $root
try {
    npm run devinstance:start
} finally {
    Pop-Location
}

Write-Host ""
Write-Host "Dev instance: https://bratan.taila30b39.ts.net:5174/  (or https://localhost:5174/ on this laptop)"
Write-Host "Check status any time with: npm run devinstance:status"
Write-Host "This window can be closed now; the dev instance keeps running in the background."
Start-Sleep -Seconds 5
