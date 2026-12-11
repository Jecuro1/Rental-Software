/**
 * Gemeinsames Menümodell (MENUE-SPEC §4): EINE Quelle für die Menüleiste (components/MenuBar.jsx), die Befehlssuche
 * (Strg+K, components/CommandPalette.jsx), die F1-Hilfe (components/HelpDialog.jsx) und „Drucken ▾“.
 * Rein, ohne React – mit `node --test` prüfbar (client/test/menu.test.js).
 *
 * Eintrag: { id, label, sub?, icon, (to | run (+ else) | cmd | submenu), keys?, scope?, role?, words?, kat, hidden?, offReason?, danger? }
 *   to      Route über go() der App (mit Verlassen-Sperre); home: true = Theke im Startzustand (wie F2)
 *   run     Kennung im Aktions-Register (lib/menuActions.jsx) – die aktuelle Seite meldet { on, reason, fn }
 *   else    Rückfall, wenn die Seite die Kennung nicht meldet: { cmd } | { to, then? }
 *   cmd     Programmbefehl der App (palette, help, theme, logout, newCustomer, download …)
 *   keys    nur Anzeige; scope 'global' (immer) oder 'page' (nur, wenn die aktuelle Seite die Aktion meldet)
 *   role    'manager' | 'admin' → ohne diese Rolle ausgeblendet
 *   hidden  noch nicht gebaut – erscheint nirgends (seit Schritt 5 ungenutzt)
 *   submenu Untermenü: 'recentCustomers' (Menü), 'drucken'/'service' (Werkzeugleiste/Kacheln)
 *   kasse   nur an der Kasse (Rechnungen) – nicht im „Drucken ▾“ des Einstellplatzes
 * Sichtbar heißt es immer „Verleih“, nie „Vertrag“ (Regel des Inhabers; Test prüft alle Texte).
 */

/** Rückfall-Grund für run-Einträge ohne Meldung der aktuellen Seite (§2) */
export const THEKE_REASON = 'Nur in der Verleihmaske (F2)';

/** Liste „Drucken“ – identisch im Menü „Datei“ und (ab Schritt 5) im Werkzeug „Drucken ▾“ (§7.1) */
export const DRUCKEN = [
  { id: 'druck.verleihschein', label: 'Verleihschein', icon: 'Printer', run: 'druck.verleihschein', words: 'drucken vls lieferschein ausdruck', kat: 'a' },
  { id: 'druck.beides', label: 'Verleihschein + Rechnung', icon: 'Files', run: 'druck.beides', words: 'drucken beides rechnung', kasse: true, kat: 'a' },
  { id: 'druck.rechnung', label: 'Rechnung A4', icon: 'Receipt', run: 'druck.rechnung', words: 'drucken rg rechnung erstellen beleg', kasse: true, kat: 'a' },
  { id: 'druck.bon', label: 'Rechnung Bon', sub: '80 mm', icon: 'ReceiptText', run: 'druck.bon', words: 'bon kassenbon rgb', kasse: true, kat: 'a' },
  { id: 'druck.duplikat', label: 'Duplikat', icon: 'Copy', run: 'druck.duplikat', words: 'kopie nachdruck letzte rechnung', kat: 'a' },
  {
    id: 'druck.unterschreiben', label: 'Verleihschein unterschreiben', sub: 'am Bildschirm', icon: 'Signature', run: 'druck.unterschreiben',
    words: 'unterschrift digital signatur', kat: 'a', offReason: 'In der Verleih-Ansicht (Verleihe › Verleih öffnen)'
  },
  { id: 'druck.bindung', label: 'Verleihschein mit Bindungs-Text', icon: 'FileSignature', run: 'druck.bindung', words: 'zusatztext bindung', kat: 'a' }
];

/**
 * „Drucken ▾“ der Werkzeugleiste je Arbeitsplatz-Rolle (§7.1): Einstellplatz ohne Rechnungen (kasse: true);
 * mit Bondrucker steht „Rechnung Bon“ oben.
 */
export function druckenFor(role, bon) {
  const list = role === 'einstellplatz' ? DRUCKEN.filter((it) => !it.kasse) : DRUCKEN;
  if (!bon) return list;
  const b = list.find((it) => it.id === 'druck.bon');
  return b ? [b, ...list.filter((it) => it !== b)] : list;
}

