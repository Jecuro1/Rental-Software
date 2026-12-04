# ⛷ AlpinRent – lokale Verleih-Software

Verleih-Software für Ski, Snowboard, Schuhe, Helme, E-Bikes, Mountainbikes und alles, was man ausleihen kann –
aufgebaut wie ein klassisches Kassen-/Verleihprogramm: eine Maske pro Aufgabe, alles auf einem Bildschirm, Bedienung per Scanner und Funktionstasten.
**Keine Cloud:** Der Server läuft auf einem PC/Server in Ihrem Geschäft, alle Kassen-PCs
verbinden sich über das lokale Netzwerk. Ihre Daten verlassen nie das Haus.

```
   ┌──────────────┐        LAN        ┌────────────────────────────────┐
   │  Kasse 1 PC  │──────┐            │  AlpinRent-Server              │
   └──────────────┘      │            │  Node.js + SQLite-Datenbank    │
   ┌──────────────┐      ├──────────▶ │  tägliche Sicherung            │
   │  Kasse 2 PC  │──────┤  http://   │  Live-Abgleich (WebSocket)     │
   └──────────────┘      │  server:   └────────────────────────────────┘
   ┌──────────────┐      │  8080
   │ Lager PC     │──────┘
   └──────────────┘
```

## Funktionen

| Maske | Taste | Was es kann |
|---|---|---|
| **Verleih** | `F2` | Eine Maske für alles: Kunde (suchen/anlegen/Abholung übernehmen), Mietzeitraum mit Tage-Schnellwahl, Personen-Tabelle mit Körperdaten und **automatischem Z-Wert nach ISO 11088**, Artikel scannen oder per Kategorie-Knopf, Preise je Position änderbar, Rabatt, Bruchschutz, Kaution, Zahlart, Wechselgeld – `F9` schließt ab und druckt den Vertrag. Ein angefangener Verleih bleibt erhalten, wenn man kurz in eine andere Maske wechselt |
| **Rückgabe** | `F3` | Links die offenen Verträge (heute fällig / überfällig / alle), rechts der Vertrag. Einfach scannen – der Vertrag öffnet sich selbst. Verspätung automatisch, Schaden erfassen, `F9` kassieren, `F10` alle zurück, `F11` Kaution zurück |
| **Kunden** | `F4` | Liste links, Kundenstamm rechts direkt bearbeitbar (inkl. Körperdaten), Verträge und Reservierungen des Kunden, `F11` Verleih starten, `F12` Reservierung |
| **Reservierung** | `F5` | Abholungen heute / morgen / 7 Tage, Detail rechts, **Verfügbarkeitsraster 14 Tage je Kategorie**, Anzahlung, `F9` Ausgeben übernimmt alles in den Verleih |
| **Verträge** | `F6` | Dichte Vertragsliste mit Filter und Summen, Detailmaske mit Verlängern (Preis neu nach Staffel), Tauschen, Artikel hinzufügen, Unterschrift, Storno |
| **Artikel** | `F7` | Kategorien links (Ski, Schuhe, Bike …), Artikelliste mit Status-Filter, Bestandszahlen, Serienanlage, Barcode-Etiketten, Lager-Scan |
| **Kasse** | `F8` | Kassenbuch, Tagesabschluss drucken, Zahlart/Bereich/Steuer, Einlage/Entnahme, CSV-Export |
| **Statistik** | | Umsatz pro Tag, Kategorie, Mitarbeiter, Herkunftsland, Top-Artikel, Ladenhüter |
| **Stammdaten** | | Preislisten mit Saisonzeiträumen, Kategorien, Benutzer & Rollen, Schnell-PIN, Firmendaten & Vertragstext, Datensicherung, Protokoll |

**Bedienung:** `F2`–`F8` wechseln die Maske, `F9`–`F12` sind die Aktionen der jeweiligen Maske (immer unten in der Funktionstastenleiste angezeigt),
`F1` Hilfe, `↑ ↓` + `Enter` in allen Listen, `Esc` schließt, `Strg + K` globale Suche (Kunde, Vertrag, Barcode).
Alle Arbeitsplätze sind **live** verbunden – Änderungen an einer Kasse erscheinen sofort an allen anderen.
Hell- und Dunkelmodus, Scanner-Piepton.

