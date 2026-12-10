// Prüft die reinen Entwurfs-Funktionen aus client/src/lib/rental/model.js (Aufruf: cd client && npm test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newPerson, personFromCustomer, cardText, isPlaceholder, isSelfName, mergeCustomer, mergeDraftPersons, hasMeasures, dinOf, oddOf,
  ageOf, poleLength, dayLabel, firstReturn, readPrice, blankRental, personsFromReservation, lastVisitPersons, takeLastVisitPersons, lastVisitOffer,
  hasArticle, applyArticle, articleTarget, moveItem, withoutWanted, withoutReservation, depositAmountPatch, nextDraftId
} from '../src/lib/rental/model.js';
import { toInput } from '../src/lib/format.js';

const kunde = { id: 7, first_name: 'Anna', last_name: 'Müller', birth_date: '1984-03-02', height_cm: 170, weight_kg: 62, shoe_size: 39.5, sole_length_mm: 290, skier_type: '2', discount_percent: 10 };
const art = (id, cat = 1, extra = {}) => ({ id, barcode: `A${id}`, category_id: cat, category_name: `Kat ${cat}`, status: 'available', needs_din: cat === 1 ? 1 : 0, ...extra });

test('newPerson: eindeutige Schlüssel, Vorgaben, Daten gehen vor', () => {
  const a = newPerson();
  const b = newPerson({ name: 'Lena' });
  assert.notEqual(a.key, b.key);
  assert.deepEqual({ ...a, key: 0 }, { key: 0, name: '', items: [], wanted: [], skier_type: '' });
  assert.equal(b.name, 'Lena');
});

test('Entwurfsnummern laufen weiter (auch über blankRental)', () => {
  const n = nextDraftId();
  assert.equal(blankRental().id, n + 1);
  assert.equal(nextDraftId(), n + 2);
});

test('personFromCustomer: Name, Jahrgang aus Geburtsdatum, Maße, Kundenperson', () => {
  const p = personFromCustomer(kunde);
  assert.equal(p.is_customer, true);
  assert.equal(p.name, 'Anna Müller');
  assert.equal(p.birth_year, 1984);
  assert.equal(p.shoe_size, 39.5);
  assert.equal(p.skier_type, '2');
  const leer = personFromCustomer({ first_name: 'X' });
  assert.equal(leer.birth_year, '');
  assert.equal(leer.height_cm, '');
  assert.equal(leer.skier_type, '');
});

test('cardText: Kurztexte und „gelöscht“', () => {
  assert.equal(cardText('weight_kg', 72.5), '72,5 kg');
  assert.equal(cardText('skier_type', '2'), 'Typ II');
  assert.equal(cardText('skier_type', '-1'), 'Typ I-');
  assert.equal(cardText('sole_length_mm', ''), 'Sohle gelöscht');
  assert.equal(cardText('birth_year', null), 'Jahrgang gelöscht');
});

test('isPlaceholder / isSelfName', () => {
  assert.equal(isPlaceholder({ name: '' }), true);
  assert.equal(isPlaceholder({ name: 'Person 3 ' }), true);
  assert.equal(isPlaceholder({ name: 'Lena' }), false);
  assert.equal(isPlaceholder({ name: '', is_customer: true }), false);
  assert.equal(isSelfName(kunde, ''), true);
  assert.equal(isSelfName(kunde, 'anna'), true);
  assert.equal(isSelfName(kunde, 'Müller'), true);
  assert.equal(isSelfName(kunde, 'Anna Müller'), true);
  assert.equal(isSelfName({ first_name: 'Max', last_name: 'Huber' }, 'Maximilian'), false);
});

test('mergeCustomer: Platzhalter wird Kunde, eingetragene Maße gehen vor', () => {
  const ph = newPerson({ name: 'Person 1', weight_kg: 80, items: [art(1)] });
  const { persons, swapped } = mergeCustomer([ph], kunde, false);
  assert.equal(swapped, null);
  assert.equal(persons[0].key, ph.key);
  assert.equal(persons[0].is_customer, true);
  assert.equal(persons[0].name, 'Anna Müller');
  assert.equal(persons[0].weight_kg, 80);
  assert.equal(persons[0].height_cm, 170);
  assert.equal(persons[0].items.length, 1);
});

