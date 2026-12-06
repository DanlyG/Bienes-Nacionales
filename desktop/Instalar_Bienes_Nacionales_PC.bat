@echo off
title Instalador - Bienes Nacionales (PC)
color 06
echo ==============================================================================
echo   INSTALADOR DE ESCRITORIO - BIENES NACIONALES
echo ==============================================================================
echo.
echo Creando acceso directo sin barra de navegador...

set "APP_URL=https://bienes-nacionales.vercel.app/"
set "APP_DIR=%LOCALAPPDATA%\BienesNacionales"
set "ICON_PATH=%APP_DIR%\app.ico"

if not exist "%APP_DIR%" mkdir "%APP_DIR%"

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$url = '%APP_URL%';" ^
  "$iconPath = '%ICON_PATH%';" ^
  "try { Invoke-WebRequest -Uri ($url + 'favicon.ico') -OutFile $iconPath -UseBasicParsing -TimeoutSec 10 } catch {};" ^
  "$edgePaths = @(\"$env:ProgramFiles(x86)\Microsoft\Edge\Application\msedge.exe\", \"$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe\");" ^
  "$chromePaths = @(\"$env:ProgramFiles\Google\Chrome\Application\chrome.exe\", \"$env:ProgramFiles(x86)\Google\Chrome\Application\chrome.exe\", \"$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe\");" ^
  "$browser = ($chromePaths + $edgePaths) | Where-Object { Test-Path $_ } | Select-Object -First 1;" ^
  "if (-not $browser) { Write-Host 'No se encontro Edge ni Chrome instalado.' -ForegroundColor Red; exit 1 };" ^
  "$desktop = [Environment]::GetFolderPath('Desktop');" ^
  "$lnkPath = Join-Path $desktop 'Bienes Nacionales.lnk';" ^
  "$wsh = New-Object -ComObject WScript.Shell;" ^
  "$sc = $wsh.CreateShortcut($lnkPath);" ^
  "$sc.TargetPath = $browser;" ^
  "$sc.Arguments = \"--app=$url\";" ^
  "$sc.WorkingDirectory = Split-Path $browser;" ^
  "if (Test-Path $iconPath) { $sc.IconLocation = $iconPath };" ^
  "$sc.Description = 'Sistema de Gestion e Inventario de Bienes Nacionales';" ^
  "$sc.Save();" ^
  "Write-Host 'Acceso directo creado en el Escritorio: ' $lnkPath -ForegroundColor Green"

echo.
echo Listo. Puedes cerrar esta ventana y abrir "Bienes Nacionales" desde tu Escritorio.
pause
