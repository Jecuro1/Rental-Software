// Prüft das gemeinsame Menümodell (client/src/lib/menu.js, MENUE-SPEC §13.2): eindeutige Kennungen, genau ein Ziel je Eintrag,
// bekannte Aktions-Kennungen, vorhandene Symbole, Zugriffsbuchstaben, Tasten und ihre Gültigkeit, Rollen-Filter,
// Menügröße, Bereichs-Zuordnung der Routen – und dass nirgends „Vertrag“ sichtbar wird (Regel des Inhabers).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as lucide from 'lucide-react';
import {
  MENUS, DRUCKEN, WERKZEUGE, KACHELN, MNEMONICS, THEKE_REASON, textOf, visibleMenus, itemsOf, isTwoCol, flatItems, findItem, menuForPath,
  shortcutList, pageKeyItems, keyParts, menuPath, settingsSections, rankItems, matchRank
} from '../src/lib/menu.js';
import { ICONS } from '../src/components/menuIcons.js';

const menuItems = MENUS.flatMap((m) => m.groups.flatMap((g) => g.items));
const extraItems = [...WERKZEUGE, ...KACHELN];
// DRUCKEN steckt als Gruppe im Menü „Datei“ – dieselben Objekte, daher nicht doppelt zählen
const allItems = [...menuItems, ...extraItems];

/** Kennungen, die eine Seite im Aktions-Register melden darf (MENUE-SPEC §5.3 und die b-Einträge für Schritt 5) */
const RUN_IDS = new Set([
  'druck.verleihschein', 'druck.duplikat', 'druck.beides', 'druck.rechnung', 'druck.bon', 'druck.unterschreiben', 'druck.bindung',
  'theke.kassieren', 'theke.person', 'theke.ohneBarcode', 'theke.stoecke', 'theke.zeitraum', 'theke.person.daten',
  'theke.rueckgabenHeute', 'theke.stoeckeGratis',
  'verleih.storno', 'verleih.tauschen', 'verleih.schaden', 'verleih.verlaengern',
  'vorgang.parken', 'vorgang.verwerfen', 'vorgang.schliessen', 'rueckgabe.alle',
  'kasse.rabatt', 'kasse.preis', 'kasse.guthaben', 'kasse.drucken', 'kasse.einlage', 'kasse.entnahme', 'export.kassenbuch',
  'kunde.suchen', 'kunde.neu', 'kunde.speichern', 'kunde.akte', 'kunde.analyse', 'kunde.reservierung', 'kunde.etikett',
  'kunde.zurueck', 'kunde.vor',
  'reservierung.uebernehmen', 'reservierung.verfuegbarkeit',
  'artikel.neu', 'artikel.serie', 'artikel.etiketten', 'artikel.lagerscan', 'artikel.defekte', 'artikel.service',
  'fokus.scan'
]);
/** Programmbefehle, die die App (App.jsx `commands`) heute ausführt */
const APP_CMDS = new Set(['palette', 'help', 'theme', 'logout', 'newCustomer', 'download', 'reprint', 'zwert', 'about']);
/** Routen der App (App.jsx <Routes>) */
const ROUTES = ['/', '/rueckgabe', '/vertraege', '/reservierungen', '/kunden', '/inventar', '/stammdaten', '/kasse', '/auswertungen', '/einstellungen'];
const routeOk = (to) => ROUTES.includes(to.split('?')[0]);

const ctxs = [{ theme: 'light', overdue: 0 }, { theme: 'dark', overdue: 4 }];
const ROLES = { staff: 0, manager: 1, admin: 2 };
const canAs = (role) => (need) => ROLES[role] >= ROLES[need];

test('Kennungen sind eindeutig über alle Menüs, Werkzeuge und Kacheln', () => {
  const ids = allItems.map((it) => it.id);
  const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
  assert.deepEqual(dup, []);
  for (const it of DRUCKEN) assert.ok(menuItems.includes(it), `${it.id} fehlt im Menü Datei`);
});

test('jeder Eintrag hat genau ein Ziel (to | run | cmd | submenu)', () => {
  for (const it of allItems) {
    const n = ['to', 'run', 'cmd', 'submenu'].filter((k) => it[k] != null).length;
    assert.equal(n, 1, `${it.id}: ${n} Ziele`);
    if (it.to) assert.ok(routeOk(it.to), `${it.id}: unbekannte Route ${it.to}`);
    if (it.else) {
      assert.ok(it.run, `${it.id}: else nur mit run`);
      assert.ok(!!it.else.cmd !== !!it.else.to, `${it.id}: else braucht genau cmd oder to`);
      if (it.else.cmd) assert.ok(APP_CMDS.has(it.else.cmd), `${it.id}: else.cmd ${it.else.cmd}`);
      if (it.else.to) assert.ok(routeOk(it.else.to), `${it.id}: else.to ${it.else.to}`);
      if (it.else.then) assert.equal(it.else.then, it.run, `${it.id}: then muss die eigene Kennung sein`);
    }
    if (it.cmd === 'download') assert.match(it.arg || '', /^\/[a-z]/, `${it.id}: download ohne Adresse`);
  }
});

