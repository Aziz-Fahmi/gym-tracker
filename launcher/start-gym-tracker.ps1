# Gym Tracker launcher — double-click GymTracker.exe (built from this script)
# instead of running this .ps1 directly. It:
#   1. Makes sure Tailscale is running (so your phone can reach this laptop
#      from anywhere, not just the same Wi-Fi).
#   2. Makes sure the control server (control-server.js, port 4999) is up —
#      it's also meant to auto-start at Windows login via the Startup
#      shortcut to start-control-server-hidden.vbs, but this covers the case
#      where it isn't running yet for whatever reason.
#   3. Tells the control server to start the app (POST /start) — this is the
#      SAME thing the phone's remote-control page and `:4999/restart` do, and
#      it spawns the backend/frontend fully hidden (`spawnDetached` in
#      control-server.js uses `stdio: "ignore", detached: true`), not in a
#      visible console window. This used to spawn two `powershell -NoExit`
#      windows directly instead — that's the "opens to cmd files" behavior:
#      double-clicking the exe left two console windows sitting open that
#      had to be manually closed (and closing them by habit killed the app).
#      Routing through the control server instead means this launcher window
#      is the only thing that ever briefly appears, and only while it's
#      finishing — nothing is left open once it's done.
# Closing this launcher window does NOT stop the app — the control server
# (and the backend/frontend it starts) keep running detached in the
# background. Stop the app from the remote-control page's Stop button, or
# `:4999/stop`, instead.

$ErrorActionPreference = "Stop"

# Resolve the project root from wherever this launcher (script or compiled
# .exe) actually lives, rather than assuming a fixed path. The compiled
# GymTracker.exe ships directly in the project root; this .ps1 source lives
# one level under it in `launcher/`. Check both rather than assuming either.
$exeDir = Split-Path -Parent ([System.Diagnostics.Process]::GetCurrentProcess().MainModule.FileName)
if (Test-Path (Join-Path $exeDir "package.json")) {
    # Running as the compiled exe, sitting directly in the project root.
    $root = $exeDir
} elseif (Test-Path (Join-Path $exeDir "..\package.json")) {
    # Running as the compiled exe, sitting one level under the project root.
    $root = Resolve-Path (Join-Path $exeDir "..") | Select-Object -ExpandProperty Path
} elseif ($PSScriptRoot -and (Test-Path (Join-Path $PSScriptRoot "..\package.json"))) {
    # Running the .ps1 directly (e.g. `powershell -File`), where the "current
    # process" is powershell.exe itself, not this script.
    $root = Resolve-Path (Join-Path $PSScriptRoot "..") | Select-Object -ExpandProperty Path
} else {
    Write-Host "Could not find package.json near this launcher — checked:" -ForegroundColor Red
    Write-Host "  $exeDir"
    Write-Host "  $(Split-Path -Parent $exeDir)"
    Write-Host "Move Gym Tracker.exe back to the project root, or edit this script's path logic." -ForegroundColor Red
    Start-Sleep -Seconds 15
    exit 1
}

Write-Host "Gym Tracker launcher"
Write-Host "Project folder: $root"
Write-Host ""

# ---- 1. Tailscale ----
$tailscaleExe = "C:\Program Files\Tailscale\tailscale.exe"
$tailscaleTray = "C:\Program Files\Tailscale\tailscale-ipn.exe"

if (Test-Path $tailscaleExe) {
    if (-not (Get-Process -Name "tailscale-ipn" -ErrorAction SilentlyContinue) -and (Test-Path $tailscaleTray)) {
        Write-Host "Starting Tailscale..."
        Start-Process $tailscaleTray
        Start-Sleep -Seconds 2
    }
    try {
        $status = & $tailscaleExe status 2>&1
        Write-Host "Tailscale status:"
        Write-Host $status
        $ip = (& $tailscaleExe ip -4 2>$null | Select-Object -First 1)
        if ($ip) {
            Write-Host ""
            Write-Host "From your phone (Tailscale must be open there too): http://${ip}:5173/"
        }
    } catch {
        Write-Host "Could not read Tailscale status — open the Tailscale app manually if your phone can't connect." -ForegroundColor Yellow
    }
} else {
    Write-Host "Tailscale isn't installed at the expected path — skipping. Phone access over Tailscale won't work until it's installed." -ForegroundColor Yellow
}

Write-Host ""

# ---- 2. Make sure the control server itself is up ----
$controlServerUrl = "http://127.0.0.1:4999"

function Test-ControlServer {
    try {
        Invoke-RestMethod -Uri "$controlServerUrl/status" -Method Get -TimeoutSec 2 | Out-Null
        return $true
    } catch {
        return $false
    }
}

if (-not (Test-ControlServer)) {
    Write-Host "Control server isn't running yet — starting it hidden..."
    $vbs = Join-Path $root "launcher\start-control-server-hidden.vbs"
    Start-Process "wscript.exe" -ArgumentList "`"$vbs`""
    $started = $false
    for ($i = 0; $i -lt 10; $i++) {
        Start-Sleep -Seconds 1
        if (Test-ControlServer) { $started = $true; break }
    }
    if (-not $started) {
        Write-Host "Control server still didn't come up — check that Node.js is installed." -ForegroundColor Red
        Start-Sleep -Seconds 15
        exit 1
    }
}

# ---- 3. Tell the control server to (re)start the app, fully hidden ----
Write-Host "Starting the app (backend + frontend, hidden, production mode)..."
try {
    Invoke-RestMethod -Uri "$controlServerUrl/start" -Method Get -TimeoutSec 10 | Out-Null
} catch {
    Write-Host "Couldn't reach the control server to start the app: $_" -ForegroundColor Red
    Start-Sleep -Seconds 15
    exit 1
}

Write-Host ""
Write-Host "Starting in the background — give it 5-10 seconds, then open:"
Write-Host "Laptop: http://localhost:5173/"
Write-Host "This window can be closed now; nothing else will stay open."
Start-Sleep -Seconds 5