test('mergeCustomer: Kundenperson des vorigen Kunden bekommt neue Maße (swapped), gleicher Kunde bleibt', () => {
  const alt = { ...personFromCustomer({ first_name: 'Tom', last_name: 'Alt', weight_kg: 90 }), items: [art(2)] };
  const r = mergeCustomer([alt, newPerson({ name: 'Lena' })], kunde, false);
  assert.deepEqual(r.swapped, { key: alt.key, from: 'Tom Alt' });
  assert.equal(r.persons[0].name, 'Anna Müller');
  assert.equal(r.persons[0].weight_kg, 62);
  assert.equal(r.persons[0].items[0].id, 2);
  assert.equal(r.persons.filter((p) => p.is_customer).length, 1);
  const same = mergeCustomer([{ ...alt, weight_kg: 95 }], kunde, true);
  assert.equal(same.persons[0].weight_kg, 95);
  assert.equal(same.swapped, null);
  assert.equal(mergeCustomer([], kunde).persons[0].name, 'Anna Müller');
});

test('mergeDraftPersons: gleiche Person, offener Platz derselben Kategorie, Rest angehängt', () => {
  const ps = [
    { ...personFromCustomer(kunde), wanted: [{ category_id: 1 }] },
    newPerson({ name: 'Lena', wanted: [{ category_id: 2 }, { category_id: 3 }] })
  ];
  const draft = [
    { ...personFromCustomer(kunde), weight_kg: 65, items: [art(10, 1)] },
    newPerson({ name: 'Person 2', items: [art(11, 2), art(12, 9)] })
  ];
  mergeDraftPersons(ps, draft, kunde);
  assert.equal(ps[0].weight_kg, 65);
  assert.deepEqual(ps[0].items.map((i) => i.id), [10]);
  assert.deepEqual(ps[0].wanted, []);
  assert.deepEqual(ps[1].items.map((i) => i.id), [11]);
  assert.deepEqual(ps[1].wanted, [{ category_id: 3 }]);
  // Artikel 12 ohne Platz bleibt bei seiner (Platzhalter-)Person, die angehängt wird
  assert.equal(ps.length, 3);
  assert.deepEqual(ps[2].items.map((i) => i.id), [12]);
  assert.equal(hasMeasures({ height_cm: '' }), false);
  assert.equal(hasMeasures({ sole_length_mm: 300 }), true);
});

test('dinOf: automatisch, von Hand (mit Komma), ohne Gewicht/Sohle null', () => {
  const auto = dinOf({ weight_kg: '72,5', height_cm: 180, birth_year: 1985, sole_length_mm: 305, skier_type: '' });
  assert.equal(typeof auto.din, 'number');
  assert.equal(typeof auto.code, 'string');
  assert.deepEqual(dinOf({ din_manual: true, din: '6,5' }), { din: 6.5, code: null });
  assert.deepEqual(dinOf({ din_manual: true, din: '' }), { din: null, code: null });
  assert.deepEqual(dinOf({ weight_kg: 70 }), { din: null, code: null });
  assert.deepEqual(oddOf({ birth_year: 1033, weight_kg: '8,4', height_cm: 182 }).map((o) => o.field), ['birth_year', 'weight_kg']);
});

test('oddOf sperrt den Z-Wert-Dialog bei Scans in Sohle oder Jahrgang (§4.10/§4.12)', () => {
  const base = { birth_year: '2015', height_cm: '140', weight_kg: '35', sole_length_mm: '250', skier_type: '1' };
  assert.deepEqual(oddOf(base), []);
  assert.deepEqual(oddOf({ ...base, sole_length_mm: '1056' }).map((o) => o.field), ['sole_length_mm']);
  assert.deepEqual(oddOf({ ...base, birth_year: '20151056' }).map((o) => o.field), ['birth_year']);
});

test('ageOf / poleLength', () => {
  assert.equal(ageOf(1984, new Date(2026, 11, 9)), 42);
  assert.equal(ageOf('2016', new Date(2026, 0, 1)), 10);
  assert.equal(ageOf(''), null);
  assert.equal(ageOf('abc'), null);
  assert.equal(poleLength(176), 120);
  assert.equal(poleLength('140'), 95);
  assert.equal(poleLength(''), null);
  assert.equal(poleLength(null), null);
});

