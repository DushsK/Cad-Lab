# Cad-Lab 2026 — Fast IPv4 Windows Installer (PowerShell)
# Usage:
#   curl.exe -4 -fsSL https://raw.githubusercontent.com/Niss54/Cad-Lab/main/install.ps1 -o "$env:TEMP\cadlab.ps1"; & "$env:TEMP\cadlab.ps1"
#
# Uses curl.exe -4 (built into Windows 10/11) to avoid PowerShell 5.1 IPv6 hangs
# and the slow Invoke-WebRequest progress-bar bug.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}

$Repo = 'Niss54/Cad-Lab'
$Version = '7.4.0'
$AssetName = "Cad-Lab.2026.Setup.$Version.exe"
$LocalBuiltName = "Cad-Lab 2026 Setup $Version.exe"
$ReleaseUrl = "https://github.com/$Repo/releases/download/v$Version/$AssetName"
$TempExe = Join-Path $env:TEMP $AssetName
$HasCurl = [bool](Get-Command curl.exe -ErrorAction SilentlyContinue)

Write-Host ""
Write-Host "=== Cad-Lab 2026 Installer (v$Version) ===" -ForegroundColor Cyan

# Step 1: Check latest GitHub Release URL (with fast IPv4 timeout)
$DownloadUrl = $ReleaseUrl
$ExpectedSha256 = $null
if ($HasCurl) {
  try {
    $json = & curl.exe -4 -fsSL --connect-timeout 10 --max-time 15 -H "Accept: application/vnd.github+json" "https://api.github.com/repos/$Repo/releases/latest" 2>$null
    if ($LASTEXITCODE -eq 0 -and $json) {
      $rel = $json | ConvertFrom-Json
      $exe = $rel.assets | Where-Object { $_.name -match '\.exe$' -and $_.name -notmatch 'blockmap' } | Select-Object -First 1
      if ($exe -and $exe.browser_download_url) {
        $DownloadUrl = $exe.browser_download_url
        $AssetName = $exe.name
        $TempExe = Join-Path $env:TEMP $AssetName
        if ($exe.digest -is [string] -and $exe.digest.StartsWith('sha256:')) {
          $ExpectedSha256 = $exe.digest.Substring(7).ToLower()
        }
        Write-Host "Latest release found: $($rel.tag_name) ($AssetName)" -ForegroundColor Gray
      }
    }
  } catch {
    Write-Host "Using pinned v$Version URL (API lookup skipped)." -ForegroundColor DarkGray
  }
}

# Step 2: Dry-run short-circuit for automated verification
if ($env:CADLAB_DRY_RUN -eq '1') {
  Write-Host "DRY_RUN OK: URL=$DownloadUrl SHA256=$ExpectedSha256" -ForegroundColor Green
  return
}

# Step 3: Download installer with live progress bar (IPv4, retries, timeouts)
$Downloaded = $false
try {
  Write-Host "Downloading $AssetName ..." -ForegroundColor Green
  if ($HasCurl) {
    & curl.exe -4 -fL --connect-timeout 15 --retry 3 --retry-delay 2 --progress-bar -o $TempExe $DownloadUrl
    if ($LASTEXITCODE -ne 0) { throw "curl exit code $LASTEXITCODE" }
  } else {
    Invoke-WebRequest -Uri $DownloadUrl -OutFile $TempExe -UseBasicParsing -TimeoutSec 300
  }
  if (-not (Test-Path $TempExe) -or (Get-Item $TempExe).Length -lt 1048576) {
    throw "Downloaded file missing or too small."
  }
  if ($ExpectedSha256) {
    Write-Host "Verifying SHA-256 checksum..." -ForegroundColor Gray
    $ActualSha256 = (Get-FileHash -Path $TempExe -Algorithm SHA256).Hash.ToLower()
    if ($ActualSha256 -ne $ExpectedSha256) {
      Remove-Item -Force $TempExe -ErrorAction SilentlyContinue
      throw "SHA-256 mismatch! Expected $ExpectedSha256, got $ActualSha256"
    }
    Write-Host "SHA-256 verified OK." -ForegroundColor Green
  }
  $Downloaded = $true
} catch {
  Write-Host "Release download failed: $($_.Exception.Message)" -ForegroundColor Yellow
  Write-Host "Falling back to cloning and building from source..." -ForegroundColor Yellow
}

if ($Downloaded) {
  Write-Host "Launching installer: $TempExe" -ForegroundColor Green
  Write-Host "Note: Unsigned build - if SmartScreen appears, click 'More info' -> 'Run anyway'." -ForegroundColor Yellow
  Start-Process -FilePath $TempExe
  return
}

# Step 4: Source build fallback (requires git + Node.js >= 20)
foreach ($cmd in @('git', 'node', 'npm')) {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
    throw "Required tool '$cmd' is missing. Install Git and Node.js 20+ and re-run this script."
  }
}

$InstallDir = Join-Path $env:USERPROFILE 'Cad-Lab'
if (Test-Path (Join-Path $InstallDir '.git')) {
  Write-Host "Updating existing repo at $InstallDir ..." -ForegroundColor Gray
  git -C $InstallDir pull origin main
} else {
  Write-Host "Cloning $Repo into $InstallDir ..." -ForegroundColor Green
  git clone "https://github.com/$Repo.git" $InstallDir
}

Write-Host "Installing UI dependencies & building production bundle (--base=./)..." -ForegroundColor Cyan
Push-Location (Join-Path $InstallDir 'ui')
npm install --no-audit --no-fund
npx vite build --base=./
Pop-Location

Write-Host "Installing Electron desktop dependencies & building Windows app..." -ForegroundColor Cyan
Push-Location (Join-Path $InstallDir 'desktop')
npm install --no-audit --no-fund
npm run dist:win
$ExePath = Join-Path $InstallDir "desktop\release\$LocalBuiltName"
Pop-Location

if (Test-Path $ExePath) {
  Write-Host "Built installer: $ExePath" -ForegroundColor Green
  Start-Process -FilePath $ExePath
} else {
  Write-Host "Build completed. Check $InstallDir\desktop\release\" -ForegroundColor Yellow
}