/** Werkzeugleiste der Theke – feste Liste (§7.2); Auswahl und Reihenfolge je Rolle: lib/station.js TOOLS_DEFAULT */
export const WERKZEUGE = [
  { id: 'wz.drucken', grp: 'druck', label: 'Drucken', icon: 'Printer', submenu: 'drucken', kat: 'a' },
  { id: 'wz.zeitraum', grp: 'zeit', label: 'Zeitraum', icon: 'CalendarDays', run: 'theke.zeitraum', kat: 'a' },
  { id: 'wz.rueckgabezeit', grp: 'zeit', label: 'Rückgabezeit', icon: 'Clock', run: 'theke.zeitraum', kat: 'a' },
  { id: 'wz.kundeSuchen', grp: 'kunde', label: 'Kunde suchen', icon: 'UserSearch', run: 'kunde.suchen', kat: 'a' },
  { id: 'wz.neuerKunde', grp: 'kunde', label: 'Neuer Kunde', icon: 'UserPlus', run: 'kunde.neu', kat: 'a' },
  { id: 'wz.kundeSpeichern', grp: 'kunde', label: 'Kunde speichern', icon: 'Save', run: 'kunde.speichern', kat: 'a' },
  { id: 'wz.akte', grp: 'kunde', label: 'Kundenakte öffnen', icon: 'FolderOpen', run: 'kunde.akte', kat: 'a' },
  { id: 'wz.zurueck', grp: 'kunde', label: 'Vorheriger Kunde', icon: 'ChevronLeft', run: 'kunde.zurueck', kat: 'a' },
  { id: 'wz.vor', grp: 'kunde', label: 'Nächster Kunde', icon: 'ChevronRight', run: 'kunde.vor', kat: 'a' },
  { id: 'wz.abschliessen', grp: 'kunde', label: 'Kunde abschließen', icon: 'CircleX', run: 'vorgang.schliessen', kat: 'a' },
  { id: 'wz.ohneBarcode', grp: 'artikel', label: 'Ohne Barcode', icon: 'PackageSearch', run: 'theke.ohneBarcode', kat: 'a' },
  { id: 'wz.person', grp: 'artikel', label: 'Person hinzufügen', icon: 'UserPlus', run: 'theke.person', kat: 'a' },
  { id: 'wz.tauschen', grp: 'artikel', label: 'Tauschen', icon: 'ArrowLeftRight', run: 'verleih.tauschen', kat: 'a' },
  { id: 'wz.schaden', grp: 'artikel', label: 'Schaden', icon: 'TriangleAlert', run: 'verleih.schaden', kat: 'a' },
  { id: 'wz.storno', grp: 'artikel', label: 'Storno', icon: 'Ban', run: 'verleih.storno', kat: 'a' },
  { id: 'wz.parken', grp: 'vorgang', label: 'Parken', icon: 'PauseCircle', run: 'vorgang.parken', kat: 'a' },
  { id: 'wz.verwerfen', grp: 'vorgang', label: 'Verwerfen', icon: 'Trash2', run: 'vorgang.verwerfen', kat: 'a' },
  { id: 'wz.etikett', grp: 'extra', label: 'Etikett Kunde', icon: 'Tags', run: 'kunde.etikett', kat: 'a' },
  { id: 'wz.zwert', grp: 'extra', label: 'Z-Wert-Rechner', icon: 'Gauge', cmd: 'zwert', kat: 'a' },
  { id: 'wz.benutzer', grp: 'extra', label: 'Benutzer wechseln', icon: 'LogOut', cmd: 'logout', kat: 'a' },
  { id: 'wz.hilfe', grp: 'extra', label: 'Hilfe', icon: 'CircleHelp', cmd: 'help', kat: 'a' }
];

/**
 * Schnellknöpfe (Kacheln) – feste Liste (§7.3); Auswahl je Rolle: lib/station.js TILES_DEFAULT, „Ansicht anpassen“.
 * short = Wort auf der Kachel (einzeilig, ohne Trennung; der volle Name steht im title und in „Ansicht anpassen“)
 */
export const KACHELN = [
  { id: 'k.reservierungen', label: 'Reservierungen', short: 'Reservierung', icon: 'CalendarCheck', run: 'reservierung.uebernehmen', kat: 'a' },
  { id: 'k.rueckgaben', label: 'Rückgaben heute', short: 'Rückgaben', icon: 'Undo2', run: 'theke.rueckgabenHeute', kat: 'a' },
  { id: 'k.alleZurueck', label: 'Alle zurück', icon: 'CheckCheck', run: 'rueckgabe.alle', kat: 'a' },
  { id: 'k.service', label: 'Service', icon: 'Wrench', submenu: 'service', kat: 'a' },
  { id: 'k.stoecke', label: 'Stöcke', icon: 'Ruler', run: 'theke.stoecke', kat: 'a' },
  { id: 'k.ohneBarcode', label: 'Ohne Barcode', icon: 'PackageSearch', run: 'theke.ohneBarcode', kat: 'a' },
  { id: 'k.person', label: 'Person hinzufügen', short: 'Neue Person', icon: 'UserPlus', run: 'theke.person', kat: 'a' },
  { id: 'k.tauschen', label: 'Tauschen', icon: 'ArrowLeftRight', run: 'verleih.tauschen', kat: 'a' },
  { id: 'k.schaden', label: 'Schaden', icon: 'TriangleAlert', run: 'verleih.schaden', kat: 'a' },
  { id: 'k.verlaengern', label: 'Verlängern', icon: 'CalendarPlus', run: 'verleih.verlaengern', kat: 'a' },
  { id: 'k.rabatt', label: 'Rabatt', icon: 'Percent', run: 'kasse.rabatt', kat: 'a' },
  { id: 'k.preis', label: 'Preis ändern', icon: 'PenLine', run: 'kasse.preis', words: 'manuelle preisvergabe handpreis', kat: 'a' },
  { id: 'k.guthaben', label: 'Guthaben auszahlen', short: 'Auszahlen', icon: 'HandCoins', run: 'kasse.guthaben', kat: 'a' },
  { id: 'k.analyse', label: 'Analyse', icon: 'LineChart', run: 'kunde.analyse', kat: 'a' },
  { id: 'k.bindung', label: 'Bindungs-Text', icon: 'FileSignature', run: 'druck.bindung', kat: 'a' },
  { id: 'k.zwert', label: 'Z-Wert-Rechner', short: 'Z-Wert', icon: 'Gauge', cmd: 'zwert', kat: 'a' }
];

