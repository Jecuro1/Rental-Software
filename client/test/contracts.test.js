// Prüft die Altvertrags-Logik des Hauptbildschirms (client/src/desk/contracts.js): Kandidaten (SPEC §5.1), Anzeige (§3.2),
// Index offener Geräte, offenes Geld aus Rückgaben (§4.4), fremde Verträge (§3.1) und Live-Wiederverbindung (§7.5).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  candidateIds, showContract, contractOrder, openIndex, isPending, pendingList, pendingLine, pendingConfirm, leftBehindText, foreignLine, foreignDone,
  reconnected, allBack, depositOpen, balanceOf
} from '../src/desk/contracts.js';

const NOW = new Date(2026, 11, 9, 14, 30);
const it = (id, extra = {}) => ({ id, barcode: String(1000 + id), returned_at: null, ...extra });
const cust = { first_name: 'Max', last_name: 'Müller' };

test('Kandidaten: offen, unbezahlt, geschlossen nur mit Guthaben/Kaution (Ausweis nur 60 Tage), nur dieser Kunde', () => {
  const lists = {
    open: [{ id: 1, customer_id: 2, status: 'active' }, { id: 2, customer_id: 3, status: 'active' }, { id: 3, customer_id: 2, status: 'partial' }],
    unpaid: [{ id: 4, customer_id: 2, status: 'closed' }, { id: 5, customer_id: 2, status: 'cancelled' }, { id: 1, customer_id: 2, status: 'active' }],
    closed: [
      { id: 6, customer_id: 2, status: 'closed', total: 50, paid: 62, deposit: 0, deposit_returned: 1, end_at: '2025-01-01 17:00:00' }, // Guthaben, alt
      { id: 7, customer_id: 2, status: 'closed', total: 50, paid: 50, deposit: 100, deposit_returned: 0, end_at: '2025-01-01 17:00:00' }, // Bar-Kaution, alt
      { id: 8, customer_id: 2, status: 'closed', total: 50, paid: 50, deposit: 0, deposit_returned: 0, end_at: '2026-11-20 17:00:00' }, // evtl. Ausweis, jung
      { id: 9, customer_id: 2, status: 'closed', total: 50, paid: 50, deposit: 0, deposit_returned: 0, end_at: '2026-09-01 17:00:00' }, // evtl. Ausweis, alt
      { id: 10, customer_id: 2, status: 'closed', total: 50, paid: 50, deposit: 100, deposit_returned: 1, end_at: '2026-12-01 17:00:00' }, // erledigt
      { id: 11, customer_id: 9, status: 'closed', total: 50, paid: 80, deposit: 0, deposit_returned: 1, end_at: '2026-12-01 17:00:00' } // anderer Kunde
    ]
  };
  assert.deepEqual(candidateIds(lists, 2, NOW).sort((a, b) => a - b), [1, 3, 4, 6, 7, 8]);
  assert.deepEqual(candidateIds({}, 2, NOW), []);
});

test('Anzeige: offen voll, geschlossen mit Saldo/Kaution nur Kopf, berührt/angeheftet voll, storniert nur angeheftet, Laufkunde nur berührt', () => {
  const open = { id: 1, status: 'active', total: 10, paid: 10, items: [it(1)] };
  const closedPaid = { id: 2, status: 'closed', total: 10, paid: 10, balance: 0, deposit: 0, items: [it(2, { returned_at: 'x' })] };
  const closedDebt = { ...closedPaid, id: 3, balance: 5 };
  const closedId = { ...closedPaid, id: 4, deposit_type: 'ausweis', deposit_returned: 0 };
  const cancelled = { ...closedPaid, id: 5, status: 'cancelled', balance: 30 };
  assert.equal(showContract(open), 'full');
  assert.equal(showContract(closedPaid), null);
  assert.equal(showContract(closedDebt), 'head');
  assert.equal(showContract(closedId), 'head');
  assert.equal(showContract(closedPaid, { touched: new Set([2]) }), 'full');
  assert.equal(showContract(closedDebt, { pinned: [3] }), 'full');
  assert.equal(showContract(cancelled), null);
  assert.equal(showContract(cancelled, { pinned: new Set([5]) }), 'full');
  assert.equal(showContract(open, { walkin: true }), null);
  assert.equal(showContract(open, { walkin: true, touched: new Set([1]) }), 'full');
  assert.equal(showContract(null), null);
});

