// Prüft den Kunden im Formularband (client/src/desk/customer.js, SPEC §1.2) und die Vorgangs-Helfer aus
// lib/rental/model.js (nameKey, dirtyReasons, personFromRental, rowFlags).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BAND_FIELDS, formFrom, baseFrom, changedFields, isNewOf, newModeOf, putBody, conflicts, conflictLine, afterSave, liveMerge, takeTheirs, createBody, dupQueries,
  dupMatches, mergeIntoExisting, saveProblem, emailOdd, personPull, bandSnapshot
} from '../src/desk/customer.js';
import { nameKey, dirtyReasons, personFromRental, rowFlags, newPerson, personFromCustomer } from '../src/lib/rental/model.js';
import { DATE_HINT } from '../src/lib/format.js';

const kunde = { id: 2, customer_no: 'K-2026-000002', first_name: 'Max', last_name: 'Müller', phone: '+43 660 1234567', hotel: 'Post', country: 'AT', birth_date: '1980-03-01', height_cm: 180, weight_kg: 80, shoe_size: 44, sole_length_mm: 310, skier_type: '2', notes: null };

test('nameKey: Umlaute, ß, Akzente, Leerraum', () => {
  assert.equal(nameKey('Müller'), nameKey('Mueller'));
  assert.equal(nameKey('  Hélène   Straß '), 'helene strass');
  assert.equal(nameKey(null), '');
});

test('geänderte Felder: Band gegen Stand, Maße der Kundenperson nur wenn nicht leer (Leeren löscht nichts)', () => {
  const base = baseFrom(kunde);
  const form = formFrom(kunde);
  const p = personFromCustomer(kunde);
  assert.deepEqual(changedFields(form, base, p), []);
  assert.deepEqual(changedFields({ ...form, hotel: 'Hotel Test', notes: '  ' }, base, p), ['hotel']);
  assert.deepEqual(changedFields(form, base, { ...p, weight_kg: '81,5', height_cm: '' }), ['weight_kg']);
  assert.deepEqual(changedFields(form, base, { ...p, weight_kg: '80,0' }), []); // gleiche Zahl
  assert.deepEqual(changedFields(form, base, null), []);
  assert.equal(BAND_FIELDS.length, 12);
});

test('Neukunde erfasst (§1.3): ein Suchbegriff im Nachnamen allein ist kein Neukunde – erst ein weiteres Feld oder die Wahl', () => {
  const nur = { ...formFrom({ country: 'AT' }), last_name: 'Mü' };
  assert.equal(isNewOf(nur, false), true); // anlegbar (Strg+S, F9) bleibt er
  assert.equal(newModeOf(nur, false, false), false);
  assert.equal(newModeOf(nur, false, true), true); // „als neuen Kunden erfassen“ / Suche ohne Wahl verlassen
  assert.equal(newModeOf({ ...nur, first_name: 'Max' }, false, false), true);
  assert.equal(newModeOf({ ...nur, country: 'DE' }, false, false), false); // Staat zählt nicht
  assert.equal(newModeOf(nur, true, true), false); // geladener Kunde
  assert.equal(newModeOf(formFrom({ country: 'AT' }), false, true), false); // gewählt, aber noch nichts eingetragen
  // für „Vorgang offen“ gilt newMode: nur Suchbegriff → nicht dirty, mit Wahl → „neuer Kunde erfasst“
  assert.deepEqual(dirtyReasons({ persons: [] }, { isNew: newModeOf(nur, false, false), form: nur }), []);
  assert.deepEqual(dirtyReasons({ persons: [] }, { isNew: newModeOf(nur, false, true), form: nur }).map((r) => r.key), ['newCustomer']);
});

test('Neukunde-Modus, Prüfung vor dem Speichern, E-Mail-Warnung', () => {
  assert.equal(isNewOf(formFrom({}), false), false);
  assert.equal(isNewOf({ ...formFrom({}), country: 'AT' }, false), false);
  assert.equal(isNewOf({ ...formFrom({}), last_name: 'Neu' }, false), true);
  assert.equal(isNewOf({ ...formFrom({}), last_name: 'Neu' }, true), false);
  assert.deepEqual(saveProblem({ last_name: ' ' }), { field: 'last_name', text: 'Nachname fehlt' });
  assert.deepEqual(saveProblem({ last_name: 'X' }, { dateOk: false }), { field: 'birth_date', text: DATE_HINT });
  assert.equal(saveProblem({ last_name: 'X' }), null);
  assert.equal(emailOdd('a@b.at'), false);
  assert.equal(emailOdd('a@b'), true);
  assert.equal(emailOdd(''), false);
});