test('firstReturn: 17-Uhr-Regel (Ausgabe abends → Folgetag, genau 17:00 → selber Tag)', () => {
  const at = (h, m = 0) => new Date(2026, 11, 9, h, m);
  assert.equal(toInput(firstReturn(at(9, 30), 17)), '2026-12-09T17:00');
  assert.equal(toInput(firstReturn(at(17, 0), 17)), '2026-12-09T17:00');
  assert.equal(toInput(firstReturn(at(17, 1), 17)), '2026-12-10T17:00');
  assert.equal(toInput(firstReturn('2026-12-31T19:45', 17)), '2027-01-01T17:00');
  const b = blankRental({ now: at(18, 5), returnHour: 17 });
  assert.equal(b.start, '2026-12-09T18:05');
  assert.equal(b.end, '2026-12-10T17:00');
  assert.deepEqual(b.pay, { method: 'karte', amount: null, given: '' });
  assert.deepEqual(b.deposit, { amount: '', type: '' });
});

test('dayLabel: heute / morgen / Wochentag mit Datum', () => {
  const now = new Date(2026, 11, 9, 10);
  assert.equal(dayLabel('2026-12-09T17:00', now), 'heute');
  assert.equal(dayLabel('2026-12-10T08:00', now), 'morgen');
  assert.equal(dayLabel('2026-12-08T17:00', now), 'Di 08.12.');
});

test('readPrice: streng, nie still 0', () => {
  assert.equal(readPrice('20'), 20);
  assert.equal(readPrice('20,5'), 20.5);
  assert.equal(readPrice('20.50'), 20.5);
  assert.equal(readPrice('20,-'), 20);
  assert.equal(readPrice('€ 20,-'), 20);
  assert.equal(readPrice('0'), 0);
  for (const bad of ['abc', '2O', '-5', '20 Stk', '1,234', '']) assert.equal(readPrice(bad), undefined, bad);
});

test('personsFromReservation: Kundenzeile vorne mit Karteimaßen, Plätze je Stück, ohne Zeilen nur Kunde', () => {
  const r = {
    customer: kunde,
    lines: [
      { category_id: 2, category_name: 'Ski Kinder', category_color: '#f00', person_name: 'Lena', height_cm: 120, weight_kg: 25, shoe_size: 30, skier_type: '', quantity: 1 },
      { category_id: 1, category_name: 'Ski', category_color: '#00f', person_name: 'Anna', height_cm: 172, weight_kg: '', shoe_size: '', skier_type: '', quantity: 2 }
    ]
  };
  const ps = personsFromReservation(r);
  assert.deepEqual(ps.map((p) => p.name), ['Anna Müller', 'Lena']);
  assert.equal(ps[0].is_customer, true);
  assert.equal(ps[0].height_cm, 172); // Reservierung geht vor
  assert.equal(ps[0].weight_kg, 62); // sonst Kartei
  assert.equal(ps[0].sole_length_mm, 290);
  assert.equal(ps[0].wanted.length, 2);
  assert.equal(ps[1].is_customer, undefined);
  const leer = personsFromReservation({ customer: kunde, lines: [] });
  assert.equal(leer.length, 1);
  assert.equal(leer[0].is_customer, true);
});

test('lastVisitPersons / takeLastVisitPersons: ohne Kunde, nur mit Artikeln; > 30 Tage ohne Maße', () => {
  const r = {
    persons: [{ id: 1, name: 'Person 1' }, { id: 2, name: 'Anna' }, { id: 3, name: 'Lena', birth_year: 2016, height_cm: 130, skier_type: '1' }, { id: 4, name: 'Tom' }],
    items: [{ person_id: 1 }, { person_id: 2 }, { person_id: 3 }]
  };
  const lv = lastVisitPersons(r, kunde);
  assert.deepEqual(lv.map((p) => p.name), ['Lena']);
  const have = [personFromCustomer(kunde)];
  const jung = takeLastVisitPersons(have, { persons: lv, old: false });
  assert.equal(jung.active, 1);
  assert.equal(jung.persons[1].height_cm, 130);
  const alt = takeLastVisitPersons(have, { persons: lv, old: true });
  assert.equal(alt.persons[1].height_cm, undefined);
  assert.equal(alt.persons[1].birth_year, 2016);
  assert.deepEqual(takeLastVisitPersons(jung.persons, { persons: lv, old: false }), {});
});

