// Prüft die Geld-Funktionen aus client/src/lib/rental/money.js (Aufruf: cd client && npm test).
// Enthält eine wörtliche Kopie der bisherigen Rechnung aus pages/NewRental.jsx (Stand vor der Auslagerung) als Vergleich:
// rentalTotals und rentalPayload müssen für viele Kombinationen exakt dasselbe liefern.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rentalTotals, rentalPayload, blockReason, blockWarn, catPrice, PRICES_LOADING, spread } from '../src/lib/rental/money.js';
import { newPerson } from '../src/lib/rental/model.js';
import { calculateDin, ageFrom, DEFAULT_SKIER_TYPE } from '../src/lib/din.js';
import { parseNum, parsePct, numOrEmpty, round2, DATE_HINT } from '../src/lib/format.js';

/* ---------- Vergleich: bisherige Rechnung aus NewRental.jsx (wörtlich, nur in eine Funktion gelegt) ---------- */
function altDinOf(p) {
  if (p.din_manual) return { din: numOrEmpty(p.din) === '' ? null : numOrEmpty(p.din), code: null };
  if (!numOrEmpty(p.weight_kg) || !p.sole_length_mm) return { din: null, code: null };
  const r = calculateDin({
    weightKg: numOrEmpty(p.weight_kg),
    heightCm: Number(p.height_cm) || null,
    age: ageFrom(Number(p.birth_year) || null),
    skierType: p.skier_type || DEFAULT_SKIER_TYPE,
    soleLengthMm: Number(p.sole_length_mm)
  });
  return { din: r.din ?? null, code: r.code ?? null };
}
function alt(s, prices, settings, categories) {
  const { customer, start, end, persons, discount, insurance, deposit, pay, notes, reservation } = s;
  const items = persons.flatMap((p) => p.items);
  const priceOf = (it) => (it.price_override != null && it.price_override !== '' ? Number(it.price_override) : prices[it.category_id] ?? 0);
  const discNum = parsePct(discount);
  const badDiscount = !Number.isFinite(discNum) || discNum < 0 || discNum > 100;
  const pct = badDiscount ? 0 : discNum;
  const itemSum = items.reduce((t, it) => t + round2(priceOf(it)), 0);
  const subtotal = round2(itemSum);
  const discountAmt = round2((subtotal * pct) / 100);
  const insuranceFee = insurance ? round2(((itemSum - (itemSum * pct) / 100) * Number(settings.insurance_percent || 0)) / 100) : 0;
  const total = round2(subtotal - discountAmt + insuranceFee);
  const prepaid = reservation?.prepaid || 0;
  const toPay = Math.max(0, round2(total - prepaid));
  const payAmount = pay.method === 'later' ? 0 : pay.amount == null ? toPay : parseNum(pay.amount);
  const over = pay.method === 'later' ? 0 : round2(payAmount - toPay);
  const cashDeposit = deposit.type === 'bar' ? parseNum(deposit.amount) : 0;
  const cashDue = round2((pay.method === 'bar' ? payAmount : 0) + cashDeposit);
  const showCash = pay.method === 'bar' || cashDeposit > 0;
  const change = showCash && pay.given !== '' && cashDue > 0 ? round2(parseNum(pay.given) - cashDue) : null;
  const depositNoType = parseNum(deposit.amount) > 0 && !deposit.type;
  const depositSuggestion = items.reduce((t, it) => t + (categories?.find((c) => c.id === it.category_id)?.deposit || 0), 0);
  const body = customer && {
    customer_id: customer.id,
    start_at: start,
    end_at: end,
    discount_percent: pct,
    insurance,
    deposit: parseNum(deposit.amount),
    deposit_type: deposit.type || null,
    notes,
    reservation_id: reservation?.id,
    payment: payAmount > 0 ? { amount: payAmount, method: pay.method } : null,
    persons: persons.map((p, i) => {
      const d = altDinOf(p);
      return { ...p, name: p.name || `Person ${i + 1}`, weight_kg: numOrEmpty(p.weight_kg), shoe_size: numOrEmpty(p.shoe_size), din: d.din, skier_code: d.code, items: p.items.map((it) => ({ article_id: it.id, price: it.price_override ?? undefined })) };
    })
  };
  return { totals: { discNum, badDiscount, pct, itemSum, subtotal, discountAmt, insuranceFee, total, prepaid, toPay, payAmount, over, cashDeposit, cashDue, showCash, change, depositNoType, depositSuggestion }, body };
}

