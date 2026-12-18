# Zone Out: host a match from this Windows PC and get a link friends can open from anywhere.
# Started by "Host Zone Out.bat" in the zone-out folder (double-click it).
#
# What it does:
#   1. Starts the game server on this PC (port 8080, 30 updates a second).
#   2. Starts a free Cloudflare quick tunnel, which gives the server a public https link.
#   3. Shows the link, copies it to the clipboard and opens it in your browser.
# Close this window (or press Enter) to stop both. The link changes every time you start it.

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Port = 8080
$StateDir = Join-Path $env:LOCALAPPDATA 'ZoneOut'
$PidFile = Join-Path $StateDir 'host.pids'
$PasswordFile = Join-Path $StateDir 'dev-password.txt'
$ServerLog = Join-Path $StateDir 'server.log'
$ServerErr = Join-Path $StateDir 'server-errors.log'
$TunnelLog = Join-Path $StateDir 'tunnel.log'
$TunnelOut = Join-Path $StateDir 'tunnel-out.log'
New-Item -ItemType Directory -Force $StateDir | Out-Null

function Say($text, $color = 'Yellow') { Write-Host ''; Write-Host "== $text" -ForegroundColor $color }

function Stop-Old {
  if (Test-Path $PidFile) {
    foreach ($id in (Get-Content $PidFile)) {
      try { Stop-Process -Id ([int]$id) -Force -ErrorAction Stop } catch {}
    }
    Remove-Item $PidFile -Force
  }
}

function Find-Cloudflared {
  $cmd = Get-Command cloudflared -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  foreach ($p in @("${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe", "$env:ProgramFiles\cloudflared\cloudflared.exe",
                   "$env:LOCALAPPDATA\Microsoft\WinGet\Links\cloudflared.exe")) {
    if ($p -and (Test-Path $p)) { return $p }
  }
  return $null
}

Write-Host 'Zone Out: host from this PC' -ForegroundColor Cyan

# ---- Node.js ----
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Say 'Node.js is not installed.' 'Red'
  Write-Host 'Install it from https://nodejs.org (the LTS version), then run this again.'
  Read-Host 'Press Enter to close'
  exit 1
}

# ---- cloudflared (the tunnel program) ----
$Cloudflared = Find-Cloudflared
if (-not $Cloudflared) {
  Say 'Installing Cloudflare''s tunnel program (cloudflared). This happens only once.'
  winget install --id Cloudflare.cloudflared --accept-package-agreements --accept-source-agreements --silent
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
  $Cloudflared = Find-Cloudflared
  if (-not $Cloudflared) {
    Say 'cloudflared could not be installed automatically.' 'Red'
    Write-Host 'Install it by hand from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/'
    Read-Host 'Press Enter to close'
    exit 1
  }
}

# ---- Dev password (saved encrypted for your Windows account only) ----
$DevPassword = ''
if (Test-Path $PasswordFile) {
  try {
    $saved = (Get-Content $PasswordFile -Raw).Trim()
    if ($saved -eq 'none') { throw 'no password' }
    $secure = $saved | ConvertTo-SecureString
    $DevPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
  } catch { $DevPassword = '' }
} else {
  Say 'Online dev controls password'
  Write-Host 'Type a password for the dev controls in your hosted matches, or just press Enter for none.'
  Write-Host 'It is saved, encrypted, for your Windows account. Delete this file to change it:'
  Write-Host "  $PasswordFile"
  $secure = Read-Host 'Dev password' -AsSecureString
  if ($secure.Length -eq 0) {
    # An empty password can't be encrypted: remember "none" instead (dev controls off).
    Set-Content $PasswordFile 'none'
  } else {
    $secure | ConvertFrom-SecureString | Set-Content $PasswordFile
    $DevPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
  }
}