/**
 * Leere Theke (ohne Kunde und Vorgang): die gesperrten Kacheln entfallen; die frei gewordenen Plätze füllen Befehle, die
 * ohne Kunden etwas tun – nur Einträge der Menüleiste (ref = Kennung in MENUS), nichts Erfundenes. Nicht dabei, was die
 * Werkzeugleiste schon zeigt (Neuer Kunde, Kunde suchen, Ohne Barcode); dup = gleichwertige Kachel der Rolle (dann entfällt
 * diese). Sie erscheinen nur so weit, wie Plätze frei sind – das Raster behält seine Zeilenzahl.
 */
export const KACHELN_LEER = [
  { id: 'l.verfuegbarkeit', ref: 'verfuegbarkeit', label: 'Verfügbarkeit prüfen', short: 'Verfügbarkeit', icon: 'CalendarSearch' },
  { id: 'l.zwert', ref: 'zwert', label: 'Z-Wert-Rechner', short: 'Z-Wert', icon: 'Gauge', dup: 'k.zwert' },
  { id: 'l.kunden', ref: 'kundenliste', label: 'Kundenliste', short: 'Kunden', icon: 'Users' },
  { id: 'l.artikel', ref: 'artikelliste', label: 'Artikelliste', short: 'Artikel', icon: 'Package' },
  { id: 'l.kasse', ref: 'kasse', label: 'Kasse & Tagesabschluss', short: 'Kasse', icon: 'Banknote' },
  { id: 'l.defekte', ref: 'defekte', label: 'Defekte Artikel', short: 'Defekte', icon: 'CircleAlert' }
];

/**
 * Spalten des Positionsrasters der Theke – feste Liste; Auswahl und Reihenfolge je Rolle: lib/station.js COLS_DEFAULT,
 * „Ansicht anpassen › Spalten“. Status (Symbol) und Aktionen (⋯) stehen immer am Rand und sind hier nicht aufgeführt.
 * need = Pflicht (immer gezeigt), std = in der Vorgabe; head = Kopftext im Raster (sonst label), r = rechtsbündig.
 * Breiten: CSS-Variablen --w-<id> in styles.css (je L und S); „art“ nimmt den Rest (minmax(--w-art, 1fr)).
 */
export const SPALTEN = [
  { id: 'per', label: 'Person', icon: 'Users', std: true },
  { id: 'nr', label: 'Art.-Nr.', icon: 'ScanLine', std: true },
  { id: 'art', label: 'Artikel', sub: 'Modell, darunter Größe und Kategorie', icon: 'Package', need: true },
  { id: 'z', label: 'Z-Wert', icon: 'Gauge', std: true, r: true },
  { id: 'zeit', label: 'Beginn / Ende', icon: 'CalendarDays', std: true },
  { id: 'tage', label: 'Tage', icon: 'Clock', std: true, r: true },
  { id: 'pl', label: 'Preisliste', icon: 'Tags', std: true },
  { id: 'menge', label: 'Menge', icon: 'Layers', r: true },
  { id: 'lp', label: 'Listenpreis', icon: 'Tag', r: true },
  { id: 'rp', label: 'Rabatt %', head: 'R %', icon: 'Percent', std: true, r: true },
  { id: 'betrag', label: 'Betrag', icon: 'Banknote', need: true, r: true },
  { id: 'schutz', label: 'Schutz', sub: 'Bruchschutz anteilig je Zeile', icon: 'CircleDollarSign', std: true, r: true },
  { id: 'offen', label: 'Offen', sub: 'noch zu zahlen, anteilig je Zeile', icon: 'Wallet', std: true, r: true },
  { id: 'anm', label: 'Anmerkung', sub: 'nur, wenn eine Zeile eine hat', icon: 'PenLine', std: true },
  { id: 'ben', label: 'Benutzer', icon: 'UserCog' },
  { id: 'vtr', label: 'Verleih-Nr.', icon: 'FileText' }
];

const SYS = (id, label, sub, icon, bereich, role, kat = 'a', more = {}) => ({
  id, label, sub, icon, to: `/einstellungen?bereich=${bereich}`, role, kat, ...more, words: `einstellungen stammdaten system ${more.words || ''}`.trim()
});

/**
 * Die neun Menüs (§1/§2). Gruppen: { group, col?, items }. col 1|2 = Spalte im zweispaltigen Menü (DESIGN-B §2.4).
 * mn = Zugriffsbuchstabe (Alt+Buchstabe); match = Routen, für die das Menü der „aktive Bereich“ ist.
 */
