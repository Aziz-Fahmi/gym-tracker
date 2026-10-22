# Daily Postgres backup for the gym tracker DB. Reads DATABASE_URL straight
# out of .env (rather than duplicating the password here) so a password
# rotation only has to happen in one place. Runs via a Windows scheduled task
# (see README's "Backups" section) and writes into apps/server/backups/,
# which lives inside the OneDrive-synced project folder on purpose — that
# gives every dump an automatic offsite copy, which is the whole point of a
# backup, without standing up anything extra.
$ErrorActionPreference = "Stop"

$serverDir = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $serverDir ".env"
$backupDir = Join-Path $serverDir "backups"
$pgDump = "C:\Program Files\PostgreSQL\17\bin\pg_dump.exe"
$retentionDays = 14

if (-not (Test-Path $envPath)) { throw "Could not find .env at $envPath" }
$envLine = (Get-Content $envPath | Where-Object { $_ -match '^\s*DATABASE_URL\s*=' }) | Select-Object -First 1
if (-not $envLine) { throw "DATABASE_URL not found in $envPath" }
$url = ($envLine -split '=', 2)[1].Trim().Trim('"')

# postgresql://user:pass@host:port/db?params
if ($url -notmatch '^postgresql://([^:]+):([^@]+)@([^:/]+):(\d+)/([^?]+)') {
  throw "Could not parse DATABASE_URL"
}
$pgUser = $Matches[1]
$pgPass = [uri]::UnescapeDataString($Matches[2])
$pgHost = $Matches[3]
$pgPort = $Matches[4]
$pgDb = $Matches[5]

if (-not (Test-Path $backupDir)) { New-Item -ItemType Directory -Path $backupDir | Out-Null }

$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$outFile = Join-Path $backupDir "gymtracker-$stamp.dump"

$env:PGPASSWORD = $pgPass
try {
  & $pgDump -h $pgHost -p $pgPort -U $pgUser -Fc -f $outFile $pgDb
  if ($LASTEXITCODE -ne 0) { throw "pg_dump exited with code $LASTEXITCODE" }
} finally {
  Remove-Item Env:\PGPASSWORD -ErrorAction SilentlyContinue
}

$sizeMB = [math]::Round((Get-Item $outFile).Length / 1MB, 2)
Write-Output "Backup written: $outFile ($sizeMB MB)"

# Retention: delete dumps older than $retentionDays.
$cutoff = (Get-Date).AddDays(-$retentionDays)
Get-ChildItem $backupDir -Filter "gymtracker-*.dump" | Where-Object { $_.LastWriteTime -lt $cutoff } | ForEach-Object {
  Write-Output "Deleting old backup: $($_.Name)"
  Remove-Item $_.FullName -Force
}
