// Prüft das Geld des Hauptbildschirms (client/src/desk/checkout.js): Unterleiste (SPEC §6.1), Kassieren-Plan und
// Auswahl (§6.2), Schrittfolge, Plan-Prüfung und Druckziel (§6.3). Beispiel = Fixture §14.3 (Gemma Gemischt):
// A überfällig (Langlaufski zurück → Verspätung 18,00 gebucht, Snowboardboots noch draußen), B läuft (Kinderbike 41,
// 10 € angezahlt → offen 31), neu Ski Standard 2 Tage 61 → zu zahlen 110; Bar, gegeben 120 → Rückgeld 10.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  deskMoney, depositSummary, buildCheckout, depositDefault, resolveSelection, defaultMethod, initialSelection, withMethod, withOld, withDeposit,
  cashMath, offsetText, needsPrint, stepsFor, staleChanged, staleIds, planMatches, printTarget, logLine, resultText, resultParts, LATER, NOTHING,
  openWantedList, restReservationBody, lostRentalCandidate, sameItems, stepBooked, changedRows, carrySelection, printHint,
  cashTotalText, changeInfo, foreignInfoText, newDepositLine, payBreakdown
} from '../src/desk/checkout.js';
import { prepaidOf } from '../src/desk/contracts.js';
import { fmtPct } from '../src/lib/format.js';
import { rentalTotals } from '../src/lib/rental/money.js';
import { newPerson } from '../src/lib/rental/model.js';

const SS = 3; // Kategorie Ski Standard
const it = (id, extra = {}) => ({ id, returned_at: null, price: 0, category_id: 1, ...extra });
const A = {
  id: 11, contract_no: 'V-2026-000011', customer_id: 7, status: 'partial', start_at: '2026-12-07 09:00:00', end_at: '2026-12-08 17:00:00',
  subtotal: 68, late_fee: 18, damage_fee: 0, total: 86, paid: 68, balance: 18, deposit: 0, deposit_type: null, deposit_returned: 0,
  items: [it(101, { returned_at: '2026-12-09 14:00:00', price: 38 }), it(102, { price: 30 })]
};
const B = {
  id: 12, contract_no: 'V-2026-000012', customer_id: 7, status: 'active', start_at: '2026-12-09 09:00:00', end_at: '2026-12-11 17:00:00',
  subtotal: 41, late_fee: 0, damage_fee: 0, total: 41, paid: 10, balance: 31, deposit: 0, deposit_type: null, deposit_returned: 0,
  items: [it(103, { price: 41 })]
};
const contracts = new Map([[B.id, B], [A.id, A]]);

const draftOf = (cats, { deposit = { amount: '', type: '' }, pay = { method: 'karte', amount: null, given: '' } } = {}) => {
  const p = newPerson({ name: 'Gemma', items: cats.map((c, i) => ({ id: 900 + i, category_id: c })) });
  const s = { persons: [p], deposit, pay, discount: 0, insurance: false, reservation: null, notes: '' };
  const totals = rentalTotals({ ...s, prices: { [SS]: 61, 4: 34 }, insurancePercent: 10, categories: [] });
  return { items: totals.items, totals, days: 2, deposit, notes: '' };
};

test('§6.1 Unterleiste: Betrag offen = gebuchte Salden + neu, Verspätung nur „≈“, Geräte offen', () => {
  const lateRest = new Map([[11, 14]]); // Snowboardboots: 44 − 30 = 14 kommt noch dazu
  const m = deskMoney({ contracts, draftCount: 1, toPay: 61, lateRest, waived: new Set() });
  assert.equal(m.alt, 49);
  assert.equal(m.neu, 61);
  assert.equal(m.betragOffen, 110);
  assert.equal(m.late, 14);
  assert.equal(m.lateLoading, false);
  assert.equal(m.devices, 2); // SBB + KB
  assert.equal(m.devicesOf, 3);
  assert.equal(m.newCount, 1);
  // ohne neue Positionen zählt toPay nicht; erlassene Verspätung fällt aus der Schätzung; Schätzung lädt noch
  const m2 = deskMoney({ contracts, draftCount: 0, toPay: 61, lateRest: new Map([[11, null]]), waived: new Set() });
  assert.equal(m2.betragOffen, 49);
  assert.equal(m2.lateLoading, true);
  assert.equal(deskMoney({ contracts, lateRest, waived: new Set([11]) }).late, 0);
  // Guthaben eines geschlossenen Vertrags mindert; storniert zählt nicht
  const G = { id: 13, contract_no: 'V-2026-000013', status: 'closed', total: 50, paid: 62, balance: -12, items: [it(104, { returned_at: '2026-12-08 10:00:00' })] };
  const X = { id: 14, contract_no: 'V-2026-000014', status: 'cancelled', total: 30, paid: 0, balance: 30, items: [] };
  assert.equal(deskMoney({ contracts: [A, B, G, X] }).betragOffen, 37);
  assert.equal(deskMoney({}).betragOffen, 0);
});