export const MENUS = [
  {
    id: 'datei', label: 'Datei', mn: 't', groups: [
      { group: 'Drucken', items: DRUCKEN },
      // Sammelzeile: ohne gewählten Verleih entfallen die Druckeinträge oben (statt grau) – hier wird der Verleih gewählt
      { group: 'Beleg', items: [{ id: 'reprint', label: 'Beleg drucken …', sub: 'Verleih aus der Liste wählen', icon: 'History', cmd: 'reprint', words: 'letzte rechnung kassa nachdruck nachdrucken kopie verleihschein', kat: 'a' }] },
      {
        group: 'Arbeitsplatz', items: [
          { id: 'theme', label: (ctx) => (ctx?.theme === 'dark' ? 'Helle Ansicht' : 'Dunkle Ansicht'), icon: (ctx) => (ctx?.theme === 'dark' ? 'Sun' : 'Moon'), cmd: 'theme', words: 'farbe hell dunkel nacht darstellung ansicht', kat: 'a' },
          { id: 'logout', label: 'Benutzer wechseln', sub: 'abmelden', icon: 'LogOut', cmd: 'logout', keys: 'Strg+B', scope: 'global', help: true, words: 'abmelden beenden benutzerwechsel', kat: 'a' }
        ]
      }
    ]
  },
  {
    id: 'verleih', label: 'Verleih', mn: 'v', match: ['/', '/rueckgabe', '/vertraege'], groups: [
      {
        group: 'In der Verleihmaske', col: 1, items: [
          { id: 'theke', label: 'Verleihmaske', short: 'Verleihmaske', sub: 'neuer Vorgang', icon: 'ScanLine', to: '/', home: true, keys: 'F2', scope: 'global', help: true, start: true, words: 'verleih scannen heute start verleihmodus', kat: 'a' },
          { id: 'person', label: 'Person hinzufügen', icon: 'UserPlus', run: 'theke.person', keys: 'F10', scope: 'page', words: 'gruppe mitglied gruppenmitglied familie', kat: 'a' },
          { id: 'ohneBarcode', label: 'Artikel ohne Barcode', icon: 'PackageSearch', run: 'theke.ohneBarcode', else: { to: '/', then: 'theke.ohneBarcode' }, keys: 'F11', scope: 'page', words: 'artikelsuche verleihartikelsuche ohne code', kat: 'a' },
          { id: 'stoecke', label: 'Stöcke …', icon: 'Ruler', run: 'theke.stoecke', words: 'stock stöcke länge', kat: 'a' },
          { id: 'zeitraum', label: 'Zeitraum ändern', sub: 'Ausgabe, Rückgabe, Tage', icon: 'CalendarDays', run: 'theke.zeitraum', words: 'kalender beginnzeit endzeit rückgabe bis dauer tage', kat: 'a' },
          {
            id: 'storno', label: 'Storno', sub: 'Verleih stornieren', icon: 'Ban', run: 'verleih.storno', danger: true, words: 'stornieren löschen', kat: 'a',
            offReason: 'In der Verleih-Ansicht (Verleihe › Verleih öffnen)'
          }
        ]
      },
      {
        group: 'Vorgang', col: 1, items: [
          { id: 'parken', label: 'Vorgang parken', icon: 'PauseCircle', run: 'vorgang.parken', words: 'in arbeit zur seite legen', kat: 'a' },
          { id: 'verwerfen', label: 'Vorgang verwerfen', icon: 'Trash2', run: 'vorgang.verwerfen', danger: true, words: 'alles zurücknehmen abbrechen', kat: 'a' }
        ]
      },
      {
        group: 'Rückgabe & Tausch', col: 2, items: [
          { id: 'rueckgabe', label: 'Rückgabe', short: 'Rückgabe', sub: 'Geräte zurücknehmen', icon: 'Undo2', to: '/rueckgabe', keys: 'F3', scope: 'global', help: true, start: true, words: 'rücknahme zurück retour rückgabemodus', kat: 'a' },
          { id: 'alleZurueck', label: 'Alle zurück', icon: 'CheckCheck', run: 'rueckgabe.alle', words: 'alles zurücknehmen retour', kat: 'a' },
          { id: 'tauschen', label: 'Tauschen', icon: 'ArrowLeftRight', run: 'verleih.tauschen', words: 'gerätetausch tausch', kat: 'a' },
          { id: 'schaden', label: 'Schaden erfassen', icon: 'TriangleAlert', run: 'verleih.schaden', words: 'verlustanzeige defekt bruch', kat: 'a' },
          { id: 'verlaengern', label: 'Verlängern', icon: 'CalendarPlus', run: 'verleih.verlaengern', words: 'dauer länger', kat: 'a' }
        ]
      },
      {
        group: 'Verleihe', col: 2, items: [
          { id: 'verleihe', label: 'Verleihe', short: 'Verleihe', sub: (ctx) => (ctx?.overdue ? `${ctx.overdue} überfällig` : undefined), icon: 'FileText', to: '/vertraege', keys: 'F6', scope: 'global', help: true, start: true, words: 'verleihbrowser liste überfällig', kat: 'a' }
        ]
      }
    ]
  },
  {
    id: 'kunden', label: 'Kunden', mn: 'k', match: ['/kunden'], groups: [
      {
        group: 'In der Verleihmaske', items: [
          { id: 'kundeSuchen', label: 'Kunde suchen', icon: 'UserSearch', run: 'kunde.suchen', else: { cmd: 'palette' }, words: 'kundensuche finden', kat: 'a' },
          { id: 'neuerKunde', label: 'Neuer Kunde', icon: 'UserPlus', run: 'kunde.neu', else: { cmd: 'newCustomer' }, start: true, words: 'kunde anlegen neu', kat: 'a' },
          { id: 'kundeSpeichern', label: 'Kunde speichern', icon: 'Save', run: 'kunde.speichern', keys: 'Strg+S', scope: 'page', words: 'speichern anlegen', kat: 'a' },
          { id: 'kundeAbschliessen', label: 'Kunde abschließen', sub: 'nächster Kunde', icon: 'CircleX', run: 'vorgang.schliessen', keys: 'F12', scope: 'page', words: 'kunde beenden schließen fertig', kat: 'a' },
          { id: 'zuletzt', label: 'Zuletzt bediente Kunden', icon: 'History', submenu: 'recentCustomers', words: 'kunde zurück vor verlauf', kat: 'a' }
        ]
      },
      {
        group: 'Kundenakte', items: [
          { id: 'akte', label: 'Kundenakte öffnen', icon: 'FolderOpen', run: 'kunde.akte', words: 'kunde details stammdaten', kat: 'a' },
          { id: 'analyse', label: 'Kundenverlauf', sub: 'Analyse', icon: 'LineChart', run: 'kunde.analyse', words: 'analyse verlauf historie', kat: 'a' },
          { id: 'kundenliste', label: 'Kundenliste', short: 'Kunden', icon: 'Users', to: '/kunden', keys: 'F4', scope: 'global', help: true, start: true, words: 'kunden kundensuche kundenakte', kat: 'a' }
        ]
      },
      { group: 'Bindung', items: [{ id: 'zwert', label: 'Z-Wert-Rechner …', icon: 'Gauge', cmd: 'zwert', words: 'iso 13993 din bindung einstellen', kat: 'a' }] }
    ]
  },
  {
    id: 'reservierung', label: 'Reservierung', mn: 'r', match: ['/reservierungen'], groups: [
      {
        group: 'Reservierungen', items: [
          { id: 'reservierungen', label: 'Reservierungen', short: 'Reservierungen', icon: 'CalendarDays', to: '/reservierungen', keys: 'F5', scope: 'global', help: true, start: true, words: 'reservierungsliste abholung', kat: 'a' },
          { id: 'neueReservierung', label: 'Neue Reservierung', icon: 'CalendarPlus', to: '/reservierungen?neu=1', start: true, words: 'reservierung anlegen ohne kunde gruppe', kat: 'a' },
          { id: 'reservierungKunde', label: 'Neue Reservierung für diesen Kunden', icon: 'CalendarPlus', run: 'kunde.reservierung', words: 'reservierung aktueller kunde', kat: 'a', offReason: 'Zuerst einen Kunden laden' },
          { id: 'uebernehmen', label: 'Reservierung übernehmen …', sub: 'Abholungen heute', icon: 'CalendarCheck', run: 'reservierung.uebernehmen', else: { to: '/', then: 'reservierung.uebernehmen' }, words: 'reservierung zuordnen abholung ausgeben', kat: 'a' },
          { id: 'verfuegbarkeit', label: 'Verfügbarkeit prüfen', icon: 'CalendarSearch', run: 'reservierung.verfuegbarkeit', else: { to: '/reservierungen', then: 'reservierung.verfuegbarkeit' }, words: 'verfügbar unterdeckung depot bestand', kat: 'a' }
        ]
      }
    ]
  },
  {
    id: 'artikel', label: 'Artikel & Lager', mn: 'a', match: ['/inventar', '/stammdaten'], groups: [
      {
        group: 'Artikel', items: [
          { id: 'artikelliste', label: 'Artikelliste', short: 'Artikel', icon: 'Package', to: '/inventar', keys: 'F7', scope: 'global', help: true, start: true, words: 'inventar lager verleihartikel artikelsuche', kat: 'a' },
          { id: 'artikelNeu', label: 'Neuer Artikel', icon: 'PackagePlus', run: 'artikel.neu', else: { to: '/inventar', then: 'artikel.neu' }, role: 'manager', words: 'artikel anlegen verleihartikel', kat: 'a' },
          { id: 'serie', label: 'Serienanlage …', sub: 'viele gleiche Artikel', icon: 'Layers', run: 'artikel.serie', else: { to: '/inventar', then: 'artikel.serie' }, role: 'manager', words: 'serie import mehrere', kat: 'a' },
          { id: 'etiketten', label: 'Etiketten drucken …', sub: 'Artikel in der Liste wählen', icon: 'Tags', run: 'artikel.etiketten', else: { to: '/inventar' }, words: 'barcode etikett aufkleber', kat: 'a' },
          { id: 'lagerscan', label: 'Lager-Scan', sub: 'Status setzen, Inventur', icon: 'ScanLine', run: 'artikel.lagerscan', else: { to: '/inventar', then: 'artikel.lagerscan' }, words: 'inventur status sperrstatus', kat: 'a' },
          { id: 'defekte', label: 'Defekte Artikel', icon: 'CircleAlert', run: 'artikel.defekte', else: { to: '/inventar', then: 'artikel.defekte' }, words: 'defekt kaputt status', kat: 'a' },
          { id: 'imService', label: 'Artikel im Service', icon: 'Wrench', run: 'artikel.service', else: { to: '/inventar', then: 'artikel.service' }, words: 'service werkstatt sperrstatus', kat: 'a' }
        ]
      },
      {
        group: 'Stammdaten', items: [
          { id: 'verleihStammdaten', label: 'Verleih-Stammdaten', sub: 'Gruppen, Gerätearten, Marken, Modelle, Bindungen', icon: 'Layers', to: '/stammdaten', role: 'manager', words: 'verleihgruppen gerätearten marken modelle bindungen verkaufsartikel preistabelle preislisten rabatt stammdaten', kat: 'a' },
          { id: 'kategorien', label: 'Kategorien', icon: 'Tag', to: '/einstellungen?bereich=categories', role: 'manager', words: 'verleihgruppe gerätearten stammdaten', kat: 'a' },
          { id: 'preislisten', label: 'Preislisten', icon: 'BadgePercent', to: '/einstellungen?bereich=prices', role: 'manager', words: 'preise staffel saison stammdaten', kat: 'a' },
          { id: 'leistungen', label: 'Leistungen', sub: 'Service-Preise', icon: 'ClipboardList', to: '/einstellungen?bereich=services', role: 'manager', words: 'servicearten service werkstatt preise', kat: 'a' }
        ]
      }
    ]
  },
  {
    id: 'kasse', label: 'Kasse', mn: 's', match: ['/kasse'], groups: [
      {
        group: 'In der Verleihmaske', items: [
          { id: 'kassieren', label: 'Kassieren', icon: 'Wallet', run: 'theke.kassieren', keys: 'F9', scope: 'page', words: 'kassa zahlen bezahlen rechnung erstellen anzahlung', kat: 'a' },
          { id: 'rabatt', label: 'Rabatt …', sub: 'gesamt und je Umsatzart', icon: 'Percent', run: 'kasse.rabatt', words: 'rabatt nachlass prozent', kat: 'a' },
          { id: 'preis', label: 'Preis ändern', icon: 'PenLine', run: 'kasse.preis', words: 'manuelle preisvergabe preis handpreis', kat: 'a' },
          { id: 'guthaben', label: 'Guthaben auszahlen', icon: 'HandCoins', run: 'kasse.guthaben', words: 'kundenguthaben auflösen erstatten', kat: 'a' }
        ]
      },
      {
        group: 'Kassenbuch', items: [
          { id: 'kasse', label: 'Kasse & Tagesabschluss', short: 'Kasse', icon: 'Banknote', to: '/kasse', keys: 'F8', scope: 'global', help: true, start: true, words: 'kassa kassenbestand kassenbuch zahlung tagesabschluss z-bericht', kat: 'a' },
          { id: 'tagesabschluss', label: 'Tagesabschluss drucken', icon: 'Printer', run: 'kasse.drucken', else: { to: '/kasse', then: 'kasse.drucken' }, words: 'kassenabschluss z-bericht kassa drucken', kat: 'a' },
          { id: 'einlage', label: 'Bargeld einlegen', icon: 'ArrowDownToLine', run: 'kasse.einlage', else: { to: '/kasse', then: 'kasse.einlage' }, role: 'manager', words: 'einlage kassenlade wechselgeld kassa', kat: 'a' },
          { id: 'entnahme', label: 'Bargeld entnehmen', icon: 'ArrowUpFromLine', run: 'kasse.entnahme', else: { to: '/kasse', then: 'kasse.entnahme' }, role: 'manager', words: 'entnahme kassa bank', kat: 'a' }
        ]
      }
    ]
  },
  {
    id: 'auswertungen', label: 'Auswertungen', mn: 'w', match: ['/auswertungen'], groups: [
      {
        group: 'Auswertungen', items: [
          { id: 'statistik', label: 'Statistik', short: 'Statistik', icon: 'BarChart3', to: '/auswertungen', role: 'manager', start: true, words: 'auswertung umsatz umsatzliste zahlungsliste', kat: 'a' },
          { id: 'offeneBetraege', label: 'Offene Beträge', sub: 'Kundenkonten', icon: 'CircleDollarSign', to: '/vertraege?filter=unpaid', words: 'kundenkonto offen unbezahlt zahlung offene rechnungen', kat: 'a' }
        ]
      },
      {
        group: 'Exporte für Excel', items: [
          { id: 'csvKassenbuch', label: 'Kassenbuch als CSV', icon: 'Download', run: 'export.kassenbuch', else: { to: '/kasse', then: 'export.kassenbuch' }, role: 'manager', words: 'export excel steuerberater finanz kassa', kat: 'a' },
          { id: 'csvKunden', label: 'Kundenliste als CSV', icon: 'Download', cmd: 'download', arg: '/customers/export.csv', role: 'manager', words: 'export excel kunden daten', kat: 'a' },
          { id: 'csvArtikel', label: 'Artikelliste als CSV', icon: 'Download', cmd: 'download', arg: '/articles/export.csv', role: 'manager', words: 'export excel artikel inventar', kat: 'a' }
        ]
      }
    ]
  },
  {
    id: 'system', label: 'System', mn: 'y', match: ['/einstellungen'], groups: [
      {
        group: 'Laden', col: 1, items: [
          SYS('firmendaten', 'Firmendaten', 'Name, Adresse, UID', 'Building2', 'company', 'admin', 'a', { words: 'firma mandant adresse' }),
          SYS('verleihregeln', 'Verleihregeln', 'Rückgabe, Bruchschutz', 'Settings2', 'rules', 'admin', 'a', { words: 'rückgabe bis kulanz bruchschutz mwst ust laufkunde' }),
          SYS('theke-einstellungen', 'Verleihmaske & Warnungen', 'Pflichtfelder, Hinweise', 'SlidersHorizontal', 'desk', 'admin', 'a', { words: 'grundmaske verleihverhalten pflichtfelder warnung bruchschutz feststelltaste' }),
          SYS('texte', 'Texte auf Ausdrucken', 'Bedingungen, Fußtext', 'ScrollText', 'texts', 'admin', 'a', { words: 'verleihbedingungen agb zusatztext formular fußtext bindung' }),
          SYS('zahlungsarten', 'Zahlungsarten', 'aktiv und Reihenfolge', 'Coins', 'payments', 'admin', 'a', { words: 'bar karte rechnung gutschein online kreditverkauf' })
        ]
      },
      {
        group: 'Arbeitsplatz', col: 1, items: [
          SYS('arbeitsplatz', 'Dieser Arbeitsplatz', 'Rolle, Start, Töne, Drucker', 'Monitor', 'station', undefined, 'a', { words: 'arbeitsplatz pc kasse name station rolle einstellplatz töne sound bondrucker timer abmelden' }),
          SYS('ansicht', 'Ansicht anpassen', 'Leiste, Knöpfe, Spalten', 'LayoutGrid', 'view', 'manager', 'a', { words: 'layout toolbar quickbar kacheln schnellknöpfe werkzeugleiste spalten raster' }),
          SYS('darstellung', 'Darstellung', 'Hell/Dunkel, Akzentfarbe', 'Palette', 'look', undefined, 'a', { words: 'farbe farbeinstellungen akzent hell dunkel' })
        ]
      },
      {
        group: 'Benutzer', col: 2, items: [
          SYS('benutzer', 'Benutzer & Rechte', 'Mitarbeiter, Rollen, PIN', 'UserCog', 'users', 'manager', 'a', { words: 'benutzer mitarbeiter rollen pin rechte benutzergruppen' }),
          SYS('konto', 'Mein Konto', 'Passwort ändern', 'KeyRound', 'account', undefined, 'a', { words: 'passwort kennwort konto' })
        ]
      },
      {
        group: 'Daten', col: 2, items: [
          SYS('sicherung', 'Datensicherung', 'Sicherungen & Download', 'HardDriveDownload', 'backup', 'admin', 'a', { words: 'backup sicherung wartung' }),
          SYS('protokoll', 'Änderungsprotokoll', 'Wer hat was geändert', 'Activity', 'audit', 'admin', 'a', { words: 'protokoll system-protokoll log wartung' })
        ]
      }
    ]
  },
  {
    id: 'hilfe', label: 'Hilfe', mn: 'h', groups: [
      {
        group: 'Hilfe', items: [
          { id: 'hilfe', label: 'Hilfe & Tastenkürzel', short: 'Hilfe', icon: 'CircleHelp', cmd: 'help', keys: 'F1', scope: 'global', help: true, words: 'hilfe tasten kürzel handbuch', kat: 'a' },
          { id: 'suchen', label: 'Suchen', sub: 'Kunde, Verleih, Artikel, Befehl', icon: 'Search', cmd: 'palette', keys: 'Strg+K', scope: 'global', help: true, words: 'suche rechnungssuche kundensuche befehl', kat: 'a' },
          { id: 'ueber', label: 'Über AlpinRent', sub: 'Version, Verbindung, Sicherung', icon: 'Info', cmd: 'about', words: 'info version health check', kat: 'a' }
        ]
      }
    ]
  }
];