test('PUT nur mit geänderten Feldern, Gewicht/Schuh als Zahl; nach dem PUT bleibt weiter Getipptes', () => {
  const form = { ...formFrom(kunde), hotel: 'Hotel Test' };
  const p = { ...personFromCustomer(kunde), weight_kg: '81,5' };
  assert.deepEqual(putBody(['hotel', 'weight_kg'], form, p), { hotel: 'Hotel Test', weight_kg: 81.5 });
  const sent = { hotel: 'Hotel Test' };
  const saved = { ...kunde, hotel: 'Hotel Test' };
  const r = afterSave({ ...form, hotel: 'Hotel Test 2', city: 'Wien' }, sent, saved);
  assert.equal(r.form.hotel, 'Hotel Test 2'); // während des PUT weiter getippt
  assert.equal(r.form.city, ''); // nicht gesendet → Serverstand
  assert.equal(r.base.hotel, 'Hotel Test');
  assert.equal(r.base.weight_kg, 80);
});

test('Konflikt: am anderen Platz geändert und anders als hier → Rückfrage je Feld', () => {
  const base = baseFrom(kunde);
  const form = { ...formFrom(kunde), hotel: 'Hotel Test', phone: '+43 1' };
  const fresh = { ...kunde, hotel: 'X', phone: '+43 1' };
  const c = conflicts(['hotel', 'phone'], base, fresh, form, null);
  assert.deepEqual(c, [{ field: 'hotel', label: 'Hotel', there: 'X', here: 'Hotel Test' }]);
  assert.equal(conflictLine(c[0]), 'Hotel: dort jetzt „X“, hier „Hotel Test“.');
  assert.deepEqual(conflicts(['hotel'], base, kunde, form, null), []); // Server unverändert
  // Maß: dort 82, hier 81,5
  const cm = conflicts(['weight_kg'], base, { ...kunde, weight_kg: 82 }, form, { weight_kg: '81,5' });
  assert.deepEqual(cm, [{ field: 'weight_kg', label: 'Gewicht (kg)', there: '82', here: '81.5' }]);
});

test('Live: nicht geänderte Felder übernehmen, geänderte bleiben (base auch!) und werden markiert', () => {
  const st = { form: { ...formFrom(kunde), hotel: 'Hotel Test' }, base: baseFrom(kunde), remote: {} };
  const fresh = { ...kunde, hotel: 'X', city: 'Lech', weight_kg: 85 };
  const r = liveMerge(st, fresh, ['hotel']);
  assert.equal(r.form.hotel, 'Hotel Test');
  assert.equal(r.base.hotel, 'Post'); // base bleibt – sonst fände die Konfliktprüfung die fremde Änderung nicht
  assert.equal(r.remote.hotel, 'X');
  assert.equal(r.form.city, 'Lech');
  assert.equal(r.base.city, 'Lech');
  assert.equal(r.base.weight_kg, 85);
  // Live kam VOR Strg+S: Konfliktprüfung findet die fremde Änderung
  assert.equal(conflicts(['hotel'], r.base, fresh, r.form, null).length, 1);
  // eigenes PUT: Live-Ereignis ändert nichts
  const own = liveMerge({ form: formFrom(kunde), base: baseFrom(kunde), remote: {} }, kunde, []);
  assert.deepEqual(own.form, formFrom(kunde));
  assert.deepEqual(own.remote, {});
  // „Andere behalten“
  const t = takeTheirs(r, fresh, ['hotel']);
  assert.equal(t.form.hotel, 'X');
  assert.equal(t.base.hotel, 'X');
  assert.equal(t.remote.hotel, undefined);
});