test('§6.1 Kaution zurück: nur bei allem zurück und offener Kaution', () => {
  const C = { id: 15, contract_no: 'V-2026-000015', status: 'closed', total: 20, paid: 20, balance: 0, deposit: 100, deposit_type: 'bar', deposit_returned: 0, items: [it(1, { returned_at: 'x' })] };
  const D = { id: 16, contract_no: 'V-2026-000016', status: 'closed', total: 20, paid: 20, balance: 0, deposit: 0, deposit_type: 'ausweis', deposit_returned: 0, items: [it(2, { returned_at: 'x' })] };
  const E = { ...C, id: 17, deposit_returned: 1 };
  const F = { ...C, id: 18, status: 'partial', items: [it(3, { returned_at: 'x' }), it(4)] };
  const m = deskMoney({ contracts: [C, D, E, F] });
  assert.deepEqual(m.depositsBack.map((d) => d.id), [15, 16]);
  assert.equal(m.depositText, '€ 100,00 bar · 1 Ausweis');
  assert.equal(depositSummary([]), '');
});

test('§6.2 Plan: neuer Verleih, Altverträge nach Ende, Warnzeile kommende Verspätung', () => {
  const plan = buildCheckout({ contracts, draft: draftOf([SS]), lateRest: new Map([[11, 14]]), waived: new Set() });
  assert.equal(plan.empty, false);
  assert.equal(plan.newRental.toPay, 61);
  assert.equal(plan.newRental.count, 1);
  assert.deepEqual(plan.newRental.itemIds, [900]);
  assert.deepEqual(plan.old.map((o) => [o.contract_no, o.kind, o.balance]), [['V-2026-000011', 'pay', 18], ['V-2026-000012', 'pay', 31]]);
  assert.equal(plan.old[0].lateComing, true); // SBB noch draußen, Verspätung kommt
  assert.equal(plan.old[0].late, 18);
  assert.equal(plan.old[0].rent, 68);
  assert.equal(plan.old[1].lateComing, false);
  assert.deepEqual(plan.deposits, []);
  // erlassen → keine Warnzeile
  assert.equal(buildCheckout({ contracts, lateRest: new Map([[11, 14]]), waived: new Set([11]) }).old[0].lateComing, false);
  // nichts zu kassieren
  const empty = buildCheckout({ contracts: [{ ...B, balance: 0, total: 41, paid: 41 }] });
  assert.equal(empty.empty, true);
  assert.equal(NOTHING, 'Nichts zu kassieren');
  assert.equal(buildCheckout({ draft: { items: [], totals: null } }).newRental, null);
});

test('§6.2 Beispiel Fixture: zu zahlen 110,00; Bar, gegeben 120 → Rückgeld 10,00', () => {
  const plan = buildCheckout({ contracts, draft: draftOf([SS]) });
  let sel = initialSelection(plan, undefined);
  assert.equal(sel.method, 'karte'); // ohne gespeicherte Zahlart: Karte
  assert.deepEqual(sel.old, { 11: true, 12: true });
  assert.equal(sel.printContract, true);
  assert.equal(sel.printInvoice, false);
  let c = cashMath(plan, sel);
  assert.equal(c.zuZahlen, 110);
  assert.equal(c.payNew, 61);
  assert.equal(c.payNewEditable, false); // Altzeilen gewählt → „Jetzt bezahlt“ fest
  assert.equal(c.bar, 0);
  assert.equal(c.label, 'Kassieren € 110,00');
  sel = { ...withMethod(plan, sel, 'bar'), given: '120' };
  c = cashMath(plan, sel);
  assert.equal(c.bar, 110);
  assert.equal(c.change, 10);
  assert.equal(c.payout, 0);
  // gespeicherte Zahlart gilt (nie „Später“)
  assert.equal(initialSelection(plan, 'rechnung').method, 'rechnung');
  assert.equal(initialSelection(plan, LATER).method, 'karte');
});

test('§6.3 Schrittfolge: Stale-Check, neuer Vertrag, Zahlungen nach Ende aufsteigend, Druck', () => {
  const plan = buildCheckout({ contracts, draft: draftOf([SS]) });
  const sel = withMethod(plan, initialSelection(plan), 'bar');
  assert.equal(needsPrint(plan, sel), true);
  assert.deepEqual(stepsFor(plan, sel), [
    { kind: 'stale', ids: [11, 12] },
    { kind: 'rental', payment: { amount: 61, method: 'bar' } },
    { kind: 'pay', id: 11, contract_no: 'V-2026-000011', amount: 18, method: 'bar' },
    { kind: 'pay', id: 12, contract_no: 'V-2026-000012', amount: 31, method: 'bar' },
    { kind: 'print' }
  ]);
  // Restreservierung direkt nach dem neuen Vertrag
  assert.deepEqual(stepsFor(plan, sel, { keepRest: true }).map((s) => s.kind), ['stale', 'rental', 'restReservation', 'pay', 'pay', 'print']);
  // Altzeile abgewählt → nicht gebucht, nicht geprüft
  const sel2 = withOld(plan, sel, 12, false);
  assert.equal(cashMath(plan, sel2).zuZahlen, 79);
  assert.deepEqual(stepsFor(plan, sel2).map((s) => s.id ?? s.kind), ['stale', 'rental', 11, 'print']);
});