test('lastVisitOffer: Knopf „Mitfahrer übernehmen“ nur mit Kunde, ohne Reservierung/Laufkunde, ≤ 1 Person, solange Namen fehlen', () => {
  const lv = { cid: kunde.id, date: new Date(2026, 0, 3), old: true, persons: [{ name: 'Lena' }, { name: 'Tom' }, { name: 'Person 3' }] };
  const s = { customer: kunde, persons: [personFromCustomer(kunde)], reservation: null, walkin: false };
  const o = lastVisitOffer(s, lv);
  assert.equal(o.names, 'Lena, Tom, 1 weitere Person');
  assert.match(o.title, /03\.01\.2026/);
  assert.match(o.title, /Maße bitte neu fragen/);
  assert.doesNotMatch(lastVisitOffer(s, { ...lv, old: false }).title, /neu fragen/);
  assert.equal(lastVisitOffer({ ...s, customer: null }, lv), null);
  assert.equal(lastVisitOffer({ ...s, walkin: true }, lv), null);
  assert.equal(lastVisitOffer({ ...s, reservation: { id: 1 } }, lv), null);
  assert.equal(lastVisitOffer({ ...s, persons: [...s.persons, newPerson({ name: 'X' })] }, lv), null);
  assert.equal(lastVisitOffer(s, { ...lv, cid: kunde.id + 1 }), null);
  assert.equal(lastVisitOffer(s, null), null);
  // nur Namen, die noch fehlen
  assert.equal(lastVisitOffer({ ...s, persons: [newPerson({ name: 'Lena' })] }, lv).names, 'Tom, 1 weitere Person');
  assert.equal(lastVisitOffer({ ...s, persons: [] }, { ...lv, persons: [] }), null);
});

test('applyArticle: Platzhalter-Person, Klemmen, Reservierungsplatz, Doppelt-Prüfung', () => {
  const ohne = applyArticle({ persons: [], customer: null, active: 0 }, art(1), 5);
  assert.equal(ohne.persons[0].name, 'Person 1');
  assert.deepEqual(ohne.persons[0].items.map((i) => i.id), [1]);
  const mitKunde = applyArticle({ persons: [], customer: kunde }, art(1), 0);
  assert.equal(mitKunde.persons[0].is_customer, true);
  // veraltetes Ziel (Person 9 gibt es nicht) → letzte Person, nie ins Leere
  const s = { persons: [newPerson({ name: 'A' }), newPerson({ name: 'B' })] };
  assert.deepEqual(applyArticle(s, art(2), 9).persons[1].items.map((i) => i.id), [2]);
  assert.deepEqual(applyArticle(s, art(2), 'x').persons[0].items.map((i) => i.id), [2]);
  // reservierter Platz dieser Kategorie zieht den Artikel zu seiner Person und wird gestrichen
  const res = { persons: [newPerson({ name: 'A' }), newPerson({ name: 'B', wanted: [{ category_id: 4 }, { category_id: 4 }] })] };
  const r = applyArticle(res, art(3, 4), 0);
  assert.deepEqual(r.persons[0].items, []);
  assert.deepEqual(r.persons[1].items.map((i) => i.id), [3]);
  assert.equal(r.persons[1].wanted.length, 1);
  // zwei schnelle Scans desselben Artikels: der zweite Updater ändert nichts
  const once = { persons: r.persons };
  assert.equal(hasArticle(once, 3), true);
  assert.deepEqual(applyArticle(once, art(3, 4), 1), {});
});

test('articleTarget: dieselbe Zielperson wie applyArticle (Ergebniszeile nennt die richtige Person)', () => {
  // Familien-Reservierung: Anna (Kundenperson, Ski Premium) und Kind (Ski Kinder); Anna ist gewählt, Ski Kinder wird gescannt
  const fam = { customer: kunde, active: 0, persons: [{ ...personFromCustomer(kunde), wanted: [{ category_id: 2 }] }, newPerson({ name: 'Kind', wanted: [{ category_id: 5 }] })] };
  const t = articleTarget(fam, art(9, 5), 0);
  assert.equal(t.index, 1);
  assert.equal(t.person.name, 'Kind');
  assert.deepEqual(applyArticle(fam, art(9, 5), 0).persons[1].items.map((i) => i.id), [9]);
  // ohne Platz bleibt es bei der gewählten Person; veraltetes Ziel wird geklemmt
  assert.equal(articleTarget(fam, art(10, 7), 0).index, 0);
  assert.equal(articleTarget(fam, art(10, 7), 9).index, 1);
  // keine Personen: die Person, die applyArticle anlegen würde
  assert.equal(articleTarget({ persons: [], customer: null }, art(1), 3).person.name, 'Person 1');
  assert.equal(articleTarget({ persons: [], customer: kunde }, art(1), 0).person.is_customer, true);
});