/**
 * Leiste der Einstellungen (pages/Settings.jsx): dieselbe Gliederung wie das Menü „System“ – Gruppen, Einträge, Untertitel
 * und Rollen kommen aus MENUS, der Bereich aus `?bereich=` des Ziels. Nur in der Leiste kommt „Sortiment“ dazu (Preise,
 * Kategorien, Leistungen – im Menü unter „Artikel & Lager › Stammdaten“). Eintrag: { key, label, sub, role }
 */
const SORTIMENT = {
  group: 'Sortiment', items: [
    { key: 'prices', label: 'Preise', sub: 'Preislisten & Saisonzeiten', role: 'manager' },
    { key: 'categories', label: 'Kategorien', sub: 'Ski, Bikes, Schuhe …', role: 'manager' },
    { key: 'services', label: 'Leistungen', sub: 'Preise der Werkstatt', role: 'manager' }
  ]
};
export function settingsSections() {
  const sys = MENUS.find((m) => m.id === 'system');
  const groups = [...sys.groups.filter((g) => (g.col || 1) === 1), ...sys.groups.filter((g) => g.col === 2)].map((g) => ({
    group: g.group,
    items: g.items.map((it) => ({ key: new URLSearchParams(String(it.to).split('?')[1] || '').get('bereich'), label: textOf(it.label), sub: textOf(it.sub) || '', role: it.role }))
  }));
  return [groups[0], SORTIMENT, ...groups.slice(1)];
}