const neu = (s, prices, settings, categories) => {
  const t = rentalTotals({ ...s, prices, insurancePercent: settings.insurance_percent, categories, catDiscount: s.catDiscount });
  return { t, body: s.customer && rentalPayload(s, t) };
};

/* ---------- Beispieldaten ---------- */
const categories = [{ id: 1, deposit: 50 }, { id: 2, deposit: 0 }, { id: 3, deposit: 20 }];
const art = (id, cat, extra = {}) => ({ id, barcode: `B${id}`, category_id: cat, needs_din: cat === 1 ? 1 : 0, status: 'available', ...extra });
const kunde = { id: 42, first_name: 'Anna', last_name: 'Müller' };
const basis = (over = {}) => ({
  id: 1,
  customer: kunde,
  start: '2026-12-09T10:00',
  end: '2026-12-11T17:00',
  persons: [
    { key: 1, name: 'Anna Müller', is_customer: true, items: [art(11, 1), art(12, 2)], wanted: [], skier_type: '', birth_year: 1984, height_cm: 170, weight_kg: '62,5', shoe_size: '39,5', sole_length_mm: 290 },
    { key: 2, name: '', items: [art(13, 3, { price_override: '19.99' })], wanted: [{ category_id: 2 }], skier_type: '1', birth_year: '', height_cm: '', weight_kg: '', shoe_size: '', sole_length_mm: '' }
  ],
  active: 0,
  discount: 0,
  insurance: false,
  deposit: { amount: '', type: '' },
  pay: { method: 'karte', amount: null, given: '' },
  notes: '',
  reservation: null,
  ...over
});
const prices = { 1: 61, 2: 33.333, 3: 12.5 };

test('Snapshot: rentalPayload liefert exakt den bisherigen Body (Beispiel mit Rabatt, Bruchschutz, Bar, Kaution, Reservierung)', () => {
  const s = basis({ discount: '7,5', insurance: true, deposit: { amount: '50', type: 'bar', auto: true }, pay: { method: 'bar', amount: null, given: '200' }, notes: 'Helm extra', reservation: { id: 9, prepaid: 20 } });
  const { t, body } = neu(s, prices, { insurance_percent: 10 }, categories);
  const erwartet = {
    customer_id: 42,
    start_at: '2026-12-09T10:00',
    end_at: '2026-12-11T17:00',
    discount_percent: 7.5,
    insurance: true,
    deposit: 50,
    deposit_type: 'bar',
    notes: 'Helm extra',
    reservation_id: 9,
    payment: { amount: 96.32, method: 'bar' },
    persons: [
      { key: 1, name: 'Anna Müller', is_customer: true, items: [{ article_id: 11 }, { article_id: 12 }], wanted: [], skier_type: '', birth_year: 1984, height_cm: 170, weight_kg: 62.5, shoe_size: 39.5, sole_length_mm: 290, din: altDinOf(s.persons[0]).din, skier_code: altDinOf(s.persons[0]).code },
      { key: 2, name: 'Person 2', items: [{ article_id: 13, price: '19.99' }], wanted: [{ category_id: 2 }], skier_type: '1', birth_year: '', height_cm: '', weight_kg: '', shoe_size: '', sole_length_mm: '', din: null, skier_code: null }
    ]
  };
  // Summe: 61 + 33,33 + 19,99 = 114,32; Rabatt 7,5 % = 8,57; Bruchschutz 10 % vom ungerundeten Rest 105,746 = 10,57; Gesamt 116,32 − 20 Anzahlung
  assert.equal(t.subtotal, 114.32);
  assert.equal(t.discountAmt, 8.57);
  assert.equal(t.insuranceFee, 10.57);
  assert.equal(t.total, 116.32);
  assert.equal(t.toPay, 96.32);
  // JSON wie gesendet (undefined fällt weg, Reihenfolge der Schlüssel gleich)
  const json = (o) => JSON.stringify(o);
  assert.equal(json(body), json(erwartet));
  assert.equal(json(body), json(alt(s, prices, { insurance_percent: 10 }, categories).body));
  assert.equal(t.cashDue, 146.32); // Miete bar + Kaution bar
  assert.equal(t.change, 53.68);
  assert.equal(typeof body.persons[0].din, 'number');
});

