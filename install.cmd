@echo off
setlocal
title Cad-Lab 2026 Installer

set "VERSION=7.4.0"
set "ASSET=Cad-Lab.2026.Setup.%VERSION%.exe"
set "URL=https://github.com/Niss54/Cad-Lab/releases/download/v%VERSION%/%ASSET%"
set "OUT=%TEMP%\%ASSET%"

echo.
echo === Cad-Lab 2026 Installer v%VERSION% (Windows CMD) ===
echo.
echo [1/2] Downloading %ASSET% (IPv4, live progress)...
curl.exe -4 -fL --connect-timeout 15 --retry 3 --retry-delay 2 --progress-bar -o "%OUT%" "%URL%"
if errorlevel 1 (
  echo.
  echo [!] Direct download failed or timed out. Falling back to PowerShell installer...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; $p=Join-Path $env:TEMP 'cadlab-install.ps1'; curl.exe -4 -fsSL --connect-timeout 15 -o $p 'https://raw.githubusercontent.com/Niss54/Cad-Lab/main/install.ps1'; & $p"
  goto :end
)

if not exist "%OUT%" (
  echo [ERROR] Downloaded file not found: %OUT%
  goto :end
)

echo.
echo [2/2] Download complete! Launching installer...
echo       Note: Unsigned build - if SmartScreen appears, click "More info" -^> "Run anyway".
start "" "%OUT%"
echo.
echo Done! Saved at: %OUT%

:end
echo.
pause