test('„Später“: nichts kassiert, Altzeilen nicht gebucht, Vertrag ohne Zahlung', () => {
  const plan = buildCheckout({ contracts, draft: draftOf([SS]) });
  const sel = withMethod(plan, initialSelection(plan), LATER);
  const c = cashMath(plan, sel);
  assert.equal(c.zuZahlen, 0);
  assert.equal(c.payNew, 0);
  assert.equal(c.label, 'Abschließen');
  assert.deepEqual(c.oldPaid, []);
  assert.deepEqual(stepsFor(plan, sel), [{ kind: 'rental', payment: null }, { kind: 'print' }]);
  assert.deepEqual(stepsFor(plan, { ...sel, printContract: false }), [{ kind: 'rental', payment: null }]);
});

test('nur neuer Verleih: „Jetzt bezahlt“ editierbar (null folgt), Überzahlung erkannt', () => {
  const plan = buildCheckout({ contracts: [], draft: draftOf([SS]) });
  let sel = initialSelection(plan);
  let c = cashMath(plan, sel);
  assert.equal(c.payNewEditable, true);
  assert.equal(c.payNew, 61);
  sel = { ...sel, payNew: '50' };
  c = cashMath(plan, sel);
  assert.equal(c.zuZahlen, 50);
  assert.equal(c.over, -11);
  assert.equal(cashMath(plan, { ...sel, payNew: '70' }).over, 9);
  assert.deepEqual(stepsFor(plan, { ...sel, payNew: '0' }).find((s) => s.kind === 'rental'), { kind: 'rental', payment: null });
  assert.equal(needsPrint(plan, { ...sel, printContract: false }), false);
});

test('Guthaben-Vertrag: erstatten (negativ), Knopf „Erstatten“, Beleg Pflicht', () => {
  const G = { id: 13, contract_no: 'V-2026-000013', customer_id: 7, status: 'closed', end_at: '2026-12-05 17:00:00', total: 50, paid: 62, balance: -12, deposit: 0, deposit_type: null, deposit_returned: 0, items: [it(104, { returned_at: '2026-12-05 10:00:00' })] };
  const plan = buildCheckout({ contracts: [G] });
  assert.deepEqual(plan.old.map((o) => [o.kind, o.balance]), [['refund', -12]]);
  const sel = initialSelection(plan, 'bar');
  const c = cashMath(plan, sel);
  assert.equal(c.zuZahlen, -12);
  assert.equal(c.label, 'Erstatten € 12,00');
  assert.equal(c.bar, -12);
  assert.equal(c.payout, 12);
  assert.equal(c.change, null);
  assert.equal(sel.printContract, false);
  assert.equal(needsPrint(plan, sel), true); // Zahlungsbeleg Pflicht
  assert.deepEqual(stepsFor(plan, sel), [{ kind: 'stale', ids: [13] }, { kind: 'pay', id: 13, contract_no: 'V-2026-000013', amount: -12, method: 'bar' }, { kind: 'print' }]);
  // mit neuem Verleih verrechnet: 61 − 12 = 49
  assert.equal(cashMath(buildCheckout({ contracts: [G], draft: draftOf([SS]) }), initialSelection(buildCheckout({ contracts: [G], draft: draftOf([SS]) }))).zuZahlen, 49);
});