test('Reihenfolge nach Ende (Überfällige zuerst), Index nur offener Positionen offener Verträge', () => {
  const a = { id: 1, contract_no: 'V-1', status: 'active', end_at: '2026-12-10 17:00:00', items: [it(1), it(2, { returned_at: 'x' })] };
  const b = { id: 2, contract_no: 'V-2', status: 'partial', end_at: '2026-12-08 17:00:00', items: [it(3)] };
  const c = { id: 3, contract_no: 'V-3', status: 'closed', end_at: '2026-12-01 17:00:00', items: [it(4, { returned_at: 'x' })] };
  assert.deepEqual(contractOrder(new Map([[1, a], [2, b], [3, c]])).map((r) => r.id), [3, 2, 1]);
  const idx = openIndex([a, b, c]);
  assert.deepEqual([...idx.keys()].sort(), ['1001', '1003']);
  assert.equal(idx.get('1003').rentalId, 2);
  assert.equal(idx.get('1001').item.id, 1);
});

test('pending: ganz zurück mit Saldo, Guthaben oder Kaution; Teilrückgabe fragt nie', () => {
  const back = { id: 1, contract_no: 'V-2026-000001', customer_id: 2, customer: cust, status: 'closed', total: 86, paid: 68, balance: 18, deposit: 100, deposit_type: 'bar', deposit_returned: 0, items: [it(1, { returned_at: 'x' })] };
  assert.equal(allBack(back), true);
  assert.equal(depositOpen(back), true);
  assert.equal(isPending(back), true);
  assert.equal(isPending({ ...back, items: [it(1, { returned_at: 'x' }), it(2)] }), false);
  assert.equal(isPending({ ...back, balance: 0, deposit_returned: 1 }), false);
  assert.equal(isPending({ ...back, balance: -5, deposit_returned: 1 }), true);
  assert.equal(isPending({ ...back, status: 'cancelled', balance: -5, deposit_returned: 1 }), false);
  assert.equal(balanceOf({ total: 10, paid: 4 }), 6);
  assert.equal(pendingLine(back), 'V-2026-000001 (Max Müller): Noch € 18,00 offen · Kaution € 100,00 bar zurückgeben');
  assert.equal(leftBehindText(back), 'V-2026-000001 (Max Müller): Noch € 18,00 offen · Kaution € 100,00 bar zurückgeben – unter Verleihe › Unbezahlt');
  const q = pendingConfirm([back]);
  assert.equal(q.title, 'Verleih noch nicht erledigt');
  assert.equal(q.ok, 'Trotzdem weiter');
  assert.equal(q.cancel, 'Zurück');
  assert.equal(q.focusCancel, true);
  assert.equal(q.lines.length, 1);
  assert.equal(pendingConfirm([back, back]).title, 'Verleihe noch nicht erledigt');
});

test('pendingList: eigene berührte + fremde; Wechselziel fragt für seine eigenen Verträge nicht', () => {
  const mine = { id: 1, contract_no: 'V-1', customer_id: 7, status: 'closed', balance: 18, items: [it(1, { returned_at: 'x' })] };
  const mineOpen = { id: 2, contract_no: 'V-2', customer_id: 7, status: 'partial', balance: 31, items: [it(2)] };
  const foreign = { id: 3, contract_no: 'V-3', customer_id: 9, customer: { first_name: 'Frieda', last_name: 'Fremd' }, status: 'closed', balance: 0, deposit: 100, deposit_type: 'bar', deposit_returned: 0, items: [it(3, { returned_at: 'x' })] };
  const contracts = new Map([[1, mine], [2, mineOpen]]);
  const foreignTouched = new Map([[3, foreign]]);
  assert.deepEqual(pendingList({ contracts, touched: new Set([1, 2]), foreignTouched }).map((r) => r.id), [1, 3]);
  assert.deepEqual(pendingList({ contracts, touched: new Set([1, 2]), foreignTouched, skipCustomerId: 9 }).map((r) => r.id), [1]);
  assert.deepEqual(pendingList({}), []);
});

