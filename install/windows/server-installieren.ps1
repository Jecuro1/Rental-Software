# AlpinRent – Server auf Windows einrichten (als Administrator ausführen)
# - installiert Abhängigkeiten und baut die Oberfläche
# - öffnet den Port in der Windows-Firewall (nur privates Netzwerk / Domäne)
# - richtet den automatischen Start beim Hochfahren ein (Aufgabenplanung, ohne Anmeldung)
param(
  [int]$Port = 8080,
  [string]$DataDir = "C:\AlpinRent\daten"
)
$ErrorActionPreference = "Stop"
$root = Resolve-Path "$PSScriptRoot\..\.."

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "Node.js fehlt. Bitte Node.js LTS (22 oder neuer) von https://nodejs.org installieren und Skript erneut starten." -ForegroundColor Red
  exit 1
}

Write-Host "1/4 Abhängigkeiten installieren und Oberfläche bauen ..." -ForegroundColor Cyan
Push-Location $root
npm run setup
Pop-Location

Write-Host "2/4 Datenordner $DataDir anlegen ..." -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path $DataDir | Out-Null

Write-Host "3/4 Firewall-Regel für Port $Port (nur lokales Netz) ..." -ForegroundColor Cyan
Get-NetFirewallRule -DisplayName "AlpinRent" -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName "AlpinRent" -Direction Inbound -Protocol TCP -LocalPort $Port -Action Allow -Profile Domain,Private | Out-Null

Write-Host "4/4 Autostart einrichten ..." -ForegroundColor Cyan
$node = (Get-Command node).Source
$cmd = "/c set PORT=$Port&& set ALPINRENT_DATA=$DataDir&& `"$node`" `"$root\server\src\index.js`" >> `"$DataDir\server.log`" 2>&1"
$action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument $cmd -WorkingDirectory "$root\server"
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
Unregister-ScheduledTask -TaskName "AlpinRent Server" -Confirm:$false -ErrorAction SilentlyContinue
Register-ScheduledTask -TaskName "AlpinRent Server" -Action $action -Trigger $trigger -Settings $settings -Principal $principal | Out-Null
Start-ScheduledTask -TaskName "AlpinRent Server"

$ip = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -notmatch 'Loopback' -and $_.IPAddress -notmatch '^169' } | Select-Object -First 1).IPAddress
Write-Host ""
Write-Host "Fertig! AlpinRent läuft jetzt dauerhaft auf diesem Server." -ForegroundColor Green
Write-Host "  An den Kassen-PCs öffnen:  http://$($ip):$Port"
Write-Host "  Erstanmeldung: admin / admin  (sofort ändern!)"
Write-Host "  Daten & Sicherungen:       $DataDir"