test('Gleich wie bisher: viele Kombinationen (Rabatt, Bruchschutz, Zahlart, Betrag, Kaution, Anzahlung, Handpreise)', () => {
  const discounts = [0, '', '7,5', '15', 150, '-5', 'abc', '100', '33.3'];
  const methods = ['karte', 'bar', 'rechnung', 'later'];
  const amounts = [null, '20', '1.000', '12,345', '', '500'];
  const deposits = [{ amount: '', type: '' }, { amount: '50', type: 'bar', auto: true }, { amount: '50,5', type: '' }, { amount: '100', type: 'ausweis' }];
  const overrides = [undefined, null, '', '0', '25.5'];
  const resv = [null, { id: 3, prepaid: 0 }, { id: 4, prepaid: 30.5 }, { id: 5, prepaid: 999 }];
  let n = 0;
  for (const discount of discounts)
    for (const method of methods)
      for (const amount of amounts)
        for (const deposit of deposits)
          for (const [oi, ov] of overrides.entries()) {
            const reservation = resv[(n + oi) % resv.length];
            const insurance = n % 3 !== 0;
            const settings = { insurance_percent: [10, 0, undefined, '7.5'][n % 4] };
            const s = basis({ discount, insurance, deposit, pay: { method, amount, given: n % 2 ? '' : '100' }, reservation });
            s.persons[0].items[1] = art(12, 2, ov === undefined ? {} : { price_override: ov });
            const a = alt(s, prices, settings, categories);
            const b = neu(s, prices, settings, categories);
            for (const k of Object.keys(a.totals)) assert.deepEqual(b.t[k], a.totals[k], `${k} bei Kombination ${n}`);
            assert.equal(JSON.stringify(b.body), JSON.stringify(a.body), `Body bei Kombination ${n}`);
            n++;
          }
  assert.ok(n > 4000);
});

test('Rundung: Bruchschutz vom UNgerundeten Rabatt (wie der Server)', () => {
  // 3 × 33,33 = 99,99; 15 % Rabatt = 14,9985 → 15,00; Bruchschutz 10 % vom ungerundeten Rest 84,9915 → 8,50
  const s = basis({ discount: 15, insurance: true, persons: [{ key: 1, name: 'A', items: [art(1, 2), art(2, 2), art(3, 2)], wanted: [] }] });
  const t = rentalTotals({ ...s, prices: { 2: 33.333 }, insurancePercent: 10, categories });
  assert.equal(t.subtotal, 99.99);
  assert.equal(t.discountAmt, 15);
  assert.equal(t.insuranceFee, 8.5);
  assert.equal(t.total, 93.49);
  // Fall, in dem es einen Cent ausmacht: 1,05 mit 50 % Rabatt und 100 % Bruchschutz
  const t2 = rentalTotals({ ...basis({ discount: 50, insurance: true, persons: [{ key: 1, name: 'A', items: [art(1, 2)], wanted: [] }] }), prices: { 2: 1.05 }, insurancePercent: 100, categories });
  assert.equal(t2.discountAmt, 0.53);
  assert.equal(t2.insuranceFee, 0.53); // 1,05 − 0,525 = 0,525 → 0,53 (mit gerundetem Rabatt wären es 0,52)
  assert.equal(t2.total, 1.05);
});

test('Rabatt 0–100 %, Komma, unlesbar sperrt (nie still 0 %)', () => {
  const t = (discount) => rentalTotals({ ...basis({ discount }), prices, insurancePercent: 10, categories });
  assert.equal(t('7,5').pct, 7.5);
  assert.equal(t('').pct, 0);
  assert.equal(t('').badDiscount, false);
  assert.equal(t('100').pct, 100);
  assert.equal(t('100').toPay, 0);
  for (const bad of ['abc', 150, '-1', '7,5,1']) {
    assert.equal(t(bad).badDiscount, true, String(bad));
    assert.equal(t(bad).pct, 0, String(bad));
  }
});