test('run-Kennungen stehen in der Liste aus MENUE-SPEC §5.3; Befehle sichtbarer Einträge kennt die App', () => {
  for (const it of allItems) if (it.run) assert.ok(RUN_IDS.has(it.run), `${it.id}: run ${it.run} unbekannt`);
  for (const it of allItems) if (it.cmd) assert.ok(APP_CMDS.has(it.cmd), `${it.id}: Befehl ${it.cmd} fehlt in App.jsx`);
  // seit Schritt 5 ist alles gebaut: kein Eintrag ausgeblendet, keiner mehr in Kategorie b (Später = nicht im Modell)
  for (const it of allItems) {
    assert.equal(it.kat, 'a', `${it.id}: Kategorie ${it.kat}`);
    assert.ok(!it.hidden, `${it.id}: ist ausgeblendet`);
  }
});

test('jedes Symbol existiert in lucide-react und ist in menuIcons.js eingetragen', () => {
  for (const it of allItems) {
    for (const ctx of ctxs) {
      const name = textOf(it.icon, ctx);
      assert.ok(name, `${it.id}: kein Symbol`);
      assert.ok(lucide[name], `${it.id}: Symbol ${name} gibt es in lucide-react nicht`);
      assert.equal(ICONS[name], lucide[name], `${it.id}: Symbol ${name} fehlt in menuIcons.js`);
    }
  }
});

test('Zugriffsbuchstaben: eindeutig, nicht D/E/F, im Titel enthalten', () => {
  const mns = MENUS.map((m) => m.mn);
  assert.equal(new Set(mns).size, mns.length);
  for (const m of MENUS) {
    assert.match(m.mn, /^[a-z]$/);
    assert.ok(!['d', 'e', 'f'].includes(m.mn), `${m.label}: ${m.mn} ist für den Browser reserviert`);
    assert.ok(m.label.toLowerCase().includes(m.mn), `${m.label} enthält ${m.mn} nicht`);
    assert.equal(MNEMONICS[m.mn], m.id);
  }
  assert.deepEqual(MENUS.map((m) => m.label), ['Datei', 'Verleih', 'Kunden', 'Reservierung', 'Artikel & Lager', 'Kasse', 'Auswertungen', 'System', 'Hilfe']);
});

test('Tasten: global eindeutig aus F1–F8/Strg+K/Strg+B, Seite aus F9–F12/Strg+S, keine Umschalt-/Strg-F-Kombination', () => {
  const GLOBAL = /^(F[1-8]|Strg\+K|Strg\+B)$/;
  const PAGE = /^(F9|F1[0-2]|Strg\+S)$/;
  const withKeys = menuItems.filter((it) => it.keys);
  for (const it of withKeys) {
    assert.ok(['global', 'page'].includes(it.scope), `${it.id}: Taste ohne scope`);
    assert.match(it.keys, it.scope === 'global' ? GLOBAL : PAGE, `${it.id}: ${it.keys} passt nicht zu ${it.scope}`);
    assert.doesNotMatch(it.keys, /Umschalt|Shift|Strg\+F\d/);
  }
  const g = withKeys.filter((it) => it.scope === 'global').map((it) => it.keys);
  assert.equal(new Set(g).size, g.length, 'globale Tasten doppelt');
  const p = withKeys.filter((it) => it.scope === 'page').map((it) => it.keys);
  assert.equal(new Set(p).size, p.length, 'Seiten-Tasten doppelt');
  for (const k of ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'Strg+K', 'Strg+B']) assert.ok(g.includes(k), `${k} fehlt im Modell`);
  for (const k of ['F9', 'F10', 'F11', 'F12', 'Strg+S']) assert.ok(p.includes(k), `${k} fehlt im Modell`);
});

test('F1-Hilfe: Reihenfolge der Tasten und Theke-Tasten aus dem Modell', () => {
  assert.deepEqual(shortcutList().map((k) => k.keys), ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'Strg+K', 'Strg+B']);
  const f = Object.fromEntries(shortcutList().map((k) => [k.keys, k]));
  assert.equal(f.F2.to, '/');
  assert.equal(f.F2.home, true);
  assert.equal(f.F4.label, 'Kunden');
  assert.equal(f.F6.to, '/vertraege');
  assert.equal(f.F8.to, '/kasse');
  assert.deepEqual(pageKeyItems().map((it) => it.keys).sort(), ['F10', 'F11', 'F12', 'F9', 'Strg+S']);
  assert.deepEqual(keyParts('Strg+K'), ['Strg', 'K']);
});

