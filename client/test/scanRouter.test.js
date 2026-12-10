// Prüft den Scan-Router des Hauptbildschirms (client/src/desk/scanRouter.js): Erkennung R1–R5 (SPEC §4.2) und die
// Artikel-Fälle a–h (§4.3) mit nachgebauten Antworten von GET /articles/barcode/:code und GET /rentals/:id.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, looksLikeCode, exactCustomer, exactContract, exactReservation, justIssued, decideArticle, decideSwap, recentReturn, rowStillOpen, statusText, RETURN_CASES } from '../src/desk/scanRouter.js';
import { openIndex } from '../src/desk/contracts.js';

const NOW = new Date(2026, 11, 9, 14, 30);
const at = (d, h, m = 0) => {
  const x = new Date(2026, 11, 9 + d, h, m);
  const p = (n) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())} ${p(x.getHours())}:${p(x.getMinutes())}:00`;
};

/* Kundin Gemma (id 7): Vertrag A überfällig (LL offen, SBB offen), B läuft (KB offen). Müller (id 2): Vertrag M (1001 offen). */
const item = (id, rental_id, article_id, barcode, extra = {}) => ({ id, rental_id, article_id, barcode, category_id: 1, price: 30, issued_at: at(-2, 9), returned_at: null, ...extra });
const A = { id: 11, contract_no: 'V-2026-000011', customer_id: 7, status: 'active', start_at: at(-2, 9), end_at: at(-1, 17), items: [item(101, 11, 501, '3001'), item(102, 11, 502, '3002')] };
const B = { id: 12, contract_no: 'V-2026-000012', customer_id: 7, status: 'active', start_at: at(0, -1), end_at: at(2, 17), items: [item(103, 12, 503, '3003', { issued_at: at(0, -1) })] };
const M = { id: 20, contract_no: 'V-2026-000020', customer_id: 2, status: 'active', start_at: at(-3, 9), end_at: at(-1, 17), items: [item(201, 20, 601, '1001')] };
const contracts = new Map([[A.id, A], [B.id, B]]);
const art = (id, barcode, extra = {}) => ({ id, barcode, category_id: 1, status: 'available', current: null, ...extra });
const cur = (r, it) => ({ item_id: it.id, rental_id: r.id, contract_no: r.contract_no, end_at: r.end_at, first_name: 'X', last_name: 'Y' });
const rented = (r, it) => art(it.article_id, it.barcode, { status: 'rented', current: cur(r, it) });

test('classify: Kundennummer, Vertrag, Reservierung, Artikel, Text (R1–R5)', () => {
  assert.deepEqual(classify('  '), { kind: 'empty', code: '' });
  assert.deepEqual(classify('k-2026-000002'), { kind: 'customer', code: 'K-2026-000002' });
  assert.deepEqual(classify('V-2026-000123'), { kind: 'contract', code: 'V-2026-000123' });
  assert.deepEqual(classify(' r-2026-000003 '), { kind: 'reservation', code: 'R-2026-000003' });
  assert.deepEqual(classify('1005'), { kind: 'article', code: '1005' });
  assert.deepEqual(classify('SKI-12'), { kind: 'article', code: 'SKI-12' });
  assert.deepEqual(classify('Müller'), { kind: 'text', code: 'Müller' });
  assert.deepEqual(classify('Max 1'), { kind: 'text', code: 'Max 1' });
  // falsche Länge → kein Nummernformat, aber mit Ziffer: Artikel (404 → Textsuche beim Aufrufer)
  assert.equal(classify('K-2026-0002').kind, 'article');
  assert.equal(looksLikeCode('0664123'), true);
  assert.equal(looksLikeCode('abc'), false);
});

test('exact*: nur genau die Nummer (LIKE-Suche liefert Teiltreffer)', () => {
  const list = [{ id: 1, customer_no: 'K-2026-000012' }, { id: 2, customer_no: 'K-2026-000001' }];
  assert.equal(exactCustomer(list, 'k-2026-000001').id, 2);
  assert.equal(exactCustomer(list, 'K-2026-000002'), null);
  assert.equal(exactContract([{ id: 5, contract_no: 'V-2026-000005' }], 'V-2026-000005').id, 5);
  assert.equal(exactReservation([], 'R-2026-000001'), null);
  assert.equal(exactReservation(undefined, 'R-2026-000001'), null);
});

test('justIssued: Position < 15 min UND Vertragsbeginn jetzt (± 15 min)', () => {
  const r = { start_at: at(0, 14, 20) };
  assert.equal(justIssued({ issued_at: at(0, 14, 20) }, r, NOW), true);
  assert.equal(justIssued({ issued_at: at(0, 14, 10) }, r, NOW), false); // 20 min alt
  // nachgetragener Vertrag (Beginn vorgestern), Position eben angelegt → fragt nicht
  assert.equal(justIssued({ issued_at: at(0, 14, 25) }, { start_at: at(-2, 9) }, NOW), false);
  // Vertrag mit Beginn in 10 min (vorbereitet), Position eben angelegt → fragt
  assert.equal(justIssued({ issued_at: at(0, 14, 25) }, { start_at: at(0, 14, 40) }, NOW), true);
  assert.equal(justIssued(null, r, NOW), false);
  assert.equal(justIssued({ issued_at: at(0, 14, 25) }, null, NOW), false);
});

test('Fall a: eigener Kunde → sofort zurückbuchen, erwarteter Vertrag; a′ eben erst ausgegeben', () => {
  const ctx = { customerId: 7, contracts, now: NOW };
  const d = decideArticle(rented(A, A.items[0]), ctx);
  assert.equal(d.case, 'a');
  assert.equal(d.rentalId, 11);
  assert.equal(d.itemId, 101);
  assert.equal(d.reload, false);
  assert.equal(d.justIssued, false);
  assert.ok(RETURN_CASES.includes(d.case));
  // a′: Vertrag C eben angelegt (Wieder öffnen nach F9), Position eben ausgegeben
  const C = { id: 13, contract_no: 'V-2026-000013', customer_id: 7, status: 'active', start_at: at(0, 14, 25), end_at: at(2, 17), items: [item(104, 13, 504, '3004', { issued_at: at(0, 14, 25) })] };
  const d2 = decideArticle(rented(C, C.items[0]), { ...ctx, contracts: new Map([...contracts, [C.id, C]]) });
  assert.equal(d2.case, 'a');
  assert.equal(d2.justIssued, true);
});

test('Fall a mit Vertrag von anderem Platz: erst laden (needRental), dann a mit reload', () => {
  const D = { id: 14, contract_no: 'V-2026-000014', customer_id: 7, status: 'active', start_at: at(-1, 9), end_at: at(1, 17), items: [item(105, 14, 505, '3005')] };
  const a = rented(D, D.items[0]);
  assert.deepEqual(decideArticle(a, { customerId: 7, contracts, now: NOW }), { case: 'needRental', rentalId: 14 });
  const d = decideArticle(a, { customerId: 7, contracts, rental: D, now: NOW });
  assert.equal(d.case, 'a');
  assert.equal(d.reload, true);
  // Laufkunde: Vertrag des Laufkunden-Kontos, aber nicht in diesem Vorgang berührt → fremd (d)
  assert.equal(decideArticle(a, { customerId: 7, walkin: true, contracts, rental: D, now: NOW }).case, 'd');
});

test('Fall b: leerer Schirm → Kunde des Vertrags laden und buchen; b′ eben erst ausgegeben', () => {
  const a = rented(M, M.items[0]);
  assert.deepEqual(decideArticle(a, { customerId: null, contracts: new Map(), now: NOW }), { case: 'needRental', rentalId: 20 });
  const d = decideArticle(a, { customerId: null, contracts: new Map(), rental: M, now: NOW });
  assert.equal(d.case, 'b');
  assert.equal(d.customerId, 2);
  assert.equal(d.rentalId, 20);
  assert.equal(d.justIssued, false);
  const fresh = { ...M, start_at: at(0, 14, 25), items: [{ ...M.items[0], issued_at: at(0, 14, 26) }] };
  assert.equal(decideArticle(a, { customerId: null, rental: fresh, now: NOW }).justIssued, true);
});

test('Fall c: Vorgang ohne Kunde, aber offen → Rückfrage; Neukunde mit Daten ohne „übernehmen“', () => {
  const a = rented(M, M.items[0]);
  const d = decideArticle(a, { customerId: null, dirty: true, rental: M, now: NOW });
  assert.equal(d.case, 'c');
  assert.equal(d.adopt, true);
  assert.equal(d.customerId, 2);
  assert.equal(decideArticle(a, { customerId: null, dirty: true, isNew: true, rental: M, now: NOW }).adopt, false);
});

test('Fall d: Artikel eines anderen Kunden, während Gemma geladen ist → Rückfrage, nie still', () => {
  const a = rented(M, M.items[0]);
  const d = decideArticle(a, { customerId: 7, contracts, rental: M, now: NOW });
  assert.equal(d.case, 'd');
  assert.equal(d.customerId, 2);
  assert.equal(d.rentalId, 20);
  assert.ok(!RETURN_CASES.includes(d.case)); // Schadensmodus wirkt hier nicht
});

test('Fall e: eben zurückgekommen → nicht neu verleihen; Rückgabe von gestern zählt nicht', () => {
  const back = { ...A, status: 'partial', items: [{ ...A.items[0], returned_at: at(0, 14, 22) }, A.items[1]] };
  const cs = new Map([[A.id, back], [B.id, B]]);
  const d = decideArticle(art(501, '3001'), { customerId: 7, contracts: cs, now: NOW });
  assert.equal(d.case, 'e');
  assert.equal(d.rentalId, 11);
  assert.equal(d.returnedAt, at(0, 14, 22));
  // gestern zurück (nicht in diesem Vorgang) → frei
  const old = { ...A, items: [{ ...A.items[0], returned_at: at(-1, 10) }] };
  assert.equal(decideArticle(art(501, '3001'), { customerId: 7, contracts: new Map([[A.id, old]]), now: NOW }).case, 'f');
  // gestern zurück, aber in diesem Vorgang gebucht (returnedNow, z. B. fortgesetzt nach Mitternacht) → e
  assert.equal(decideArticle(art(501, '3001'), { customerId: 7, contracts: new Map([[A.id, old]]), returnedNow: new Map([[101, { rentalId: 11, late: 0 }]]), now: NOW }).case, 'e');
  assert.equal(recentReturn(999, cs, null, NOW), null);
});

test('Fall f: frei → neue Position; gesperrter Kunde → Hinweis statt Hinzufügen', () => {
  assert.deepEqual(decideArticle(art(700, '1018'), { customerId: 7, contracts, now: NOW }), { case: 'f' });
  assert.deepEqual(decideArticle(art(700, '1018'), { customerId: null, now: NOW }), { case: 'f' });
  assert.deepEqual(decideArticle(art(700, '1018'), { customerId: 7, blocked: true, contracts, now: NOW }), { case: 'f', blocked: true });
});

test('Fall g: nicht verleihbar (Werkstatt, defekt, reserviert, ausgeschieden, verkauft)', () => {
  for (const [st, txt] of [['service', 'Werkstatt'], ['defect', 'defekt'], ['reserved', 'reserviert'], ['retired', 'ausgeschieden'], ['sold', 'verkauft']]) {
    const d = decideArticle(art(700, '1018', { status: st }), { customerId: 7, contracts, now: NOW });
    assert.equal(d.case, 'g');
    assert.equal(d.statusText, txt);
  }
  // verliehen laut Status, aber ohne offene Position (Datenfehler) → g, nichts gebucht
  assert.equal(decideArticle(art(700, '1018', { status: 'rented' }), { customerId: 7, now: NOW }).case, 'g');
  assert.equal(statusText('xyz'), 'xyz');
});

test('Fall h: Raster zeigt „verliehen“, Server sagt schon zurück (anderer Platz) → Vertrag neu laden', () => {
  const index = openIndex(contracts);
  const d = decideArticle(art(502, '3002'), { customerId: 7, contracts, index, now: NOW });
  assert.equal(d.case, 'h');
  assert.equal(d.rentalId, 11);
  assert.equal(d.itemId, 102);
  // mit Schaden zurück (Werkstatt) – trotzdem h, nicht g
  assert.equal(decideArticle(art(502, '3002', { status: 'service' }), { customerId: 7, contracts, index, now: NOW }).case, 'h');
});

test('unbekannter Artikel (404) → R5 Textsuche', () => {
  assert.deepEqual(decideArticle(null, { customerId: 7 }), { case: 'text' });
  assert.deepEqual(decideArticle(undefined), { case: 'text' });
});

test('Tauschen: neuer Artikel muss frei sein und darf nicht im Entwurf liegen; ohne Auswahl alte Position bestimmen', () => {
  const old = A.items[0];
  const swap = { item: old };
  assert.deepEqual(decideSwap(art(700, '1018'), swap, { draftIds: new Set() }), { ok: 'swap', item: old, rentalId: 11, otherCategory: false });
  assert.equal(decideSwap(art(700, '1018', { category_id: 2 }), swap, {}).otherCategory, true);
  assert.deepEqual(decideSwap(art(700, '1018'), swap, { draftIds: new Set([700]) }), { error: 'inDraft' });
  assert.equal(decideSwap(rented(M, M.items[0]), swap, {}).error, 'rented');
  assert.deepEqual(decideSwap(art(700, '1018', { status: 'service' }), swap, {}), { error: 'notAvailable', status: 'service', statusText: 'Werkstatt' });
  assert.deepEqual(decideSwap(null, swap, {}), { error: 'unknown' });
  // Werkzeug ohne Auswahl: Scan = alte Position dieses Kunden
  const pick = decideSwap(rented(A, A.items[1]), { item: null }, { customerId: 7, contracts });
  assert.equal(pick.ok, 'pick');
  assert.equal(pick.item.id, 102);
  assert.equal(decideSwap(rented(M, M.items[0]), { item: null }, { customerId: 7, contracts }).case, 'needRental');
  assert.deepEqual(decideSwap(rented(M, M.items[0]), { item: null }, { customerId: 7, contracts, rental: M }), { error: 'notOwn' });
  assert.deepEqual(decideSwap(art(700, '1018'), { item: null }, { customerId: 7, contracts }), { error: 'notOwn' });
});

test('Zeilenaktion „Zurück“ bucht nur, wenn der Server die Position noch beim selben Vertrag sieht', () => {
  assert.equal(rowStillOpen(rented(A, A.items[0]), 11), true);
  assert.equal(rowStillOpen(rented(A, A.items[0]), 12), false);
  assert.equal(rowStillOpen(art(501, '3001'), 11), false);
});

test('Scanner-Salve im Scanfeld (scanBurst): stehengebliebener Text verschluckt den Scan nicht', async () => {
  const { burstTracker, burstReplaces } = await import('../src/lib/rental/scanBurst.js');
  /** Tasten ab t0 im Abstand gap; value(i) = Feldwert vor Zeichen i; toScan(i) wie im Tastenfang */
  const feed = (tr, code, { t0 = 1000, gap = 5, value = () => '', toScan = () => true } = {}) => {
    [...code].forEach((ch, i) => tr.char(ch, t0 + i * gap, value(i), toScan(i)));
    return t0 + (code.length - 1) * gap;
  };
  // Resttext „Hub“ + Salve „1025“ → nur „1025“
  let tr = burstTracker();
  let end = feed(tr, '1025', { value: (i) => 'Hub' + '1025'.slice(0, i) });
  let hit = tr.enter(end + 10);
  assert.deepEqual(hit, { code: '1025', before: 'Hub' });
  assert.equal(burstReplaces(hit), true);
  // leeres Feld + Salve → normales Enter (nichts abfangen)
  tr = burstTracker();
  end = feed(tr, '1025', { value: (i) => '1025'.slice(0, i) });
  hit = tr.enter(end + 10);
  assert.equal(hit.code, '1025');
  assert.equal(burstReplaces(hit), false);
  // erstes Zeichen kommt, während der Fokus noch auf einem Knopf liegt (Fang holt ihn erst dann ins Feld): voller Code,
  // „before“ ist der Feldwert VOR dem ersten Zeichen – der Code verliert kein Zeichen
  tr = burstTracker();
  end = feed(tr, 'AB123456', { value: (i) => 'xyzq' + 'AB123456'.slice(0, i) });
  hit = tr.enter(end + 10);
  assert.deepEqual(hit, { code: 'AB123456', before: 'xyzq' });
  // menschliches Tippen (Abstand über 40 ms) → keine Salve
  tr = burstTracker();
  end = feed(tr, 'Huber', { gap: 90, value: () => 'x' });
  assert.equal(tr.enter(end + 10), null);
  // Enter zu spät nach dem letzten Zeichen → keine Salve
  tr = burstTracker();
  end = feed(tr, '1025', { value: () => 'Hub' });
  assert.equal(tr.enter(end + 200), null);
  // weniger als 4 Zeichen → keine Salve
  tr = burstTracker();
  end = feed(tr, '102', { value: () => 'Hub' });
  assert.equal(tr.enter(end + 10), null);
  // ein Zeichen geht in ein anderes Feld → keine Salve; Rücktaste dazwischen → keine Salve
  tr = burstTracker();
  end = feed(tr, '1025', { value: () => 'Hub', toScan: (i) => i !== 2 });
  assert.equal(tr.enter(end + 10), null);
  tr = burstTracker();
  feed(tr, '10', { value: () => 'Hub' });
  tr.reset();
  tr.char('2', 1010, 'Hub10');
  tr.char('5', 1015, 'Hub102');
  assert.equal(tr.enter(1020), null);
  // langsam getippter Rest, dann schnelle Salve: neue Salve beginnt mit dem Feldwert davor
  tr = burstTracker();
  tr.char('H', 0, '');
  tr.char('u', 200, 'H');
  tr.char('b', 400, 'Hu');
  end = feed(tr, '1026', { t0: 1500, value: (i) => 'Hub' + '1026'.slice(0, i) });
  assert.deepEqual(tr.enter(end + 10), { code: '1026', before: 'Hub' });
});