test('fremde Verträge: Zeile der gelben Leiste, verschwindet bei Saldo 0 und Kaution zurück', () => {
  const f = { id: 3, contract_no: 'V-2026-000003', customer: { first_name: 'Frieda', last_name: 'Fremd' }, status: 'closed', balance: 18, deposit: 100, deposit_type: 'bar', deposit_returned: 0, items: [] };
  assert.equal(foreignLine(f), 'V-2026-000003 · Frieda Fremd · € 18,00 offen · Kaution € 100,00 bar');
  assert.equal(foreignLine({ ...f, balance: -4, deposit: 0, deposit_type: 'ausweis' }), 'V-2026-000003 · Frieda Fremd · Guthaben € 4,00 · Ausweis hinterlegt');
  assert.equal(foreignDone(f), false);
  assert.equal(foreignDone({ ...f, balance: 0, deposit_returned: 1 }), true);
});

test('Wiederverbindung: nur false → true lädt neu (nicht das erste Verbinden)', () => {
  assert.equal(reconnected(undefined, true), false);
  assert.equal(reconnected(false, true), true);
  assert.equal(reconnected(true, true), false);
  assert.equal(reconnected(true, false), false);
});

test('H46 Live-Wiederverbindung: Übergang connected false→true ruft reloadAll genau einmal (Effekt-Ablauf wie useOpenDevices)', () => {
  // bildet den Effekt nach: läuft nur bei geändertem `connected`, merkt sich den Vorwert in einem Ref
  const run = (seq) => {
    let was; let last; let calls = 0;
    for (const connected of seq) {
      if (connected === last) continue;
      last = connected;
      if (reconnected(was, connected)) calls++;
      was = connected;
    }
    return calls;
  };
  assert.equal(run([true]), 0, 'erstes Verbinden lädt nicht neu');
  assert.equal(run([false, true]), 1, 'Start ohne Verbindung, dann verbunden → genau einmal');
  assert.equal(run([true, false, false, true, true, true]), 1, 'Abbruch und Wiederverbindung → genau einmal, auch bei wiederholten Meldungen');
  assert.equal(run([true, false, true, false, true]), 2, 'zwei Abbrüche → zweimal');
});

test('Texte: Ergebniszeile, Rennen, Fall d, fremde Verträge eines Kunden', async () => {
  const { returnLine, mismatchText, foreignReturnText, foreignOf, itemLabel } = await import('../src/desk/contracts.js');
  const r = { id: 3, contract_no: 'V-2026-000003', customer_id: 9, customer: { first_name: 'Max', last_name: 'Müller' }, status: 'partial', balance: 18, deposit: 0, items: [it(1, { returned_at: 'x' }), it(2)] };
  assert.equal(itemLabel({ category_name: 'Ski Premium' }), 'Ski Premium');
  assert.equal(itemLabel({ brand: 'Atomic', model: 'Redster', category_name: 'Ski' }), 'Atomic Redster');
  assert.equal(returnLine({ barcode: '1005', category_name: 'Ski Premium' }, r, 96), '↩ 1005 Ski Premium zurück · V-2026-000003 (Verspätung € 96,00)');
  assert.equal(returnLine({ barcode: '1005', category_name: 'Ski Premium' }, r, 0), '↩ 1005 Ski Premium zurück · V-2026-000003');
  assert.equal(mismatchText('1005', r, 'V-2026-000001'), 'ACHTUNG: 1005 wurde bei V-2026-000003 (Max Müller) zurückgebucht, nicht bei V-2026-000001 – bitte prüfen');
  // erwartete Nummer unbekannt (fremder Verleih, Fall c/d): nie die gebuchte Nummer doppelt nennen
  assert.equal(mismatchText('1005', r, undefined), 'ACHTUNG: 1005 wurde bei V-2026-000003 (Max Müller) zurückgebucht, nicht bei dem erwarteten Verleih – bitte prüfen');
  assert.equal(foreignReturnText('1001', r), '1001 gehörte zu Max Müller (V-2026-000003) – zurückgebucht. Dort offen: 1 Artikel · €\u00a018,00');
  assert.equal(foreignReturnText('1001', { ...r, items: [it(1, { returned_at: 'x' })] }), '1001 gehörte zu Max Müller (V-2026-000003) – zurückgebucht. Dort offen: € 18,00');
  // Kaution erst zurückgeben/aushändigen, wenn dort alles zurück ist – solange Artikel draußen sind, nur nennen
  const fam = { ...r, balance: 0, deposit: 200, deposit_type: 'bar', deposit_returned: 0, items: [it(1, { returned_at: 'x' }), it(2), it(3)] };
  const withOpen = foreignReturnText('1025', fam);
  assert.equal(withOpen, '1025 gehörte zu Max Müller (V-2026-000003) – zurückgebucht. Dort offen: 2 Artikel · Kaution €\u00a0200,00 bar');
  assert.doesNotMatch(withOpen, /zurückgeben|aushändigen/);
  assert.doesNotMatch(foreignReturnText('1025', { ...fam, deposit: 0, deposit_type: 'ausweis' }), /aushändigen/);
  assert.match(foreignReturnText('1025', { ...fam, deposit: 0, deposit_type: 'ausweis' }), /Dort offen: 2 Artikel · Ausweis hinterlegt$/);
  const allBack = { ...fam, items: [it(1, { returned_at: 'x' })] };
  assert.equal(foreignReturnText('1025', allBack), '1025 gehörte zu Max Müller (V-2026-000003) – zurückgebucht. Dort offen: Kaution €\u00a0200,00 bar zurückgeben');
  assert.equal(foreignReturnText('1025', { ...allBack, balance: 18 }), '1025 gehörte zu Max Müller (V-2026-000003) – zurückgebucht. Dort offen: €\u00a018,00 · Kaution €\u00a0200,00 bar zurückgeben');
  assert.deepEqual(foreignOf(new Map([[3, r], [4, { id: 4, customer_id: 5 }]]), 9), [3]);
});

