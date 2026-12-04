# ⛷ AlpinRent – lokale Verleih-Software

Moderne Software für Ski-, Snowboard- und Sportverleih mit Werkstatt, Skidepot, Shop und Kasse.
**Keine Cloud:** Der Server läuft auf einem PC/Server in Ihrem Geschäft, alle Kassen- und Werkstatt-PCs
verbinden sich über das lokale Netzwerk. Ihre Daten verlassen nie das Haus.

```
   ┌──────────────┐        LAN        ┌────────────────────────────────┐
   │  Kasse 1 PC  │──────┐            │  AlpinRent-Server              │
   └──────────────┘      │            │  Node.js + SQLite-Datenbank    │
   ┌──────────────┐      ├──────────▶ │  tägliche Sicherung            │
   │  Kasse 2 PC  │──────┤  http://   │  Live-Abgleich (WebSocket)     │
   └──────────────┘      │  server:   └────────────────────────────────┘
   ┌──────────────┐      │  8080
   │ Werkstatt PC │──────┘
   └──────────────┘
```

## Funktionen

| Bereich | Was es kann |
|---|---|
| **Verleih (F2)** | Kunde suchen/anlegen, mehrere Personen pro Vertrag (Familien/Gruppen), Körperdaten, **automatische Z-Wert-Berechnung nach ISO 11088**, Artikel per Barcode scannen, Preisstaffel nach Tagen, Rabatt, Bruch-/Diebstahlschutz, Kaution, Teil- und Vorauszahlung, Unterschrift am Bildschirm/Signaturpad, Vertrag drucken |
| **Rückgabe (F3)** | Einfach scannen – Vertrag wird automatisch gefunden, auch mehrere Kunden durcheinander. Verspätungsgebühr automatisch, Schaden melden → Artikel geht direkt in die Werkstatt, Restbetrag kassieren mit Wechselgeldrechner, Kaution zurück |
| **Verträge** | Filter: offen, heute fällig, überfällig, unbezahlt. Verlängern (Preis wird neu berechnet), Artikel tauschen (Schuh passt nicht / Upgrade), Artikel nachträglich hinzufügen, Storno |
| **Reservierungen** | Telefon-/Hotel-/Online-Reservierungen mit **Verfügbarkeitsprüfung je Kategorie**, 10-Tage-Verfügbarkeitsübersicht, Anzahlung, „Ausgeben“ übernimmt alles in den Verleih |
| **Kunden** | Kundenakte mit Historie, Körperdaten werden fürs nächste Mal gemerkt, Stammrabatt, Sperre, DSGVO-Löschung (Anonymisierung), CSV-Export |
| **Inventar** | Artikel mit Barcode, Länge/Größe, Saison, Einkaufspreis, Zustand, Einsatz- und Umsatzstatistik, Amortisation, Serienanlage, Barcode-Etiketten drucken, Lager-Scan (Status per Scanner setzen) |
| **Werkstatt** | Kanban-Board (Drag & Drop) für Kunden-Service und interne Wartung der Mietflotte, Service-Preisliste, Express-Aufträge, Bezahlung |
| **Skidepot** | Fächerübersicht, Vergabe, Bezahlung, Auschecken |
| **Shop** | Zubehörverkauf per Barcode oder Kachel |
| **Kasse** | Kassenbuch, Tagesabschluss drucken, Aufteilung nach Zahlart/Bereich/Steuersatz, Einlage/Entnahme, CSV-Export für Steuerberater |
| **Auswertungen** | Umsatz pro Tag, Kategorie, Mitarbeiter, Herkunftsland, Top-Artikel, Ladenhüter |
| **Verwaltung** | Preislisten mit Saisonzeiträumen, Kategorien, Benutzer & Rollen (Mitarbeiter/Leitung/Admin), Schnell-PIN, Firmendaten & Vertragstext, Datensicherung, Änderungsprotokoll |

**Bedienung:** `F2` Neuer Verleih · `F3` Rückgabe · `F4` Kunden · `Strg + K` globale Suche (Kunde, Vertrag, Barcode, Funktion).
Alle Arbeitsplätze sind **live** verbunden – Änderungen an einer Kasse erscheinen sofort an allen anderen.
Hell- und Dunkelmodus, Scanner-Piepton, für Touchscreens geeignet.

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
