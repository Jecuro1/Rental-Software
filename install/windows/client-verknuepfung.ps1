# AlpinRent – Desktop-Verknüpfung auf einem Kassen-PC anlegen.
# Öffnet AlpinRent als eigenes Programmfenster (ohne Browser-Leisten) über Microsoft Edge oder Chrome.
param(
  [Parameter(Mandatory = $true)][string]$Server,   # z.B. 192.168.1.10:8080
  [string]$Name = "AlpinRent"
)
$url = if ($Server -match '^https?://') { $Server } else { "http://$Server" }
$browser = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $browser) { Write-Host "Weder Edge noch Chrome gefunden." -ForegroundColor Red; exit 1 }

$lnk = Join-Path ([Environment]::GetFolderPath("Desktop")) "$Name.lnk"
$sh = New-Object -ComObject WScript.Shell
$s = $sh.CreateShortcut($lnk)
$s.TargetPath = $browser
# --lang=de: Datums- und Uhrzeitfelder im deutschen Format (TT.MM.JJJJ, 24 h) – unabhängig von der Sprache des Browsers
$s.Arguments = "--app=$url --start-maximized --kiosk-printing --lang=de"
$s.Description = "AlpinRent Verleih"
$s.Save()
Write-Host "Verknüpfung erstellt: $lnk" -ForegroundColor Green
Write-Host "Hinweis: --kiosk-printing druckt Verträge ohne Druckdialog auf dem Standarddrucker. Entfernen, falls der Dialog gewünscht ist."
Write-Host "Hinweis: --lang=de wirkt nur, wenn Edge/Chrome beim Start nicht schon läuft – sonst in den Browser-Einstellungen Deutsch als Sprache wählen (Datumsfelder TT.MM.JJJJ)."