/** Zugriffsbuchstaben in Menü-Reihenfolge, z. B. { t: 'datei', v: 'verleih', … } */
export const MNEMONICS = Object.fromEntries(MENUS.map((m) => [m.mn, m.id]));

/**
 * Weg zu einem Menüeintrag für Hinweise, z. B. menuPath('texte') → „System › Texte auf Ausdrucken“ – aus dem Modell
 * gebildet, damit Hinweise und Menütitel nie auseinanderlaufen. Unbekannte Kennung: leer.
 */
export function menuPath(id) {
  for (const m of MENUS) for (const g of m.groups) for (const it of g.items) if (it.id === id) return `${m.label} › ${textOf(it.label)}`;
  return '';
}

/** Text eines Feldes, das Zeichenkette oder Funktion (ctx) sein kann */
export const textOf = (v, ctx) => (typeof v === 'function' ? v(ctx) : v);

/** darf der Benutzer den Eintrag sehen? (Rolle; noch nicht gebaute Einträge nie) */
export const allowed = (it, can) => !it.hidden && (!it.role || !can || can(it.role));

/** Menüs mit den sichtbaren Gruppen/Einträgen; leere Gruppen und Menüs entfallen */
export function visibleMenus(can) {
  return MENUS.map((m) => ({
    ...m,
    groups: m.groups.map((g) => ({ ...g, items: g.items.filter((it) => allowed(it, can)) })).filter((g) => g.items.length)
  })).filter((m) => m.groups.length);
}