test('Kaution bar zurück: Vorgabe „Zurück“, Bar-Vorgabe bei Schuld, Verrechnung, Sperre bei Restsaldo', () => {
  // C: alles zurück, bezahlt, 100 € bar Kaution
  const C = { id: 15, contract_no: 'V-2026-000015', customer_id: 7, status: 'closed', end_at: '2026-12-06 17:00:00', total: 20, paid: 20, balance: 0, deposit: 100, deposit_type: 'bar', deposit_returned: 0, items: [it(1, { returned_at: 'x' })] };
  let plan = buildCheckout({ contracts: [C] });
  assert.deepEqual(plan.deposits.map((d) => [d.id, d.cash, d.text]), [[15, true, '€ 100,00 bar auszahlen']]);
  let sel = initialSelection(plan, 'karte');
  assert.equal(sel.deposits[15], 'back');
  assert.equal(sel.method, 'karte'); // nichts zu zahlen → keine Bar-Vorgabe
  let c = cashMath(plan, sel);
  assert.equal(c.zuZahlen, 0);
  assert.equal(c.label, 'Abschließen');
  assert.equal(c.bar, -100);
  assert.equal(c.payout, 100);
  assert.deepEqual(stepsFor(plan, sel), [{ kind: 'stale', ids: [15] }, { kind: 'deposit', id: 15, contract_no: 'V-2026-000015', amount: 100, cash: true }]);
  // Behalten: nichts passiert
  sel = withDeposit(plan, sel, 15, 'keep');
  assert.equal(cashMath(plan, sel).bar, 0);
  assert.deepEqual(stepsFor(plan, sel), []);

  // D: alles zurück, Schaden 18 offen, 100 € bar Kaution → Bar-Vorgabe, verrechnet: 100 − 18 = 82 auszahlen
  const D = { ...C, id: 16, contract_no: 'V-2026-000016', total: 38, paid: 20, balance: 18, damage_fee: 18 };
  plan = buildCheckout({ contracts: [D] });
  sel = initialSelection(plan, 'karte');
  assert.equal(sel.deposits[16], 'back');
  assert.equal(sel.method, 'bar');
  c = cashMath(plan, sel);
  assert.equal(c.zuZahlen, 18);
  assert.equal(c.bar, -82);
  assert.equal(c.payout, 82);
  assert.equal(offsetText(c, sel.method), 'verrechnet mit Kaution – auszahlen € 82,00');
  assert.equal(offsetText(c, 'karte'), '');
  assert.deepEqual(stepsFor(plan, sel).map((s) => s.kind), ['stale', 'pay', 'deposit', 'print']);
  // Altzeile abgewählt → Saldo bleibt offen → Kaution „Behalten“, Zurück gesperrt
  const off = withOld(plan, sel, 16, false);
  assert.equal(off.deposits[16], 'keep');
  const def = depositDefault(plan.deposits[0], plan, off);
  assert.equal(def.backBlocked, true);
  assert.equal(def.reason, 'Saldo € 18,00 offen – erst kassieren oder Kaution behalten');
  // selbst „Zurück“ wählen geht nicht
  assert.equal(withDeposit(plan, off, 16, 'back').deposits[16], 'keep');
  // wieder angewählt → Vorgabe „Zurück“ (nicht selbst umgeschaltet)
  assert.equal(withOld(plan, off, 16, true).deposits[16], 'back');
  // „Später“: Kaution mit Saldo → Behalten, gesperrt „Saldo offen“; Kaution ohne Saldo bleibt wählbar
  plan = buildCheckout({ contracts: [C, D] });
  sel = withMethod(plan, initialSelection(plan), LATER);
  assert.equal(sel.deposits[15], 'back');
  assert.equal(sel.deposits[16], 'keep');
  assert.deepEqual(depositDefault(plan.deposits.find((d) => d.id === 16), plan, sel), { value: 'keep', backBlocked: true, reason: 'Saldo offen' });
  assert.deepEqual(stepsFor(plan, sel).map((s) => s.kind + (s.id || s.ids || '')), ['stale15', 'deposit15']);
  // selbst umgeschaltet bleibt beim Zahlartwechsel erhalten
  const mine = withDeposit(plan, initialSelection(plan), 15, 'keep');
  assert.equal(withMethod(plan, mine, 'karte').deposits[15], 'keep');
  assert.equal(resolveSelection(plan, mine).deposits[15], 'keep');
});

test('Kaution neu (bar) zählt ins Bargeld; Ausweis-Kaution ohne Geld; Laufkunde nie „Rechnung“', () => {
  const plan = buildCheckout({ contracts: [], draft: draftOf([SS], { deposit: { amount: '100', type: 'bar' } }) });
  const sel = withMethod(plan, initialSelection(plan), 'bar');
  const c = cashMath(plan, sel);
  assert.equal(c.depositIn, 100);
  assert.equal(c.bar, 161);
  assert.equal(cashMath(plan, { ...sel, given: '200' }).change, 39);
  // Karte für die Miete: nur die Kaution bar
  assert.equal(cashMath(plan, withMethod(plan, sel, 'karte')).bar, 100);
  const I = { id: 19, contract_no: 'V-2026-000019', status: 'closed', end_at: '2026-12-06 17:00:00', total: 20, paid: 20, balance: 0, deposit: 0, deposit_type: 'ausweis', deposit_returned: 0, items: [it(1, { returned_at: 'x' })] };
  const p2 = buildCheckout({ contracts: [I] });
  assert.equal(p2.deposits[0].text, 'Ausweis aushändigen');
  assert.equal(cashMath(p2, initialSelection(p2)).bar, 0);
  assert.equal(defaultMethod({ ...plan, walkin: true }, initialSelection(plan), 'rechnung'), 'karte');
  assert.equal(defaultMethod({ ...plan, walkin: true }, initialSelection(plan), 'bar'), 'bar');
});