test('Geparkt mit offenem Geld (§7.2): Kurzfassung und Zusatz „Rückgabe offen: € x · Kaution € y“, Teile nur ungleich 0', async () => {
  const { pendingSummary, pendingSummaryText } = await import('../src/desk/contracts.js');
  const back = [it(1, { returned_at: 'x' })];
  const dep = { id: 10, contract_no: 'V-2026-000010', status: 'closed', balance: 0, deposit: 50.5, deposit_type: 'bar', deposit_returned: 0, items: back };
  const due = { id: 11, contract_no: 'V-2026-000011', status: 'closed', balance: 18, deposit: 0, deposit_returned: 0, items: back };
  const idCard = { id: 12, contract_no: 'V-2026-000012', status: 'closed', balance: 0, deposit: 0, deposit_type: 'ausweis', deposit_returned: 0, items: back };
  assert.equal(pendingSummary([]), null);
  assert.equal(pendingSummary(null), null);
  assert.deepEqual(pendingSummary([dep]), { due: 0, credit: 0, deposit: 50.5 });
  assert.equal(pendingSummaryText(pendingSummary([dep])), 'Rückgabe offen: Kaution € 50,50');
  assert.equal(pendingSummaryText(pendingSummary([dep, due])), 'Rückgabe offen: € 18,00 · Kaution € 50,50');
  assert.equal(pendingSummaryText(pendingSummary([due])), 'Rückgabe offen: € 18,00');
  assert.equal(pendingSummaryText(pendingSummary([{ ...due, balance: -12 }])), 'Rückgabe offen: Guthaben € 12,00');
  assert.match(pendingSummaryText(pendingSummary([idCard])), /^Rückgabe offen: .+ hinterlegt$/);
  assert.equal(pendingSummaryText(null), '');
  // erledigt (Kaution zurück, Saldo 0) → nichts
  assert.equal(pendingSummary([{ ...dep, deposit_returned: 1 }]), null);
});

test('Ergebniszeile in Teilen (DESIGN 1.4): nur die Bezeichnung ist kürzbar, voller Satz unverändert', async () => {
  const { returnParts, returnLine, articleParts, partsText } = await import('../src/desk/contracts.js');
  const r = { id: 30, contract_no: 'V-2026-000030' };
  const ski = { barcode: '1058', brand: 'Black Diamond', model: 'Helio 95' };
  assert.deepEqual(returnParts(ski, r, 41), ['↩ 1058', { cut: ' Black Diamond Helio 95' }, ' zurück · V-2026-000030 (Verspätung €\u00a041,00)']);
  assert.equal(returnLine(ski, r, 41), '↩ 1058 Black Diamond Helio 95 zurück · V-2026-000030 (Verspätung €\u00a041,00)');
  assert.equal(returnLine({ barcode: '1005' }, r, 0), '↩ 1005 zurück · V-2026-000030', 'ohne Bezeichnung kein doppeltes Leerzeichen');
  const p = articleParts('1025', 'Burton Custom', ' → Tom (neu)');
  assert.deepEqual(p, ['1025', { cut: ' Burton Custom' }, ' → Tom (neu)']);
  assert.equal(partsText(p), '1025 Burton Custom → Tom (neu)');
});