# ---- Start everything ----
Stop-Old
Say 'Starting the game server'
$env:PORT = "$Port"
$env:ZONE_OUT_TICK_RATE = '30'
$env:ZONE_OUT_DEV_PASSWORD = $DevPassword
$server = Start-Process -FilePath 'node' -ArgumentList 'server/server.js' -WorkingDirectory $Root -WindowStyle Hidden `
  -RedirectStandardOutput $ServerLog -RedirectStandardError $ServerErr -PassThru
$env:ZONE_OUT_DEV_PASSWORD = ''

$ok = $false
for ($i = 0; $i -lt 40 -and -not $ok; $i++) {
  Start-Sleep -Milliseconds 250
  if ($server.HasExited) { break }
  try { $ok = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 "http://127.0.0.1:$Port/health").StatusCode -eq 200 } catch {}
}
if (-not $ok) {
  Say 'The game server did not start.' 'Red'
  Get-Content $ServerLog, $ServerErr -ErrorAction SilentlyContinue | Select-Object -Last 20
  Write-Host "If it says the port is in use, something else is using port $Port. Close it and try again."
  try { Stop-Process -Id $server.Id -Force } catch {}
  Read-Host 'Press Enter to close'
  exit 1
}

Say 'Opening the tunnel (this takes a few seconds)'
Remove-Item $TunnelLog, $TunnelOut -ErrorAction SilentlyContinue
$tunnel = Start-Process -FilePath $Cloudflared -ArgumentList @('tunnel', '--no-autoupdate', '--url', "http://127.0.0.1:$Port") `
  -WindowStyle Hidden -RedirectStandardError $TunnelLog -RedirectStandardOutput $TunnelOut -PassThru
Set-Content $PidFile @($server.Id, $tunnel.Id)

$Link = $null
for ($i = 0; $i -lt 120 -and -not $Link; $i++) {
  Start-Sleep -Milliseconds 500
  if ($tunnel.HasExited) { break }
  $text = (Get-Content $TunnelLog, $TunnelOut -Raw -ErrorAction SilentlyContinue) -join "`n"
  $m = [regex]::Match($text, 'https://[a-z0-9-]+\.trycloudflare\.com')
  if ($m.Success) { $Link = $m.Value }
}

$Lan = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.PrefixOrigin -in 'Dhcp', 'Manual' -and $_.IPAddress -notlike '169.254*' -and $_.IPAddress -ne '127.0.0.1' } |
  Select-Object -First 1 -ExpandProperty IPAddress

Write-Host ''
Write-Host '==============================================================' -ForegroundColor Green
if ($Link) {
  Write-Host ' Zone Out is online! Send your friends this link:' -ForegroundColor Green
  Write-Host ''
  Write-Host "     $Link" -ForegroundColor White
  Write-Host ''
  Write-Host ' (Copied to your clipboard.) It changes every time you start this.'
  Set-Clipboard -Value $Link
} else {
  Write-Host ' The tunnel did not give a link, so only this Wi-Fi can join.' -ForegroundColor Red
  Write-Host " Details are in $TunnelLog"
}
if ($Lan) { Write-Host " Friends on your Wi-Fi can also use:  http://${Lan}:$Port   (faster)" }
Write-Host " You can play at:  http://localhost:$Port"
Write-Host '==============================================================' -ForegroundColor Green
Write-Host ''
Start-Process "http://localhost:$Port"

try {
  Write-Host 'Keep this window open while you play. Press Enter here to stop hosting.' -ForegroundColor Cyan
  while ($true) {
    if ([Console]::KeyAvailable) {
      $key = [Console]::ReadKey($true)
      if ($key.Key -eq 'Enter') { break }
    }
    if ($server.HasExited) { Say 'The game server stopped unexpectedly. See server.log in the folder below.' 'Red'; Write-Host $StateDir; break }
    if ($tunnel.HasExited) { Say 'The tunnel closed. Run this again for a new link.' 'Red'; break }
    Start-Sleep -Milliseconds 300
  }
} finally {
  Stop-Old
  Write-Host 'Stopped hosting.'
}
Start-Sleep -Seconds 2
