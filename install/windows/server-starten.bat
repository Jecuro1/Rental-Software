@echo off
REM AlpinRent-Server manuell starten (zum Testen). Für den Dauerbetrieb server-installieren.ps1 verwenden.
cd /d "%~dp0\..\..\server"
if not exist public\index.html (
  echo Oberflaeche wird gebaut ...
  cd ..
  call npm run setup
  cd server
)
node src\index.js
pause