test('Stale-Check: Saldo oder Kaution an anderer Kasse geändert → alles abbrechen', () => {
  const C = { id: 15, contract_no: 'V-2026-000015', status: 'closed', end_at: '2026-12-06 17:00:00', total: 20, paid: 20, balance: 0, deposit: 100, deposit_type: 'bar', deposit_returned: 0, items: [it(1, { returned_at: 'x' })] };
  const plan = buildCheckout({ contracts: [A, B, C] });
  const fresh = new Map([[11, { ...A }], [12, { ...B, paid: 41, balance: 0 }], [15, { ...C, deposit_returned: 1 }]]);
  assert.deepEqual(staleIds(plan, [11, 12, 15], fresh), [12, 15]);
  assert.deepEqual(staleIds(plan, [11], new Map()), [11]); // nicht geladen = geändert
  assert.equal(staleChanged({ balance: 18 }, { ...A, balance: 18.005 }), false);
});

test('Plan-Prüfung 2a: Betrag oder Positionen geändert → nichts buchen', () => {
  const d = draftOf([SS]);
  const plan = buildCheckout({ contracts, draft: d });
  assert.equal(planMatches(plan, d.totals, [900]), true);
  assert.equal(planMatches(plan, { ...d.totals, toPay: 61.5 }, [900]), false);
  assert.equal(planMatches(plan, { ...d.totals, total: 70 }, [900]), false);
  assert.equal(planMatches(plan, d.totals, [900, 901]), false);
  assert.equal(planMatches(plan, d.totals, [901]), false);
  const none = buildCheckout({ contracts });
  assert.equal(planMatches(none, null, []), true);
  assert.equal(planMatches(none, d.totals, [900]), false);
});

test('Druckziel: neuer Vertrag mit Belegen, nur Belege, Rechnung, nichts', () => {
  assert.equal(printTarget({ newId: 30, paidIds: [11, 12] }), '/print/contract/30?belege=11%2C12');
  assert.equal(printTarget({ newId: 30 }), '/print/contract/30');
  assert.equal(printTarget({ newId: 30, invoice: true }), '/print/contract/30?doc=rechnung');
  assert.equal(printTarget({ newId: 30, contract: false, invoice: true }), '/print/contract/30?nurBelege=1&doc=rechnung');
  assert.equal(printTarget({ newId: 30, contract: false, paidIds: [11] }), '/print/contract/11?nurBelege=1&belege=11');
  assert.equal(printTarget({ paidIds: [11, 12] }), '/print/contract/11?nurBelege=1&belege=11%2C12');
  assert.equal(printTarget({ paidIds: [11], invoice: true }), '/print/contract/11?nurBelege=1&doc=rechnung&belege=11');
  assert.equal(printTarget({ newId: 30, contract: false }), null);
  assert.equal(printTarget({}), null);
});

test('Protokoll und Erfolgstext', () => {
  assert.equal(logLine({ kind: 'rental', ok: true, contract_no: 'V-2026-000030' }), '✓ V-2026-000030 neu angelegt');
  assert.equal(logLine({ kind: 'pay', ok: true, contract_no: 'V-2026-000012', amount: 31 }), '✓ V-2026-000012 € 31,00 kassiert');
  assert.equal(logLine({ kind: 'pay', ok: true, contract_no: 'V-2026-000013', amount: -12, checked: true }), '✓ V-2026-000013 € 12,00 erstattet (nachgeprüft)');
  assert.equal(logLine({ kind: 'pay', ok: false, contract_no: 'V-2026-000011', amount: 18, error: 'Keine Verbindung' }), '✗ V-2026-000011 € 18,00 – Fehler: Keine Verbindung');
  assert.equal(logLine({ kind: 'deposit', ok: true, contract_no: 'V-2026-000015' }), '✓ V-2026-000015 Kaution zurück');
  assert.equal(logLine({ kind: 'restReservation', ok: false, error: 'x' }), '✗ Restreservierung – Fehler: x');
  assert.equal(resultText({ contractNo: 'V-2026-000030', zuZahlen: 110 }), 'V-2026-000030 gespeichert · € 110,00 kassiert');
  assert.equal(resultText({ zuZahlen: -12, depositsBack: ['V-2026-000015'] }), '€ 12,00 erstattet · Kaution V-2026-000015 zurück');
  assert.equal(resultText({ contractNo: 'V-1', zuZahlen: 61, later: true, depositsKept: ['V-2'] }), 'V-1 gespeichert · Kaution V-2 behalten – bleibt beim Kunden offen');
  assert.equal(resultText({}), 'Abgeschlossen');
});