test('Neukunde: Body mit befüllten Feldern, AT/de/Rabatt 0; Dublettensuche und Treffer', () => {
  const form = { ...formFrom({}), last_name: 'Müller', first_name: 'Max', phone: '0660 123 4567' };
  assert.deepEqual(createBody(form, { weight_kg: '72,5', height_cm: '' }), { last_name: 'Müller', first_name: 'Max', phone: '0660 123 4567', weight_kg: 72.5, country: 'AT', language: 'de', discount_percent: 0 });
  assert.deepEqual(dupQueries(form), [{ q: 'Max Müller', limit: 50 }, { q: 'mueller', limit: 100 }, { q: '234567', limit: 50 }]);
  assert.deepEqual(dupQueries({ last_name: 'Huber', phone: '12' }), [{ q: 'Huber', limit: 100 }]);
  const hits = dupMatches(
    [
      [{ id: 2, first_name: 'Max', last_name: 'Mueller', phone: '' }, { id: 3, first_name: 'Moritz', last_name: 'Müller', phone: '' }],
      [{ id: 2, first_name: 'Max', last_name: 'Mueller' }],
      [{ id: 4, first_name: 'Eva', last_name: 'Bauer', phone: '+43 660 1234567' }, { id: 5, first_name: 'Udo', last_name: 'Lang', phone: '+49 171 9234567' }]
    ],
    form
  );
  assert.deepEqual(hits.map((c) => c.id), [2, 4]);
  // übernehmen: leere Felder des Gefundenen bekommen die Bandeingaben
  const m = mergeIntoExisting({ ...form, hotel: 'Post' }, { ...kunde, hotel: '', phone: '+43 660 1234567' });
  assert.equal(m.hotel, 'Post');
  assert.equal(m.phone, '+43 660 1234567');
  assert.equal(m.last_name, 'Müller');
});

test('dirtyReasons: die sechs Bedingungen', () => {
  const k = personFromCustomer(kunde);
  const s = { persons: [k], reservation: null, deposit: { amount: '', type: '' }, notes: '', insurance: false };
  assert.deepEqual(dirtyReasons(s), []);
  assert.deepEqual(dirtyReasons({ ...s, persons: [{ ...k, items: [{ id: 1 }, { id: 2 }] }] }).map((r) => r.text), ['2 neue Positionen']);
  assert.deepEqual(dirtyReasons(s, { changed: ['hotel'] }).map((r) => r.key), ['customer']);
  assert.deepEqual(dirtyReasons({ persons: [] }, { isNew: true, form: { last_name: 'Neu' } }).map((r) => r.key), ['newCustomer']);
  assert.deepEqual(dirtyReasons({ persons: [] }, { isNew: true, form: { last_name: '' } }), []);
  assert.deepEqual(dirtyReasons({ ...s, persons: [k, newPerson({ name: 'Lena' })] }).map((r) => r.key), ['persons']);
  assert.deepEqual(dirtyReasons({ ...s, persons: [k, newPerson({ name: '', weight_kg: '30' })] }).map((r) => r.key), ['persons']);
  assert.deepEqual(dirtyReasons({ ...s, persons: [newPerson({ name: 'Person 1' })] }), []); // Platzhalter ohne Artikel
  assert.deepEqual(dirtyReasons({ ...s, reservation: { reservation_no: 'R-2026-000003' } }).map((r) => r.text), ['Reservierung R-2026-000003 übernommen']);
  assert.deepEqual(dirtyReasons({ ...s, persons: [{ ...k, wanted: [{ category_id: 1 }] }] }).map((r) => r.key), ['reservation']);
  for (const x of [{ daysSet: true }, { discountSet: true }, { insurance: true }, { deposit: { amount: '50', type: '' } }, { deposit: { amount: '', type: 'ausweis' } }, { notes: 'x' }, { catDiscount: { 3: '20' } }])
    assert.deepEqual(dirtyReasons({ ...s, ...x }).map((r) => r.key), ['rental'], JSON.stringify(x));
  assert.deepEqual(dirtyReasons({ ...s, catDiscount: { 3: '' } }), []);
});