test('kein sichtbarer Text enthält „Vertrag“', () => {
  const texts = [];
  for (const m of MENUS) {
    texts.push(m.label);
    for (const g of m.groups) texts.push(g.group);
  }
  for (const it of allItems) {
    for (const ctx of ctxs) for (const k of ['label', 'sub', 'short']) if (it[k]) texts.push(textOf(it[k], ctx));
    if (it.words) texts.push(it.words);
    if (it.offReason) texts.push(it.offReason);
  }
  texts.push(THEKE_REASON);
  const bad = texts.filter((t) => /vertrag/i.test(String(t)));
  assert.deepEqual(bad, []);
});

test('Rollen: Mitarbeiter sieht keinen Eintrag mit Rolle, Admin alle nicht ausgeblendeten', () => {
  const staff = flatItems(canAs('staff'), ctxs[0]);
  assert.ok(staff.length > 20);
  assert.deepEqual(staff.filter((x) => x.item.role).map((x) => x.item.id), []);
  const admin = flatItems(canAs('admin'), ctxs[0]);
  assert.deepEqual(admin.map((x) => x.item.id).sort(), menuItems.filter((it) => !it.hidden).map((it) => it.id).sort());
  const manager = flatItems(canAs('manager'), ctxs[0]).map((x) => x.item.id);
  assert.ok(manager.includes('benutzer') && !manager.includes('sicherung'));
  // leere Menüs entfallen (Auswertungen hat für Mitarbeiter nur Leitungs- oder noch nicht gebaute Einträge)
  for (const m of visibleMenus(canAs('staff'))) assert.ok(m.groups.length && m.groups.every((g) => g.items.length));
  // Pfad für die Befehlssuche
  const t = admin.find((x) => x.item.id === 'tauschen');
  assert.equal(t.path, 'Verleih › Tauschen');
});

test('jeder Menüeintrag ist in der Befehlssuche auffindbar und Menüs haben höchstens 14 Einträge', () => {
  const admin = flatItems(canAs('admin'), ctxs[1]);
  for (const it of menuItems.filter((x) => !x.hidden)) assert.ok(admin.some((x) => x.item === it), `${it.id} fehlt in der Suche`);
  for (const m of MENUS) assert.ok(itemsOf(m).length <= 14, `${m.label}: ${itemsOf(m).length} Einträge`);
  const verleih = MENUS.find((m) => m.id === 'verleih');
  assert.equal(isTwoCol(verleih), true);
  assert.equal(isTwoCol(MENUS.find((m) => m.id === 'hilfe')), false);
  assert.ok(flatItems(canAs('staff'), ctxs[0]).some((x) => x.item.start), 'Startliste der Suche ist leer');
});

test('Bereich der Route (aktiver Menütitel)', () => {
  assert.equal(menuForPath('/'), 'verleih');
  assert.equal(menuForPath('/rueckgabe'), 'verleih');
  assert.equal(menuForPath('/vertraege'), 'verleih');
  assert.equal(menuForPath('/vertraege/12'), 'verleih');
  assert.equal(menuForPath('/kunden'), 'kunden');
  assert.equal(menuForPath('/kunden/5'), 'kunden');
  assert.equal(menuForPath('/reservierungen'), 'reservierung');
  assert.equal(menuForPath('/inventar'), 'artikel');
  assert.equal(menuForPath('/kasse'), 'kasse');
  assert.equal(menuForPath('/auswertungen'), 'auswertungen');
  assert.equal(menuForPath('/einstellungen'), 'system');
  assert.equal(menuForPath('/rueckgabexyz'), null);
});

test('Texte, die vom Zustand abhängen', () => {
  const theme = findItem('theme');
  assert.equal(textOf(theme.label, { theme: 'dark' }), 'Helle Ansicht');
  assert.equal(textOf(theme.label, { theme: 'light' }), 'Dunkle Ansicht');
  assert.equal(textOf(theme.icon, { theme: 'dark' }), 'Sun');
  assert.equal(findItem('gibtsnicht'), null);
});

