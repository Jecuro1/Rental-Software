// Prüft die reinen Helfer für Arbeitsplatz, Ansicht, Verlauf und ladenweite Schalter (client/src/lib/station.js, MENUE-SPEC §7/§8)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  TOOLS_DEFAULT, TILES_DEFAULT, MAX_TILES, withSeps, getView, getProfile, PROFILE_DEFAULT, pushRecent, RECENT_MAX, nameCase, birthdayToday,
  activePay, payOff, missingRequired, opt, secs, soundKind, beepKind
} from '../src/lib/station.js';
import { WERKZEUGE, KACHELN, DRUCKEN, druckenFor } from '../src/lib/menu.js';

test('Vorgaben der Rollen nennen nur bekannte Werkzeuge und Kacheln, höchstens 12 Kacheln', () => {
  for (const role of ['kasse', 'einstellplatz']) {
    for (const id of TOOLS_DEFAULT[role]) assert.ok(WERKZEUGE.some((x) => x.id === id), `${role}: ${id}`);
    for (const id of TILES_DEFAULT[role]) assert.ok(KACHELN.some((x) => x.id === id), `${role}: ${id}`);
    assert.ok(TILES_DEFAULT[role].length <= MAX_TILES);
    assert.equal(TOOLS_DEFAULT[role][0], 'wz.drucken');
  }
  // keine Kachel „Schließen“ (MENUE-SPEC §7.3)
  assert.ok(!KACHELN.some((x) => /schlie/i.test(x.label)));
});

test('ohne gespeicherte Ansicht gilt die Vorgabe der Rolle; unbekannte Rolle = Kasse', () => {
  assert.deepEqual(getView('einstellplatz').tools, TOOLS_DEFAULT.einstellplatz);
  assert.deepEqual(getView('irgendwas').tiles, TILES_DEFAULT.kasse);
  assert.deepEqual(getProfile(), PROFILE_DEFAULT);
});

test('Trenner nur zwischen Gruppenwechseln', () => {
  const items = TOOLS_DEFAULT.kasse.map((id) => WERKZEUGE.find((x) => x.id === id));
  const out = withSeps(items);
  assert.notEqual(out[0], '|');
  assert.notEqual(out.at(-1), '|');
  for (let i = 1; i < out.length; i++) if (out[i] === '|') assert.notEqual(out[i - 1].grp, out[i + 1].grp);
  assert.equal(out.filter((x) => x !== '|').length, items.length);
});

test('Drucken ▾ je Rolle: Einstellplatz ohne Rechnungen, Bondrucker oben', () => {
  assert.deepEqual(druckenFor('kasse', false), DRUCKEN);
  assert.ok(!druckenFor('einstellplatz', false).some((x) => /Rechnung/.test(x.label)));
  assert.equal(druckenFor('kasse', true)[0].id, 'druck.bon');
  assert.equal(druckenFor('einstellplatz', true)[0].id, 'druck.verleihschein');
});

test('Verlauf: neuester vorne, keine Doppelten, höchstens 8', () => {
  let l = [];
  for (let i = 1; i <= 10; i++) l = pushRecent(l, { id: i, name: `K${i}`, no: `K-${i}` }, i);
  assert.equal(l.length, RECENT_MAX);
  assert.equal(l[0].id, 10);
  l = pushRecent(l, { id: 5, name: 'K5' }, 99);
  assert.equal(l[0].id, 5);
  assert.equal(l.filter((x) => x.id === 5).length, 1);
});

test('Namen groß schreiben nur bei ganz klein oder ganz groß', () => {
  assert.equal(nameCase('müller'), 'Müller');
  assert.equal(nameCase('MÜLLER-LÜDENSCHEID'), 'Müller-Lüdenscheid');
  assert.equal(nameCase('McDonald'), 'McDonald');
  assert.equal(nameCase(''), '');
});