## Installation

### Voraussetzungen
- Ein Rechner als Server (Windows 10/11, Windows Server oder Linux; ein normaler Büro-PC reicht)
- [Node.js 22 LTS](https://nodejs.org) auf dem Server
- Die Kassen-PCs brauchen **nur einen Browser** (Edge oder Chrome)

### Server unter Windows
1. Diesen Ordner auf den Server kopieren, z.B. nach `C:\AlpinRent\programm`
2. PowerShell **als Administrator** öffnen und ausführen:
   ```powershell
   cd C:\AlpinRent\programm
   Set-ExecutionPolicy -Scope Process Bypass
   .\install\windows\server-installieren.ps1
   ```
   Das Skript baut die Software, gibt Port 8080 in der Firewall (nur lokales Netz) frei und richtet den
   automatischen Start beim Hochfahren ein. Am Ende wird die Adresse für die Kassen angezeigt.

### Server unter Linux
```bash
sudo ./install/linux/install.sh
```

### Alternativ: Docker (z.B. auf einem NAS)
```bash
docker compose up -d
```

### Kassen-PCs einrichten
Im Browser `http://<IP-des-Servers>:8080` öffnen – fertig. Für ein eigenes Programmfenster ohne Browser-Leisten:
```powershell
.\install\windows\client-verknuepfung.ps1 -Server 192.168.1.10:8080
```
Unter **Einstellungen → Arbeitsplatz** jedem PC einen Namen geben (z.B. „Kasse 1“).

**Erstanmeldung:** Benutzer `admin`, Passwort `admin` – bitte sofort unter *Einstellungen → Mein Konto* ändern
und danach eigene Benutzer für die Mitarbeiter anlegen.

### Hardware
- **Barcode-Scanner:** jeder USB-/Bluetooth-Scanner im Tastaturmodus (Standard) mit Enter-Suffix – ohne Treiber
- **Drucker:** Verträge, Tagesabschluss und Etiketten laufen über den normalen Druckdialog (A4, Bondrucker, Etikettendrucker)
- **Unterschrift:** Maus, Touchscreen, Stift-Tablet oder Signaturpad mit Maus-Emulation

## Datensicherung
- Automatisch täglich (und beim Start) in `<Datenordner>/backups`, die letzten 30 automatischen Sicherungen bleiben erhalten
- Manuell unter *Einstellungen → Datensicherung* (inkl. Download)
- **Empfehlung:** den Sicherungsordner zusätzlich auf NAS/externe Platte spiegeln
- **Wiederherstellen:** Server stoppen, gewünschte Sicherung als `alpinrent.db` in den Datenordner kopieren, Server starten

## Konfiguration (Umgebungsvariablen)
| Variable | Standard | Bedeutung |
|---|---|---|
| `PORT` | `8080` | Port des Servers |
| `HOST` | `0.0.0.0` | Netzwerkschnittstelle (`127.0.0.1` = nur lokal) |
| `ALPINRENT_DATA` | `server/data` | Ordner für Datenbank, Schlüssel und Sicherungen |
| `ALPINRENT_BACKUPS` | `<DATA>/backups` | Sicherungsordner (z.B. Netzlaufwerk) |
| `ALPINRENT_BACKUP_KEEP` | `30` | Anzahl automatischer Sicherungen |
| `ALPINRENT_TOKEN_HOURS` | `14` | Wie lange eine Anmeldung gültig bleibt |

## Entwicklung
```bash
npm run install:all
npm run dev:server     # API auf :8080
npm run dev:client     # Oberfläche mit Hot-Reload auf :5173
npm test --prefix server
```

Aufbau:
- `server/` – Node.js (Express), SQLite (better-sqlite3, WAL), WebSocket für Live-Updates, JWT-Anmeldung, automatische Sicherung
- `client/` – React + Vite, eigenes Design-System, keine externen Dienste/CDNs (funktioniert ohne Internet)
- `install/` – Installationsskripte für Windows und Linux

> Hinweis zur Bindungseinstellung: Der berechnete Z-Wert ist ein Vorschlag nach der ISO-11088-Tabelle und muss
> vom Techniker an der Bindung eingestellt und geprüft werden.