test('Bar-Kaution zählt in cashDue, Rückgeld rechnet beides; „Später“ zahlt nichts', () => {
  const s = basis({ deposit: { amount: '50', type: 'bar' }, pay: { method: 'later', amount: null, given: '60' } });
  const t = rentalTotals({ ...s, prices, insurancePercent: 10, categories });
  assert.equal(t.payAmount, 0);
  assert.equal(t.over, 0);
  assert.equal(t.cashDeposit, 50);
  assert.equal(t.cashDue, 50);
  assert.equal(t.showCash, true);
  assert.equal(t.change, 10);
  assert.equal(rentalPayload(s, t).payment, null);
  // Karte + Bar-Kaution: nur die Kaution ist Bargeld
  const k = rentalTotals({ ...basis({ deposit: { amount: '50', type: 'bar' } }), prices, insurancePercent: 10, categories });
  assert.equal(k.cashDue, 50);
  assert.deepEqual(rentalPayload(basis({ deposit: { amount: '50', type: 'bar' } }), k).payment, { amount: k.toPay, method: 'karte' });
  // Ausweis-Kaution ist kein Bargeld, Kaution ohne Art sperrt
  const a = rentalTotals({ ...basis({ deposit: { amount: '100', type: 'ausweis' } }), prices, insurancePercent: 10, categories });
  assert.equal(a.cashDue, 0);
  assert.equal(a.showCash, false);
  assert.equal(rentalTotals({ ...basis({ deposit: { amount: '100', type: '' } }), prices, categories }).depositNoType, true);
});

test('Anzahlung der Reservierung mindert „zu zahlen“ (nie unter 0), Überzahlung wird erkannt', () => {
  const t = (reservation, amount = null) => rentalTotals({ ...basis({ reservation, pay: { method: 'karte', amount, given: '' } }), prices, categories });
  assert.equal(t(null).toPay, 114.32);
  assert.equal(t({ id: 1, prepaid: 14.32 }).prepaid, 14.32);
  assert.equal(t({ id: 1, prepaid: 14.32 }).toPay, 100);
  assert.equal(t({ id: 1, prepaid: 500 }).toPay, 0);
  assert.equal(t(null, '120').over, 5.68);
  assert.equal(t(null, '1.000').payAmount, 1000);
});

test('Kautionsvorschlag je Artikel, nicht je Kategorie', () => {
  const s = basis({ persons: [{ key: 1, name: 'A', items: [art(1, 1), art(2, 1), art(3, 3), art(4, 2)], wanted: [] }] });
  assert.equal(rentalTotals({ ...s, prices, categories }).depositSuggestion, 120);
  assert.equal(rentalTotals({ ...s, prices, categories: null }).depositSuggestion, 0);
});

test('blockReason / blockWarn: Reihenfolge der Gründe wie bisher', () => {
  const ok = { customer: kunde, itemCount: 2, dateBad: false, badPeriod: false, badDiscount: false, depositNoType: false };
  assert.equal(blockReason(ok), '');
  assert.equal(blockReason({ ...ok, customer: null, itemCount: 0 }), 'Zuerst einen Kunden wählen');
  assert.equal(blockReason({ ...ok, itemCount: 0, dateBad: true }), 'Noch keine Artikel');
  assert.equal(blockReason({ ...ok, dateBad: true, badPeriod: true }), DATE_HINT);
  assert.equal(blockReason({ ...ok, badPeriod: true, badDiscount: true }), 'Rückgabe liegt vor der Ausgabe – Tage erhöhen');
  assert.equal(blockReason({ ...ok, badDiscount: true, depositNoType: true }), 'Rabatt nur 0–100 %');
  assert.equal(blockReason({ ...ok, depositNoType: true }), 'Kaution: Art wählen');
  assert.equal(blockWarn(ok), false);
  assert.equal(blockWarn({ ...ok, badDiscount: true }), true);
  assert.equal(blockWarn({ ...ok, depositNoType: true }), false);
  assert.equal(blockWarn({ ...ok, customer: null, badPeriod: true }), false);
  assert.equal(blockWarn({ ...ok, itemCount: 0, dateBad: true }), false);
});