test('Zahlungsarten: Vorgabe ohne Rechnung, Bar immer, Reihenfolge bleibt', () => {
  assert.deepEqual(activePay({}), ['bar', 'karte', 'gutschein', 'online']);
  assert.deepEqual(activePay({ pay_methods: ['karte', 'rechnung'] }), ['bar', 'karte', 'rechnung']);
  assert.deepEqual(activePay({ pay_methods: ['karte', 'bar'] }), ['karte', 'bar']);
  assert.equal(payOff({}, 'rechnung'), true);
  assert.equal(payOff({}, 'later'), false);
});

test('Theke & Warnungen: fehlender Schlüssel = Vorgabe, Pflichtfelder', () => {
  assert.equal(opt({}, 'desk_required_enforce'), true);
  assert.equal(opt({ desk_required_enforce: false }, 'desk_required_enforce'), false);
  assert.deepEqual(missingRequired({}, { last_name: 'Huber', first_name: 'Eva' }).map(([k]) => k), ['birth_date']);
  assert.deepEqual(missingRequired({ desk_required: [] }, {}), []);
  assert.equal(opt({}, 'print_prices'), true);
});

test('Zeitgeber, Geburtstag, Tonart', () => {
  assert.equal(secs('10'), 10);
  assert.equal(secs('abc'), 0);
  assert.equal(secs(-5), 0);
  assert.equal(birthdayToday('1980-12-10', new Date(2026, 11, 10)), true);
  assert.equal(birthdayToday('1980-12-11', new Date(2026, 11, 10)), false);
  assert.equal(soundKind(220), 'error');
  assert.equal(soundKind(880), 'scan');
});

test('Warntöne mit höherem Ton zählen als Fehlerton – nicht als „Scan in Ordnung“ (in der Vorgabe aus)', () => {
  // Scan im Betragsfeld verworfen (ui.jsx, 440 Hz) und „voriger Kunde noch offen“ (Rückgabe, 660 Hz)
  assert.equal(beepKind(440, 'error'), 'error');
  assert.equal(beepKind(660, 'error'), 'error');
  assert.ok(getProfile().sounds[beepKind(440, 'error')], 'Warnung ist in der Vorgabe hörbar');
  // ohne Angabe bleibt die Frequenzregel; unbekannte Art fällt auf sie zurück
  assert.equal(beepKind(220), 'error');
  assert.equal(beepKind(1046), 'scan');
  assert.equal(beepKind(660, 'quatsch'), 'scan');
});

test('Quelltext: die Warnungen rufen beep() mit der Art „error“ auf', async () => {
  const { readFileSync } = await import('node:fs');
  const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  assert.match(src('components/ui.jsx'), /beep\(440, 160, 'error'\)/);
  const ret = src('pages/Returns.jsx');
  assert.equal((ret.match(/beep\(660, 140, 'error'\)/g) || []).length, 2);
  assert.doesNotMatch(ret, /beep\(660, 140\)/);
});

test('Rasterspalten: Vorgabe mit Offen/Schutz/Preisliste, Pflichtspalten kommen immer dazu, Unbekanntes fällt weg', async () => {
  const { SPALTEN } = await import('../src/lib/menu.js');
  const { COLS_DEFAULT, COLS_NEED, cleanCols } = await import('../src/lib/station.js');
  const known = SPALTEN.map((x) => x.id);
  for (const r of ['kasse', 'einstellplatz']) {
    assert.ok(COLS_DEFAULT[r].every((id) => known.includes(id)));
    for (const id of ['offen', 'schutz', 'pl', 'nr']) assert.ok(COLS_DEFAULT[r].includes(id), `${r}: ${id}`);
  }
  assert.ok(COLS_NEED.every((id) => SPALTEN.find((x) => x.id === id)?.need));
  assert.deepEqual(getView('kasse', { cols: known }).cols, COLS_DEFAULT.kasse);
  assert.deepEqual(cleanCols(['per', 'xx', 'offen', 'per'], known), ['per', 'art', 'betrag', 'offen']);
  assert.deepEqual(cleanCols(['betrag', 'nr'], known), ['betrag', 'nr', 'art']);
});