test('personFromRental: kopiert Name und Maße, gleiche Person nur auswählen, Kundenperson nie kopieren', () => {
  const k = personFromCustomer(kunde);
  const st = { persons: [k], active: 0 };
  const rp = { id: 5, name: 'Lena', birth_year: 2015, height_cm: 130, weight_kg: 28, shoe_size: 33, sole_length_mm: 255, skier_type: '1', din: 3 };
  const p = personFromRental(st, rp, kunde);
  assert.equal(p.active, 1);
  assert.equal(p.persons.length, 2);
  assert.equal(p.persons[1].name, 'Lena');
  assert.equal(p.persons[1].sole_length_mm, 255);
  assert.equal(p.persons[1].din_manual, false);
  assert.equal(p.persons[1].din, undefined); // Z-Wert wird neu gerechnet
  assert.deepEqual(personFromRental({ persons: [k, newPerson({ name: 'lena ' })] }, rp, kunde), { active: 1 });
  assert.deepEqual(personFromRental({ persons: [newPerson({ name: 'Tom' }), k] }, { name: 'Max' }, kunde), { active: 1 });
});

test('rowFlags: getauscht über swapped_from, Schaden nur ohne Tausch, wieder ausgegeben', () => {
  const old = { id: 1, returned_at: 'x', price: 0, damage_note: 'getauscht' };
  const nu = { id: 2, swapped_from: 1 };
  const dmg = { id: 3, returned_at: 'x', damage_fee: 20, damage_note: 'Kante' };
  const r = { items: [old, nu, dmg] };
  assert.deepEqual(rowFlags(old, r), { swapped: true, damage: false, reissued: false });
  assert.deepEqual(rowFlags(dmg, r), { swapped: false, damage: true, reissued: false });
  assert.deepEqual(rowFlags({ id: 4, damage_note: 'Kratzer' }, r).damage, true);
  assert.equal(rowFlags(dmg, r, new Set([3])).reissued, true);
  assert.equal(rowFlags(dmg, r, [3]).reissued, true);
});

test('personPull: Name und Jahrgang der Kundenperson ziehen mit, von Hand Geändertes bleibt', () => {
  const prev = formFrom(kunde);
  const p = personFromCustomer(kunde);
  // Vorname geändert → Name der Kundenperson folgt
  assert.deepEqual(personPull(prev, { ...prev, first_name: 'Maxi' }, p), { name: 'Maxi Müller' });
  // nur Vorname als Name (gehört zum Kunden) → voller neuer Name
  assert.deepEqual(personPull(prev, { ...prev, last_name: 'Meier' }, { ...p, name: 'Max' }), { name: 'Max Meier' });
  // leer → neuer Name
  assert.deepEqual(personPull(prev, { ...prev, last_name: 'Meier' }, { ...p, name: '' }), { name: 'Max Meier' });
  // anderer Name (von Hand) bleibt
  assert.equal(personPull(prev, { ...prev, last_name: 'Meier' }, { ...p, name: 'Lena' }), null);
  // Geb.Dat.: Jahr 1980 → 1981, Jahrgang war 1980 → folgt
  assert.deepEqual(personPull(prev, { ...prev, birth_date: '1981-03-01' }, p), { birth_year: 1981 });
  // Jahrgang von Hand 1979 → bleibt
  assert.equal(personPull(prev, { ...prev, birth_date: '1981-03-01' }, { ...p, birth_year: 1979 }), null);
  // gleiches Jahr / Datum geleert → nichts
  assert.equal(personPull(prev, { ...prev, birth_date: '1980-12-24' }, p), null);
  assert.equal(personPull(prev, { ...prev, birth_date: '' }, p), null);
  assert.equal(personPull(prev, { ...prev, hotel: 'X' }, p), null);
  assert.equal(personPull(prev, { ...prev, first_name: 'X' }, null), null);
});

test('bandSnapshot: Form für s.cust', () => {
  const snap = bandSnapshot({ form: { last_name: 'Neu' }, base: {}, isNew: true, loaded: null, changed: [] });
  assert.deepEqual(snap, { form: { last_name: 'Neu' }, base: {}, isNew: true, loadedId: null, walkin: false, changed: [], chosen: false, newMode: false });
  assert.equal(bandSnapshot({ form: { last_name: 'Neu' }, base: {}, isNew: true, chosen: true, newMode: true }).newMode, true);
  assert.equal(bandSnapshot({ form: {}, base: {}, loaded: { id: 7 }, changed: ['hotel'] }).loadedId, 7);
});