test('moveItem: Position wandert, Plätze bleiben, ungültige Ziele ändern nichts', () => {
  const s = { persons: [newPerson({ name: 'A', items: [art(1), art(2)], wanted: [{ category_id: 1 }] }), newPerson({ name: 'B' })] };
  const m = moveItem(s, 2, 1);
  assert.deepEqual(m.persons[0].items.map((i) => i.id), [1]);
  assert.deepEqual(m.persons[1].items.map((i) => i.id), [2]);
  assert.equal(m.persons[0].wanted.length, 1);
  assert.equal(m.persons[1].wanted.length, 0);
  assert.deepEqual(moveItem(s, 2, 0), {});
  assert.deepEqual(moveItem(s, 99, 1), {});
  assert.deepEqual(moveItem(s, 2, 2), {});
  assert.deepEqual(moveItem(s, 2, -1), {});
});

test('withoutWanted / withoutReservation: Plätze weg, leere Nicht-Kunden weg, Ziel bleibt', () => {
  const k = { ...personFromCustomer(kunde), wanted: [{ category_id: 1 }] };
  const lena = newPerson({ name: 'Lena', wanted: [{ category_id: 2 }] });
  const tom = newPerson({ name: 'Tom', items: [art(1)] });
  assert.deepEqual(withoutWanted([k, lena, tom]).map((p) => p.name), ['Anna Müller', 'Tom']);
  const x = { persons: [k, lena, tom], active: 2, reservation: { id: 1 }, pay: { method: 'bar', amount: '20', given: '50' } };
  const p = withoutReservation(x);
  assert.equal(p.reservation, null);
  assert.equal(p.active, 1);
  assert.deepEqual(p.pay, { method: 'bar', amount: null, given: '50' });
  assert.equal(withoutReservation({ ...x, active: 1 }).active, 0);
});

test('depositAmountPatch: Betrag setzt „Bar“ automatisch und nimmt es wieder weg; gewählte Art bleibt', () => {
  const a = depositAmountPatch({ amount: '', type: '' }, '50');
  assert.deepEqual(a, { deposit: { amount: '50', type: 'bar', auto: true } });
  assert.deepEqual(depositAmountPatch(a.deposit, ''), { deposit: { amount: '', type: '', auto: false } });
  assert.deepEqual(depositAmountPatch({ amount: '', type: 'ausweis' }, '50'), { deposit: { amount: '50', type: 'ausweis' } });
  assert.deepEqual(depositAmountPatch({ amount: '50', type: 'bar', auto: false }, ''), { deposit: { amount: '', type: 'bar', auto: false } });
});

/* ---------- Gruppe: Chips und Vorschlag nach Rückgabe (Runde 1 Band) ---------- */
import { firstName, personInitials, chipLayout, suggestPersonAfterReturn, reservationPeriod } from '../src/lib/rental/model.js';

test('firstName: Vorname, Platzhalter bleibt', () => {
  assert.equal(firstName('Max Müller'), 'Max');
  assert.equal(firstName('Person 2'), 'Person 2');
  assert.equal(firstName(''), '');
});

test('personInitials: gleiche Anfangsbuchstaben bekommen zwei Buchstaben, Namenlose P + Platz', () => {
  const ps = ['Max Müller', 'Lena', 'Tom', 'Mia'].map((name) => newPerson({ name }));
  assert.deepEqual(personInitials(ps), ['Ma', 'L', 'T', 'Mi']);
  assert.deepEqual(personInitials([newPerson({ name: 'Sophie' }), newPerson({ name: '' })]), ['S', 'P']);
  assert.deepEqual(personInitials([newPerson({ name: '' }), newPerson({ name: 'Person 2' }), newPerson({ name: 'Paul' })]), ['P1', 'P2', 'Pa']);
});

test('chipLayout: höchstens max Chips, gewählte Person immer sichtbar und mit Namen, Rest im „+n“', () => {
  const dims = { max: 4, budget: 230, more: 42, gap: 4, base: () => 36, extra: () => 50 };
  // 4 Personen: alle sichtbar, gewählte mit Namen, weitere Namen nur solange das Budget reicht (4×36+12+50 = 206 → keiner mehr)
  let l = chipLayout(4, 2, dims);
  assert.equal(l.hidden, 0);
  assert.deepEqual(l.chips.map((c) => [c.idx, c.named]), [[0, false], [1, false], [2, true], [3, false]]);
  // 2 Personen: beide mit Namen
  l = chipLayout(2, 0, dims);
  assert.deepEqual(l.chips.map((c) => c.named), [true, true]);
  // 6 Personen, gewählt die fünfte: 3 Plätze, die gewählte rückt in den letzten, „+3“
  l = chipLayout(6, 4, dims);
  assert.deepEqual(l.chips.map((c) => c.idx), [0, 1, 4]);
  assert.equal(l.hidden, 3);
  assert.equal(l.chips.find((c) => c.idx === 4).named, true);
  // S: max 3 → ab der 4. Person „+n“
  assert.equal(chipLayout(4, 0, { ...dims, max: 3 }).hidden, 2);
  assert.deepEqual(chipLayout(0, 0, dims), { chips: [], hidden: 0 });
});