test('Restreservierung: offene Plätze als Liste und Body (§6.3)', () => {
  const persons = [
    { name: 'Gemma', wanted: [], items: [{ id: 1 }] },
    { name: 'Lena', height_cm: 140, weight_kg: '', shoe_size: 34, skier_type: '1', wanted: [{ category_id: 5, category_name: 'Ski Kinder' }], items: [] }
  ];
  assert.deepEqual(openWantedList(persons), ['Lena – Ski Kinder']);
  const b = restReservationBody({ customerId: 7, reservation: { reservation_no: 'R-2026-000003', start_at: '2026-12-09 09:00:00', end_at: '2026-12-11 17:00:00' }, persons, contractNo: 'V-2026-000020' });
  assert.equal(b.notes, 'Rest aus R-2026-000003 (abgeholt mit V-2026-000020)');
  assert.equal(b.prepaid, 0);
  assert.equal(b.status, 'confirmed');
  assert.deepEqual(b.lines, [{ category_id: 5, person_name: 'Lena', height_cm: 140, weight_kg: null, shoe_size: 34, skier_type: '1', quantity: 1 }]);
});

test('Netzfehler-Nachprüfung: verlorener Vertrag und gebuchte Zahlung/Kaution (§6.3)', () => {
  const rows = [
    { id: 30, customer_id: 7, start_at: '2026-12-09 10:15:00', items: 3 },
    { id: 31, customer_id: 7, start_at: '2026-12-09 10:15:00', items: 1 },
    { id: 32, customer_id: 8, start_at: '2026-12-09 10:15:00', items: 1 }
  ];
  assert.equal(lostRentalCandidate(rows, { customerId: 7, start: '2026-12-09T10:15', count: 1, knownIds: [] }), 31);
  assert.equal(lostRentalCandidate(rows, { customerId: 7, start: '2026-12-09T10:15', count: 1, knownIds: [31] }), null);
  assert.equal(sameItems({ items: [{ article_id: 9 }, { article_id: 4 }] }, [4, 9]), true);
  assert.equal(sameItems({ items: [{ article_id: 9 }] }, [4]), false);
  assert.equal(stepBooked({ kind: 'pay', amount: 31 }, { paid: 10 }, { paid: 41 }), true);
  assert.equal(stepBooked({ kind: 'pay', amount: -12 }, { paid: 50 }, { paid: 38 }), true);
  assert.equal(stepBooked({ kind: 'pay', amount: 31 }, { paid: 10 }, { paid: 10 }), false);
  assert.equal(stepBooked({ kind: 'deposit' }, { deposit_returned: 0 }, { deposit_returned: 1 }), true);
  assert.equal(stepBooked({ kind: 'deposit' }, { deposit_returned: 1 }, { deposit_returned: 1 }), false);
});

test('§7.5 Plan neu bauen: geänderte Zeilen, Auswahl bleibt, neue Altzeile dabei', () => {
  const plan = buildCheckout({ contracts, draft: draftOf([SS]) });
  let sel = { ...withOld(plan, withMethod(plan, initialSelection(plan), 'bar'), 12, false), given: '50', printInvoice: true };
  // B an anderer Kasse teilbezahlt (Saldo 31 → 21), dazu ein neuer Vertrag mit Saldo 5
  const B2 = { ...B, paid: 20, balance: 21 };
  const N = { ...B, id: 19, contract_no: 'V-2026-000019', end_at: '2026-12-12 17:00:00', total: 5, paid: 0, balance: 5 };
  const next = buildCheckout({ contracts: [A, B2, N], draft: draftOf([SS]) });
  assert.deepEqual([...changedRows(plan, next)].sort(), [12, 19]);
  assert.equal(changedRows(plan, plan).size, 0);
  const sel2 = carrySelection(plan, sel, next);
  assert.equal(sel2.method, 'bar');
  assert.equal(sel2.given, '50');
  assert.equal(sel2.printInvoice, true);
  assert.deepEqual(sel2.old, { 11: true, 12: false, 19: true }); // abgewählte bleibt ab, neue ist dabei
  assert.equal(cashMath(next, sel2).zuZahlen, 84); // 61 + 18 + 5
  // neuer Verleih fällt weg → Verleihschein aus; Laufkunde → Rechnung nicht erlaubt
  const noNew = buildCheckout({ contracts, walkin: true });
  const sel3 = carrySelection(plan, { ...sel, method: 'rechnung' }, noNew);
  assert.equal(sel3.printContract, false);
  assert.equal(sel3.method, 'karte');
  assert.equal(changedRows(plan, noNew).has('new'), true);
});