/** alle Einträge eines Menüs der Reihe nach (Spalte 1 vor Spalte 2) */
export const itemsOf = (menu) => [...menu.groups.filter((g) => (g.col || 1) === 1), ...menu.groups.filter((g) => g.col === 2)].flatMap((g) => g.items);

/** zweispaltig ab 11 Einträgen oder 4 Gruppen (DESIGN-B §2.4) – nur, wenn das Modell Spalten vorsieht */
export const isTwoCol = (menu) => menu.groups.some((g) => g.col === 2) && (itemsOf(menu).length >= 11 || menu.groups.length >= 4);

/** flache Liste für die Befehlssuche: { item, menu, path: 'Verleih › Tauschen' } */
export function flatItems(can, ctx) {
  return visibleMenus(can).flatMap((m) => itemsOf(m).map((item) => ({ item, menu: m, path: `${m.label} › ${textOf(item.label, ctx)}` })));
}

/** Suchtext eines Eintrags der flachen Liste: Text, Stichwörter (auch Begriffe der Vorlage wie „kassa“, „vls“) und Menüname */
export const menuHay = ({ item, menu, path }, ctx) => `${textOf(item.label, ctx)} ${item.words || ''} ${menu.label} ${path}`.toLowerCase();

/** Name ohne Auslassungspunkte („Stöcke …“ → „stöcke“) für den Vergleich */
const plainName = (s) => String(s || '').replace(/\s*…\s*$/, '').trim().toLowerCase();