test('blockReason R2: solange Preise laden, sperren Knopf und F9 – zuletzt, grau (kein Eingabefehler)', () => {
  const ok = { customer: kunde, itemCount: 2, dateBad: false, badPeriod: false, badDiscount: false, depositNoType: false };
  assert.equal(blockReason({ ...ok, pricesLoading: true }), PRICES_LOADING);
  assert.equal(PRICES_LOADING, 'Preise werden geladen …');
  assert.equal(blockReason({ ...ok, pricesLoading: false }), '');
  // Eingabefehler und fehlende Schritte werden zuerst genannt
  assert.equal(blockReason({ ...ok, pricesLoading: true, depositNoType: true }), 'Kaution: Art wählen');
  assert.equal(blockReason({ ...ok, pricesLoading: true, itemCount: 0 }), 'Noch keine Artikel');
  assert.equal(blockReason({ ...ok, pricesLoading: true, customer: null }), 'Zuerst einen Kunden wählen');
  assert.equal(blockWarn({ ...ok, pricesLoading: true }), false);
});

test('Umsatzart-Rabatt (catPrice): wirkt auf den Listenpreis, Handpreis geht vor, Positionen gehen mit Preis an den Server', () => {
  assert.equal(catPrice(61, 10), 54.9);
  assert.equal(catPrice(33.333, '7,5'), 30.83);
  for (const none of [0, '', undefined, 'abc', 150, -5]) assert.equal(catPrice(61, none), 61, String(none));
  const s = basis({ catDiscount: { 1: 10, 2: '' } });
  const t = rentalTotals({ ...s, prices, insurancePercent: 10, categories, catDiscount: s.catDiscount });
  assert.equal(t.priceOf(s.persons[0].items[0]), 54.9);
  assert.equal(t.priceOf(s.persons[0].items[1]), 33.333);
  assert.equal(t.priceOf(s.persons[1].items[0]), 19.99);
  assert.equal(t.subtotal, round2(54.9 + 33.33 + 19.99));
  const body = rentalPayload(s, t);
  assert.deepEqual(body.persons[0].items, [{ article_id: 11, price: 54.9 }, { article_id: 12, price: undefined }]);
  assert.deepEqual(body.persons[1].items, [{ article_id: 13, price: '19.99' }]);
});

test('Namenlose Person heißt im Body „Person n“, Maße mit Komma werden Zahlen', () => {
  const s = basis({ persons: [newPerson({ items: [art(1, 2)], weight_kg: '72,5', shoe_size: '', height_cm: 180 })] });
  const body = rentalPayload(s, rentalTotals({ ...s, prices, categories }));
  assert.equal(body.persons[0].name, 'Person 1');
  assert.equal(body.persons[0].weight_kg, 72.5);
  assert.equal(body.persons[0].shoe_size, '');
  assert.equal(body.reservation_id, undefined);
});

test('spread: centgenau nach Gewichten, Summe stimmt immer (Schutz/Offen je Zeile)', () => {
  const sum = (a) => Math.round(a.reduce((t, x) => t + x, 0) * 100);
  assert.deepEqual(spread(10, [1, 1, 1]), [3.34, 3.33, 3.33]);
  assert.deepEqual(spread(4.9, [61, 0]), [4.9, 0]);
  assert.deepEqual(spread(0, [5, 5]), [0, 0]);
  assert.deepEqual(spread(1, [0, 0]), [0.5, 0.5]);
  assert.deepEqual(spread(5, []), []);
  assert.deepEqual(spread(-1, [1, 2]), [-0.33, -0.67]);
  for (const [amt, w] of [[123.45, [12.3, 45.6, 7.8]], [0.01, [1, 1, 1]], [99.99, [33, 33, 33]], [17.3, [48.8, 45, 0.5, 61]]]) {
    assert.equal(sum(spread(amt, w)), Math.round(amt * 100));
  }
});