test('Hinweis-Wege kommen aus dem Modell (menuPath)', () => {
  assert.equal(menuPath('texte'), 'System › Texte auf Ausdrucken');
  assert.equal(menuPath('verleihStammdaten'), 'Artikel & Lager › Verleih-Stammdaten');
  // „Kategorien“ gibt es nicht mehr doppelt – die Verleihgruppen liegen in den Verleih-Stammdaten
  assert.equal(menuPath('kategorien'), '');
  const all = MENUS.flatMap((m) => m.groups.flatMap((g) => g.items));
  assert.ok(!all.some((it) => textOf(it.label) === 'Kategorien' || /bereich=categories/.test(it.to || '')));
  assert.ok(!settingsSections().flatMap((g) => g.items).some((it) => it.key === 'categories'));
  assert.equal(menuPath('leistungen'), 'Artikel & Lager › Leistungen');
  assert.equal(menuPath('konto'), 'System › Mein Konto');
  assert.equal(menuPath('gibtsnicht'), '');
});

test('Einstellungs-Leiste folgt dem Menü „System“; jedes ?bereich= im Menü hat einen Eintrag', () => {
  const secs = settingsSections();
  const sys = MENUS.find((m) => m.id === 'system');
  assert.deepEqual(secs.filter((g) => g.group !== 'Sortiment').map((g) => g.group), sys.groups.map((g) => g.group));
  const keys = secs.flatMap((g) => g.items.map((it) => it.key));
  assert.equal(new Set(keys).size, keys.length, 'Bereich doppelt');
  for (const it of MENUS.flatMap((m) => m.groups.flatMap((g) => g.items))) {
    const b = /bereich=(\w+)/.exec(it.to || '')?.[1];
    if (b) assert.ok(keys.includes(b), `Bereich ${b} fehlt in der Leiste`);
  }
  for (const it of secs.flatMap((g) => g.items)) assert.ok(it.label && it.sub && it.sub.length <= 27, `Untertitel zu lang oder leer: ${it.label}`);
});

test('Befehlssuche: Treffer nach Passung, Masken vor Aktionen, Gesperrte ans Ende (rankItems)', () => {
  const ctx = { theme: 'light', overdue: 0 };
  const list = flatItems(canAs('admin'), ctx);
  // leere Theke: ohne Kunde/Vorgang sind Druck- und Theke-Aktionen gesperrt, Masken und Befehle frei
  const leer = (f) => !f.item.run;
  const first = (q, isOn) => rankItems(q, list, { ctx, isOn })[0]?.item.id;
  for (const isOn of [undefined, leer]) {
    assert.equal(first('rückgabe', isOn), 'rueckgabe');
    assert.equal(first('Rückgabe ', isOn), 'rueckgabe');
    assert.equal(first('kasse', isOn), 'kasse');
    // „verleih“: Verleihmaske (Hauptschirm) zuerst, gleich danach die Liste der Verleihe
    assert.deepEqual(rankItems('verleih', list, { ctx, isOn }).slice(0, 2).map((f) => f.item.id), ['theke', 'verleihe']);
    assert.equal(first('artikel', isOn), 'artikelliste');
    assert.equal(first('kunden', isOn), 'kundenliste');
  }
  // Gesperrte nie vor Freien – Enter auf den ersten Treffer trifft nie einen gesperrten
  for (const q of ['verleih', 'kasse', 'rechnung', 'drucken', 'kunde', 'stöcke']) {
    const r = rankItems(q, list, { ctx, isOn: leer });
    const firstOff = r.findIndex((f) => !leer(f));
    if (firstOff >= 0) assert.ok(r.slice(firstOff).every((f) => !leer(f)), `${q}: Freier nach Gesperrtem`);
  }
  // Rangstufen
  const f = (id) => list.find((x) => x.item.id === id);
  assert.equal(matchRank('rückgabe', f('rueckgabe'), ctx), 0);
  assert.equal(matchRank('stöcke', f('stoecke'), ctx), 0); // „Stöcke …“ ohne Auslassungspunkte
  assert.equal(matchRank('verleih', f('verleihe'), ctx), 1);
  assert.equal(matchRank('barcode', f('ohneBarcode'), ctx), 2);
  assert.equal(matchRank('abschluss', f('kasse'), ctx), 3);
  assert.equal(matchRank('rückgabe', f('zeitraum'), ctx), 4);
  assert.equal(matchRank('gibtsnicht', f('zeitraum'), ctx), -1);
  // „einstellungen“ findet alle Einträge des Menüs System (Stichwort aus SYS), der erste ist eine Maske
  const sys = MENUS.find((m) => m.id === 'system').groups.flatMap((g) => g.items.map((it) => it.id));
  const ein = rankItems('einstellungen', list, { ctx }).map((x) => x.item.id);
  for (const id of sys) assert.ok(ein.includes(id), `einstellungen findet ${id} nicht`);
  assert.equal(ein[0], 'firmendaten');
  // ohne Suchwort: die Startliste in Menü-Reihenfolge
  assert.deepEqual(rankItems('', list, { ctx }).map((x) => x.item.id), list.filter((x) => x.item.start).map((x) => x.item.id));
});