/**
 * Passung eines Eintrags zum Suchwort t (klein geschrieben), kleiner = besser:
 * 0 Name oder Kurzname gleich · 1 Name/Kurzname beginnt damit · 2 ein Wort im Namen beginnt damit · 3 Name enthält es ·
 * 4 nur Stichwort, Menüname oder Weg · -1 kein Treffer
 */
export function matchRank(t, f, ctx) {
  const name = plainName(textOf(f.item.label, ctx));
  const short = plainName(f.item.short);
  if (name === t || short === t) return 0;
  if (name.startsWith(t) || (short && short.startsWith(t))) return 1;
  if (name.split(/[^\p{L}\p{N}]+/u).some((w) => w && w.startsWith(t))) return 2;
  if (name.includes(t)) return 3;
  return menuHay(f, ctx).includes(t) ? 4 : -1;
}

/**
 * Befehlssuche (Strg+K): Einträge der flachen Liste zum Suchwort, nach Passung sortiert (matchRank); bei Gleichstand
 * Masken (item.to) vor Aktionen, sonst Menü-Reihenfolge. Gesperrte Einträge (isOn(f) falsch) ganz ans Ende – so trifft
 * Enter auf den ersten Treffer nie einen gesperrten. Ohne Suchwort: die kurze Startliste (start: true) in Menü-Reihenfolge.
 */
export function rankItems(term, list, { ctx, isOn = () => true } = {}) {
  const t = String(term || '').trim().toLowerCase();
  if (!t) return list.filter((f) => f.item.start);
  return list
    .map((f, i) => ({ f, i, r: matchRank(t, f, ctx) }))
    .filter((x) => x.r >= 0)
    .map((x) => ({ ...x, off: isOn(x.f) ? 0 : 1, nav: x.f.item.to ? 0 : 1 }))
    .sort((a, b) => a.off - b.off || a.r - b.r || a.nav - b.nav || a.i - b.i)
    .map((x) => x.f);
}

/** Eintrag zu einer Kennung (über alle Menüs, auch ausgeblendete) */
export function findItem(id) {
  for (const m of MENUS) for (const g of m.groups) for (const it of g.items) if (it.id === id) return it;
  return null;
}

/** Menü, dessen Bereich die Route ist (Aktiv-Zustand am Titel); Datei/Hilfe nie */
export function menuForPath(pathname) {
  const p = String(pathname || '/');
  for (const m of MENUS) for (const r of m.match || []) if (r === '/' ? p === '/' : p === r || p.startsWith(`${r}/`)) return m.id;
  return null;
}

/** F1-Hilfe: Tasten mit scope global in fester Reihenfolge F1, F2–F8, Strg+K, Strg+B */
export function shortcutList() {
  const all = MENUS.flatMap((m) => m.groups.flatMap((g) => g.items)).filter((it) => it.help && it.keys && !it.hidden);
  const order = (k) => (/^F\d+$/.test(k) ? Number(k.slice(1)) : k === 'Strg+K' ? 20 : 21);
  return all.sort((a, b) => order(a.keys) - order(b.keys)).map((it) => ({ id: it.id, keys: it.keys, label: it.short || textOf(it.label), role: it.role, to: it.to, home: !!it.home }));
}

/** Einträge mit Theke-Tasten (scope page) – für den Abschnitt „Theke“ der F1-Hilfe */
export const pageKeyItems = () => MENUS.flatMap((m) => m.groups.flatMap((g) => g.items)).filter((it) => it.scope === 'page' && it.keys && !it.hidden);

/** Tastenkürzel zur Anzeige: „Strg+K“ → [„Strg“, „K“] */
export const keyParts = (k) => String(k || '').split('+');