test('Druckhinweis im Kassieren-Fuß', () => {
  const plan = buildCheckout({ contracts, draft: draftOf([SS]) });
  const sel = initialSelection(plan);
  assert.equal(printHint(plan, sel), 'Druckt Verleihschein und 2 Zahlungsbelege');
  assert.equal(printHint(plan, { ...sel, printInvoice: true }), 'Druckt Verleihschein, Rechnung und 2 Zahlungsbelege');
  assert.equal(printHint(plan, withOld(plan, { ...sel, printContract: false }, 12, false)), 'Druckt 1 Zahlungsbeleg');
  assert.equal(printHint(plan, { ...withMethod(plan, sel, LATER), printContract: false }), 'Nichts wird kassiert – Beträge bleiben am Verleih offen');
  const only = buildCheckout({ draft: draftOf([SS]) });
  assert.equal(printHint(only, { ...initialSelection(only), printContract: false }), 'Kein Druck');
  // „Später“ mit neuer Bar-Kaution: nicht „Nichts wird kassiert“ – die Kaution geht bar in die Kasse
  const dep = buildCheckout({ draft: draftOf([SS], { deposit: { amount: '50', type: 'bar' } }) });
  const hint = printHint(dep, { ...withMethod(dep, initialSelection(dep), LATER), printContract: false });
  assert.equal(hint, 'Nur Kaution € 50,00 bar – Verleihbetrag bleibt offen');
  assert.equal(printHint(dep, withMethod(dep, initialSelection(dep), LATER)), 'Druckt Verleihschein');
});

test('Laufkunde zahlt sofort: „Jetzt bezahlt“ fest = toPay, kein Teilbetrag (§1.7)', () => {
  const plan = buildCheckout({ contracts: [], draft: draftOf([SS]), walkin: true });
  const sel = { ...initialSelection(plan), payNew: '1' };
  const c = cashMath(plan, sel);
  assert.equal(c.payNewEditable, false);
  assert.equal(c.payNew, 61);
  assert.equal(c.over, 0);
  assert.deepEqual(stepsFor(plan, { ...sel, payNew: '0' }).find((s) => s.kind === 'rental'), { kind: 'rental', payment: { amount: 61, method: 'karte' } });
});

test('Bar-Summe mit neuer Bar-Kaution und „Fehlt“ bei zu wenig Gegeben (Anzeige, keine Sperre)', () => {
  const plan = buildCheckout({ contracts: [], draft: draftOf([SS], { deposit: { amount: '50', type: 'bar' } }) });
  const bar = withMethod(plan, initialSelection(plan), 'bar');
  assert.equal(cashTotalText(cashMath(plan, bar), 'bar'), 'Bar gesamt € 111,00 (zu zahlen € 61,00 + Kaution € 50,00)');
  const karte = withMethod(plan, bar, 'karte');
  assert.equal(cashTotalText(cashMath(plan, karte), 'karte'), 'Bar zu erhalten: Kaution € 50,00');
  // „Später“: die Bar-Kaution bucht der Server trotzdem bar in die Kasse – die Zeile bleibt wie bei Karte
  assert.equal(cashTotalText(cashMath(plan, withMethod(plan, bar, LATER)), LATER), 'Bar zu erhalten: Kaution € 50,00');
  const ohne = buildCheckout({ contracts: [], draft: draftOf([SS]) });
  assert.equal(cashTotalText(cashMath(ohne, withMethod(ohne, initialSelection(ohne), 'bar')), 'bar'), '');
  assert.equal(cashTotalText(cashMath(ohne, withMethod(ohne, initialSelection(ohne), LATER)), LATER), '');
  // zu wenig gegeben: Rückgeld negativ → „Fehlt“; genug → Rückgeld; nichts eingetragen → „–“
  const short = cashMath(plan, { ...bar, given: '100' });
  assert.equal(short.change, -11);
  assert.deepEqual(changeInfo(short), { label: 'Fehlt', amount: 11, short: true });
  assert.deepEqual(changeInfo(cashMath(plan, { ...bar, given: '120' })), { label: 'Rückgeld', amount: 9, short: false });
  assert.deepEqual(changeInfo(cashMath(plan, bar)), { label: 'Rückgeld', amount: null, short: false });
  // der Knopf nennt weiter nur den Verleihbetrag (§6.2)
  assert.equal(cashMath(plan, bar).label, 'Kassieren € 61,00');
});

test('Fremder Verleih im Kassieren: nur Infozeile, nie im Plan (Q15)', () => {
  const F = { id: 9, contract_no: 'V-2026-000009', customer_id: 1, status: 'closed', total: 182, paid: 0, balance: 182, deposit: 0, deposit_type: null, deposit_returned: 0, customer: { first_name: 'Anna', last_name: 'Huber' }, items: [] };
  assert.equal(foreignInfoText(F), 'Fremder Verleih V-2026-000009 (Anna Huber) € 182,00 offen – wird hier nicht kassiert');
  assert.equal(buildCheckout({ contracts: [], draft: draftOf([SS]) }).old.length, 0);
});