test('chipLayout allNamed: jede sichtbare Person mit Namen, was nicht passt, geht ins „+n“ – die gewählte bleibt', () => {
  const dims = { max: 4, budget: 160, more: 26, gap: 4, base: () => 31, extra: () => 40, allNamed: true };
  // 2 × 71 + 4 = 146 ≤ 160: beide sichtbar und benannt
  let l = chipLayout(2, 1, dims);
  assert.deepEqual(l.chips.map((c) => [c.idx, c.named]), [[0, true], [1, true]]);
  assert.equal(l.hidden, 0);
  // 3 Personen passen nicht: die letzte nicht gewählte wandert ins „+n“, nie ein Chip ohne Namen
  l = chipLayout(3, 2, dims);
  assert.ok(l.chips.every((c) => c.named));
  assert.ok(l.chips.some((c) => c.idx === 2));
  assert.equal(l.chips.length + l.hidden, 3);
  // sehr knapp: nur noch die gewählte Person + „+n“
  l = chipLayout(3, 0, { ...dims, budget: 90 });
  assert.deepEqual(l.chips.map((c) => c.idx), [0]);
  assert.equal(l.hidden, 2);
});

test('reservationPeriod: pünktlich wie reserviert, verspätet mit ursprünglicher Dauer – Ende nie vor dem Beginn', () => {
  const r = { start_at: '2026-12-04 10:00:00', end_at: '2026-12-07 17:00:00' }; // 4 Kalendertage
  // pünktlich: unverändert
  let p = reservationPeriod(r, new Date(2026, 11, 4, 9, 0), 17);
  assert.deepEqual([p.start, p.end, p.moved], ['2026-12-04T10:00', '2026-12-07T17:00', false]);
  // am selben Tag etwas später: Beginn jetzt, Ende bleibt (4 Tage reichen noch)
  p = reservationPeriod(r, new Date(2026, 11, 4, 14, 30), 17);
  assert.deepEqual([p.start, p.end, p.moved, p.days], ['2026-12-04T14:30', '2026-12-07T17:00', false, 4]);
  // Tage später (nach dem reservierten Ende): Ende = neuer Beginn + 4 Tage − 1 um 17:00
  p = reservationPeriod(r, new Date(2026, 11, 10, 21, 44), 17);
  assert.equal(p.start, '2026-12-10T21:44');
  assert.ok(p.end > p.start);
  assert.deepEqual([p.end, p.moved, p.days], ['2026-12-13T17:00', true, 4]);
  // 1-Tages-Reservierung, abends abgeholt: frühestens am Folgetag zurück
  p = reservationPeriod({ start_at: '2026-12-04 09:00:00', end_at: '2026-12-04 17:00:00' }, new Date(2026, 11, 6, 18, 0), 17);
  assert.deepEqual([p.end, p.moved, p.days], ['2026-12-07T17:00', true, 2]);
});

test('suggestPersonAfterReturn: nur fremde Person des Altvertrags, nicht Kunde, nicht schon in der Gruppe', () => {
  const st = { persons: [personFromCustomer(kunde), newPerson({ name: 'Lena' })] };
  assert.equal(suggestPersonAfterReturn(st, { id: 1, name: 'Tom' }, kunde)?.name, 'Tom');
  assert.equal(suggestPersonAfterReturn(st, { id: 2, name: 'lena' }, kunde), null);
  assert.equal(suggestPersonAfterReturn(st, { id: 3, name: 'Anna Müller' }, kunde), null);
  assert.equal(suggestPersonAfterReturn(st, { id: 4, name: 'Anna' }, kunde), null);
  assert.equal(suggestPersonAfterReturn(st, { id: 5, name: 'Person 1' }, kunde), null);
  assert.equal(suggestPersonAfterReturn(st, null, kunde), null);
});