test('Druck: übernommene Reservierungs-Anzahlung = paid − Verleih-Zahlungen; Rabatt mit Komma', () => {
  const r = { paid: 40, payments: [{ ref_type: 'rental', amount: 10 }, { ref_type: 'deposit', amount: 100 }] };
  assert.equal(prepaidOf(r), 30);
  assert.equal(prepaidOf({ paid: 10, payments: [{ ref_type: 'rental', amount: 10 }] }), 0);
  assert.equal(fmtPct('12,5'), '12,5');
  assert.equal(fmtPct(7.5), '7,5');
  assert.equal(fmtPct('abc'), '0');
  assert.equal(fmtPct(null), '0');
});

test('Ergebniszeile nach dem Kassieren in Teilen: Verleih-Nr. und Betrag bleiben ganz, „gespeichert“ darf enden', async () => {
  const { partsText } = await import('../src/desk/contracts.js');
  const t = resultText({ contractNo: 'V-2026-000030', zuZahlen: 110 });
  const p = resultParts(t);
  assert.deepEqual(p, ['V-2026-000030', { cut: ' gespeichert' }, ' · €\u00a0110,00 kassiert']);
  assert.equal(partsText(p), t);
  const t2 = resultText({ contractNo: 'V-2026-000031', zuZahlen: 50, depositsBack: ['V-2026-000015'] });
  const p2 = resultParts(t2);
  assert.equal(partsText(p2), t2);
  assert.deepEqual(p2.at(-1), { cut: ' · Kaution V-2026-000015 zurück' });
  assert.equal(resultParts(resultText({ zuZahlen: -12 })), null, 'ohne neuen Verleih: ein Teil');
});

test('Kaution neu im Kassieren (§6.2, DESIGN §2.12): Ausweis ohne Betrag, Kreditkarte, Bar, Vorschlag nur als Hinweis', () => {
  const nrOf = (deposit) => buildCheckout({ draft: draftOf([SS], { deposit }) }).newRental;
  assert.deepEqual(newDepositLine(nrOf({ amount: '', type: 'ausweis' }), { idDocument: 'L01X00T47' }), { text: 'Ausweis · L01X00T47', amount: null });
  assert.deepEqual(newDepositLine(nrOf({ amount: '', type: 'ausweis' }), { idDocument: ' ' }), { text: 'Ausweis · Nr. fehlt', amount: null });
  assert.deepEqual(newDepositLine(nrOf({ amount: '', type: 'ausweis' }), { idDocument: null }), { text: 'Ausweis', amount: null });
  assert.deepEqual(newDepositLine(nrOf({ amount: '', type: 'kreditkarte' })), { text: 'Kreditkarte', amount: null });
  assert.deepEqual(newDepositLine(nrOf({ amount: '100', type: 'bar' })), { text: 'Bar – wird mit kassiert', amount: 100 });
  assert.deepEqual(newDepositLine(nrOf({ amount: '100', type: '' })), { text: 'Art wählen', amount: 100 });
  // keine Kaution: mit Vorschlag nur ein leiser Hinweis (eingetragen wird im Feld „Kaution“), sonst nichts
  assert.deepEqual(newDepositLine(nrOf({ amount: '', type: '' }), { suggestion: 50 }), { hint: 'Keine Kaution · Vorschlag € 50,00 – im Feld „Kaution“ oben eintragen' });
  assert.equal(newDepositLine(nrOf({ amount: '', type: '' })), null);
  assert.deepEqual(newDepositLine(nrOf({ amount: '', type: 'bar' }), { suggestion: 50 }), { hint: 'Keine Kaution · Vorschlag € 50,00 – im Feld „Kaution“ oben eintragen' });
  assert.equal(newDepositLine(null, { suggestion: 50 }), null);
});

test('Aufteilung im Betragsblock (DESIGN-B §3.8): je Person, Rabatt, Bruchschutz, Anzahlung – sonst leer', () => {
  const nr = { count: 3, subtotal: 120, pct: 10, discountAmt: 0, insuranceFee: 0, prepaid: 0 };
  assert.deepEqual(payBreakdown(null), []);
  assert.deepEqual(payBreakdown(nr, [{ name: 'Max', amount: 120, count: 3 }]), [], 'eine Person ohne Zusätze: nur der Betrag');
  assert.deepEqual(payBreakdown({ ...nr, discountAmt: 12, insuranceFee: 10.8 }, [{ name: 'Max', amount: 120, count: 3 }]), [
    { label: '3 Positionen', amount: 120, sign: '' },
    { label: 'Rabatt 10\u00a0%', amount: 12, sign: '−' },
    { label: 'Bruchschutz', amount: 10.8, sign: '+' }
  ]);
  assert.deepEqual(payBreakdown({ ...nr, prepaid: 20 }, [{ name: 'Max', amount: 70, count: 2 }, { name: 'Lena', amount: 50, count: 1 }, { name: 'Leer', amount: 0, count: 0 }]), [
    { label: 'Max · 2 Artikel', amount: 70, sign: '' },
    { label: 'Lena · 1 Artikel', amount: 50, sign: '' },
    { label: 'Anzahlung', amount: 20, sign: '−' }
  ]);
});
