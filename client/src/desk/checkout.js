/**
 * Geld des Hauptbildschirms als reine Funktionen – SPEC §6.1 (Unterleiste), §6.2 (Kassieren-Plan), §6.3 (Schrittfolge,
 * Plan-Prüfung, Druckziel). Kein React, kein DOM – prüfbar mit `node --test` (client/test/checkout.test.js).
 * Ausgeführt wird der Plan von desk/useCheckout.js.
 *
 * Begriffe: Plan = was beim Öffnen des Kassieren-Dialogs auf dem Tisch liegt (neuer Verleih, Altverträge mit Saldo,
 * zurückzugebende Kautionen). Auswahl (sel) = was der Mitarbeiter im Dialog gewählt hat:
 *   { method: 'karte'|'bar'|'rechnung'|'later', old: { [id]: bool }, deposits: { [id]: 'back'|'keep' },
 *     depTouched: { [id]: true }, payNew: null|string, given: string, printContract: bool, printInvoice: bool }
 */
import { fmtMoney, fmtPct, parseNum, round2, customerName } from '../lib/format.js';
import { listOf, isOpen, openItems, allBack, depositOpen, balanceOf, depositShort } from './contracts.js';

/** Zahlart „Später“ (nichts kassieren) – wird nie an den Server geschickt (dort → 500) */
export const LATER = 'later';
/** zuletzt an diesem Platz benutzte Zahlart (nur Karte/Bar/Rechnung, nie „Später“) */
export const METHOD_KEY = 'alpinrent.payMethod';
export const STORED_METHODS = ['karte', 'bar', 'rechnung'];
/** Laufkunde zahlt sofort (§1.7) */
export const WALKIN_METHODS = ['karte', 'bar'];
const EPS = 0.009;

/* ---------------------------------------------------------------------------------------------------------------- */
/* §6.1 Unterleiste                                                                                                  */
/* ---------------------------------------------------------------------------------------------------------------- */

/**
 * Zahlen der Unterleiste (§6.1).
 * contracts: angezeigte Altverträge; draftCount: Anzahl neuer Positionen; toPay: zu Zahlendes des neuen Verleihs
 * (rentalTotals.toPay); lateRest: Map id → rest|null (useLateSoonMany); waived: Set der Verträge mit erlassener Verspätung.
 * Ergebnis:
 *   alt (signiert, < 0 = Guthaben), neu, betragOffen = round2(alt + neu) – noch nicht gebuchte Verspätung NICHT darin (G7)
 *   late (≈ Verspätung bei Rückgabe jetzt), lateLoading (eine Schätzung lädt noch)
 *   devices (Geräte offen), devicesOf (alle Positionen dieser offenen Verträge), newCount
 *   depositsBack: [{ id, contract_no, amount, type, cash }] (alles zurück, Kaution offen), depositText „€ 100,00 bar · 1 Ausweis“
 */
export function deskMoney({ contracts, draftCount = 0, toPay = 0, lateRest, waived } = {}) {
  const list = listOf(contracts);
  const alt = round2(list.filter((r) => r.status !== 'cancelled').reduce((t, r) => t + balanceOf(r), 0));
  const neu = draftCount ? round2(Number(toPay) || 0) : 0;
  let late = 0;
  let lateLoading = false;
  for (const r of list) {
    if (!isOpen(r) || !openItems(r).length || waived?.has?.(r.id) || !lateRest?.has?.(r.id)) continue;
    const v = lateRest.get(r.id);
    if (v == null) lateLoading = true;
    else late += v;
  }
  const open = list.filter(isOpen);
  const depositsBack = list.filter((r) => allBack(r) && depositOpen(r)).map(depositRow);
  return {
    alt,
    neu,
    betragOffen: round2(alt + neu),
    late: round2(late),
    lateLoading,
    devices: open.reduce((t, r) => t + openItems(r).length, 0),
    devicesOf: open.reduce((t, r) => t + (r.items || []).length, 0),
    newCount: draftCount,
    depositsBack,
    depositText: depositSummary(depositsBack)
  };
}

/** „€ 100,00 bar · 1 Ausweis · 1 Kreditkarte“ – Kautionen, die zurückzugeben sind */
export function depositSummary(rows) {
  const cash = round2(rows.filter((d) => d.cash).reduce((t, d) => t + d.amount, 0));
  const count = (type) => rows.filter((d) => !d.cash && d.type === type).length;
  const other = rows.filter((d) => !d.cash && !['ausweis', 'kreditkarte'].includes(d.type)).length;
  return [
    cash > 0 && `${fmtMoney(cash)} bar`,
    count('ausweis') && `${count('ausweis')} Ausweis`,
    count('kreditkarte') && `${count('kreditkarte')} Kreditkarte`,
    other && `${other} Kaution`
  ]
    .filter(Boolean)
    .join(' · ');
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* §6.2 Plan                                                                                                         */
/* ---------------------------------------------------------------------------------------------------------------- */

/** Kaution eines Vertrags als Planzeile: Bar mit Betrag wird ausgezahlt, sonst ausgehändigt/freigegeben */
function depositRow(r) {
  const amount = round2(Number(r.deposit) || 0);
  const cash = r.deposit_type === 'bar' && amount > 0;
  const text = cash
    ? `${fmtMoney(amount)} bar auszahlen`
    : r.deposit_type === 'ausweis'
      ? 'Ausweis aushändigen'
      : r.deposit_type === 'kreditkarte'
        ? 'Kreditkarte freigeben'
        : 'Kaution zurückgeben';
  return { id: r.id, contract_no: r.contract_no, amount, type: r.deposit_type || '', cash, text, balance: balanceOf(r) };
}

/**
 * Plan für den Kassieren-Dialog (§6.2), gebaut beim Öffnen aus dem aktuellen Stand.
 * state:
 *   contracts  angezeigte Altverträge des Kunden (nie fremde)
 *   draft      neuer Verleih oder null: { items (Artikel), totals (rentalTotals), days, deposit {amount,type}, notes }
 *   lateRest   Map id → rest|null (useLateSoonMany), waived: Set – für die Warnzeile „Verspätung kommt bei Rückgabe dazu“
 *   walkin     Laufkunde (nur Karte/Bar)
 * Ergebnis: { newRental, old, deposits, walkin, empty }
 *   newRental: { itemIds, count, days, subtotal, pct, discountAmt, insuranceFee, total, prepaid, toPay, deposit, notes }
 *   old: je nicht stornierter Vertrag mit Saldo ≠ 0 (nach Ende aufsteigend): { id, contract_no, kind 'pay'|'refund', balance,
 *        rent, late, damage, total, paid, lateComing, end_at }
 *   deposits: je Vertrag mit allem zurück und offener Kaution: { id, contract_no, amount, type, cash, text, balance }
 */
export function buildCheckout({ contracts, draft, lateRest, waived, walkin = false } = {}) {
  const list = listOf(contracts);
  const items = draft?.items || draft?.totals?.items || [];
  const t = draft?.totals;
  const newRental =
    draft && items.length && t
      ? {
          itemIds: items.map((i) => i.id),
          count: items.length,
          days: draft.days,
          subtotal: t.subtotal,
          pct: t.pct,
          discountAmt: t.discountAmt,
          insuranceFee: t.insuranceFee,
          total: t.total,
          prepaid: t.prepaid,
          toPay: t.toPay,
          deposit: { amount: parseNum(draft.deposit?.amount), type: draft.deposit?.type || '' },
          notes: draft.notes || ''
        }
      : null;
  const byEnd = (a, b) => String(a.end_at).localeCompare(String(b.end_at)) || String(a.contract_no).localeCompare(String(b.contract_no));
  const old = list
    .filter((r) => r.status !== 'cancelled' && Math.abs(balanceOf(r)) > EPS)
    .sort(byEnd)
    .map((r) => {
      const balance = balanceOf(r);
      const rest = lateRest?.get?.(r.id);
      const lateComing = openItems(r).length > 0 && !!lateRest?.has?.(r.id) && !waived?.has?.(r.id) && (rest == null || rest > EPS);
      const late = round2(Number(r.late_fee) || 0);
      const damage = round2(Number(r.damage_fee) || 0);
      return {
        id: r.id,
        contract_no: r.contract_no,
        kind: balance > 0 ? 'pay' : 'refund',
        balance,
        rent: round2((Number(r.total) || 0) - late - damage),
        late,
        damage,
        total: round2(Number(r.total) || 0),
        paid: round2(Number(r.paid) || 0),
        lateComing,
        end_at: r.end_at
      };
    });
  const deposits = list.filter((r) => allBack(r) && depositOpen(r)).sort(byEnd).map(depositRow);
  return { newRental, old, deposits, walkin: !!walkin, empty: !newRental && !old.length && !deposits.length };
}

/** Sperrgrund des Kassieren-Knopfs ohne Inhalt */
export const NOTHING = 'Nichts zu kassieren';

/**
 * Vorgabe „Kaution zurück / behalten“ (§6.2 depositDefault) für Kautionszeile v.
 * Zurück, wenn der Saldo dieses Vertrags nach dem Kassieren ≤ 0,009 ist (schon ausgeglichen oder seine Altzeile ist gewählt
 * und die Zahlart ist nicht „Später“); sonst Behalten – „Zurück“ ist dann gesperrt (nie Kaution ausgeben, während derselbe
 * Vertrag Schulden hat). Ergebnis { value: 'back'|'keep', backBlocked, reason }.
 */
export function depositDefault(v, plan, sel) {
  const later = sel?.method === LATER;
  const row = plan.old.find((o) => o.id === v.id);
  const after = row && sel?.old?.[v.id] && !later ? 0 : v.balance;
  if (later && v.balance > EPS) return { value: 'keep', backBlocked: true, reason: 'Saldo offen' };
  if (after <= EPS) return { value: 'back', backBlocked: false, reason: '' };
  return { value: 'keep', backBlocked: true, reason: `Saldo ${fmtMoney(after)} offen – erst kassieren oder Kaution behalten` };
}

/**
 * Auswahl mit den Regeln abgleichen: Kautionen, die der Mitarbeiter nicht selbst umgeschaltet hat, folgen ihrer Vorgabe;
 * gesperrtes „Zurück“ wird immer „Behalten“. Gibt eine neue Auswahl zurück (die alte bleibt unverändert).
 */
export function resolveSelection(plan, sel) {
  const deposits = {};
  for (const d of plan.deposits) {
    const def = depositDefault(d, plan, sel);
    const mine = sel.depTouched?.[d.id] ? sel.deposits?.[d.id] : undefined;
    deposits[d.id] = def.backBlocked ? 'keep' : mine || def.value;
  }
  return { ...sel, deposits };
}

/**
 * Vorgabe der Zahlart (§6.2 defaultMethod): Bar-Kaution geht zurück und es ist etwas zu zahlen → „Bar“ (Verrechnung mit
 * der Kaution); sonst die zuletzt an diesem Platz benutzte Zahlart (stored, nur Karte/Bar/Rechnung); sonst „Karte“.
 * Laufkunde: nie „Rechnung“.
 */
export function defaultMethod(plan, sel, stored) {
  const probe = resolveSelection(plan, { ...sel, method: 'karte' });
  const cashBack = plan.deposits.some((d) => d.cash && probe.deposits[d.id] === 'back');
  if (cashBack && cashMath(plan, probe).zuZahlen > EPS) return 'bar';
  const allowed = plan.walkin ? WALKIN_METHODS : STORED_METHODS;
  return allowed.includes(stored) ? stored : 'karte';
}

/** Auswahl beim Öffnen des Dialogs: alle Altzeilen dabei, Kautionen nach Vorgabe, Zahlart nach defaultMethod */
export function initialSelection(plan, stored) {
  const base = {
    method: 'karte',
    old: Object.fromEntries(plan.old.map((o) => [o.id, true])),
    deposits: {},
    depTouched: {},
    payNew: null,
    given: '',
    printContract: !!plan.newRental,
    printInvoice: false
  };
  const method = defaultMethod(plan, base, stored);
  return resolveSelection(plan, { ...base, method });
}

/** Zahlart wechseln (Kautionen ohne eigene Wahl folgen der neuen Vorgabe; „Gegeben“ bleibt) */
export const withMethod = (plan, sel, method) => resolveSelection(plan, { ...sel, method });
/** Altzeile an-/abwählen */
export const withOld = (plan, sel, id, on) => resolveSelection(plan, { ...sel, old: { ...sel.old, [id]: !!on } });
/** Kaution selbst umschalten (gesperrtes „Zurück“ bleibt „Behalten“) */
export const withDeposit = (plan, sel, id, value) =>
  resolveSelection(plan, { ...sel, deposits: { ...sel.deposits, [id]: value }, depTouched: { ...sel.depTouched, [id]: true } });

/**
 * Beträge im Dialog (§6.2):
 *   zuZahlen   = (neuer Verleih ? payNew : 0) + Σ gewählte Altsalden (signiert; Guthaben mindert) – bei „Später“ 0
 *   payNew     = editierbar nur ohne gewählte Altzeile und nicht beim Laufkunden („Jetzt bezahlt“, null = folgt toPay), sonst toPay
 *   bar        = (Zahlart bar ? zuZahlen : 0) + Kaution neu (bar) − Σ Kaution zurück (bar)
 *   change     = Gegeben − bar (nur bei bar > 0 und eingetragenem „Gegeben“), payout = auszuzahlen bei bar < 0
 *   over       = payNew − toPay (> 0 → Rückfrage „Als Guthaben buchen“)
 *   label      = „Kassieren € x“ / „Erstatten € x“ / „Abschließen“
 */
export function cashMath(plan, sel) {
  const later = sel.method === LATER;
  const nr = plan.newRental;
  const chosen = plan.old.filter((o) => sel.old?.[o.id]);
  const oldPaid = later ? [] : chosen;
  const oldSum = round2(oldPaid.reduce((t, o) => t + o.balance, 0));
  // Laufkunde zahlt sofort (§1.7): Betrag fest = toPay – kein Teilbetrag, kein Guthaben auf dem anonymen Konto
  const payNewEditable = !!nr && !later && !chosen.length && !plan.walkin;
  const payNew = !nr || later ? 0 : payNewEditable && sel.payNew != null ? parseNum(sel.payNew) : nr.toPay;
  const over = nr && !later ? round2(payNew - nr.toPay) : 0;
  const zuZahlen = round2((nr ? payNew : 0) + oldSum);
  const depositIn = nr && nr.deposit.type === 'bar' ? round2(nr.deposit.amount) : 0;
  const back = plan.deposits.filter((d) => sel.deposits?.[d.id] === 'back');
  const depositOut = round2(back.filter((d) => d.cash).reduce((t, d) => t + d.amount, 0));
  const bar = round2((sel.method === 'bar' ? zuZahlen : 0) + depositIn - depositOut);
  const hasGiven = String(sel.given ?? '').trim() !== '';
  const change = bar > EPS && hasGiven ? round2(parseNum(sel.given) - bar) : null;
  const payout = bar < -EPS ? round2(-bar) : 0;
  const label = later || Math.abs(zuZahlen) <= EPS ? 'Abschließen' : zuZahlen > 0 ? `Kassieren ${fmtMoney(zuZahlen)}` : `Erstatten ${fmtMoney(-zuZahlen)}`;
  return { later, oldPaid, oldSum, payNew, payNewEditable, over, zuZahlen, depositIn, depositOut, depositsBack: back, bar, change, payout, label };
}

/**
 * Text unter der Zahlart bei Verrechnung mit einer Bar-Kaution (§6.2): „verrechnet mit Kaution – auszahlen € 82,00“ bzw.
 * „verrechnet mit Kaution – noch zu zahlen € 18,00“. Leer, wenn keine Bar-Kaution zurückgeht oder nicht bar gezahlt wird.
 */
export function offsetText(cash, method) {
  if (method !== 'bar' || !(cash.depositOut > 0) || !(cash.zuZahlen > EPS)) return '';
  return cash.bar < -EPS ? `verrechnet mit Kaution – auszahlen ${fmtMoney(-cash.bar)}` : `verrechnet mit Kaution – noch zu zahlen ${fmtMoney(cash.bar)}`;
}

/**
 * Bar-Summe mit neuer Bar-Kaution (Anzeige über „Gegeben“, wie früher „Bar gesamt € x mit Kaution“): Knopf und „Zu zahlen“
 * nennen nur den Verleihbetrag (§6.2), in die Lade kommt aber Betrag + Kaution. Bar: „Bar gesamt € 411,00 (zu zahlen
 * € 361,00 + Kaution € 50,00)“; andere Zahlart (auch „Später“ – die Bar-Kaution bucht der Server immer bar in die Kasse):
 * „Bar zu erhalten: Kaution € 50,00“. Leer ohne neue Bar-Kaution.
 */
export function cashTotalText(cash, method) {
  if (!(cash?.depositIn > EPS)) return '';
  if (method !== 'bar') return `Bar zu erhalten: Kaution ${fmtMoney(cash.depositIn)}`;
  const parts = [`zu zahlen ${fmtMoney(cash.zuZahlen)}`, `Kaution ${fmtMoney(cash.depositIn)}`];
  const out = cash.depositOut > EPS ? ` − Kaution zurück ${fmtMoney(cash.depositOut)}` : '';
  return `Bar gesamt ${fmtMoney(cash.bar)} (${parts.join(' + ')}${out})`;
}

/**
 * Zeile „Kaution neu“ im Kassieren-Panel (SPEC §6.2: aus dem Band, nur Anzeige; DESIGN §2.12 „Ausweis · L01X00T47“).
 * nr: plan.newRental, idDocument: Ausweis-Nr. des Kunden (Band; null = ohne Nummer anzeigen, z. B. Laufkunde),
 * suggestion: Kautionsvorschlag der Kategorien.
 * Ergebnis: { text, amount } (amount null = kein Betrag, z. B. Ausweis ohne Betrag), { hint } (keine Kaution, aber ein
 * Vorschlag – leise Zeile, eingetragen wird im Feld „Kaution“ des Hauptbildschirms) oder null (nichts anzuzeigen). „Bar“ ohne Betrag gilt als keine Kaution.
 */
export function newDepositLine(nr, { idDocument = '', suggestion = 0 } = {}) {
  if (!nr) return null;
  const { type, amount } = nr.deposit;
  const amt = amount > EPS ? round2(amount) : null;
  if ((!type || type === 'bar') && amt == null) return suggestion > EPS ? { hint: `Keine Kaution · Vorschlag ${fmtMoney(suggestion)} – im Feld „Kaution“ oben eintragen` } : null;
  let text;
  if (type === 'bar') text = 'Bar – wird mit kassiert';
  else if (type === 'ausweis') text = idDocument == null ? 'Ausweis' : `Ausweis · ${String(idDocument).trim() || 'Nr. fehlt'}`;
  else if (type === 'kreditkarte') text = 'Kreditkarte';
  else text = 'Art wählen';
  return { text, amount: amt };
}

/**
 * Aufteilung im Betragsblock „Zu zahlen“ (DESIGN-B §3.8): woraus sich der neue Verleih zusammensetzt.
 * nr: plan.newRental; persons: [{ name, amount, count }] je Person mit Positionen (Summe der Positionspreise).
 * Zeilen: je Person (ab 2 Personen) bzw. „n Positionen“, dann Rabatt (−), Bruchschutz (+), Anzahlung (−).
 * Ergebnis: [{ label, amount, sign }] (sign '+'|'−'|'') – leer, wenn es nichts aufzuteilen gibt (eine Person, kein Rabatt,
 * kein Schutz, keine Anzahlung): dann steht der Betrag allein.
 */
export function payBreakdown(nr, persons = []) {
  if (!nr) return [];
  const extra = [
    nr.discountAmt > EPS && { label: `Rabatt ${fmtPct(nr.pct)}\u00a0%`, amount: round2(nr.discountAmt), sign: '−' },
    nr.insuranceFee > EPS && { label: 'Bruchschutz', amount: round2(nr.insuranceFee), sign: '+' },
    nr.prepaid > EPS && { label: 'Anzahlung', amount: round2(nr.prepaid), sign: '−' }
  ].filter(Boolean);
  const people = persons.filter((p) => p.count > 0);
  if (people.length < 2 && !extra.length) return [];
  const base =
    people.length > 1
      ? people.map((p) => ({ label: `${p.name} · ${p.count} Artikel`, amount: round2(p.amount), sign: '' }))
      : [{ label: `${nr.count} ${nr.count === 1 ? 'Position' : 'Positionen'}`, amount: round2(nr.subtotal), sign: '' }];
  return [...base, ...extra];
}

/**
 * Zeile unter „Gegeben“ (§6.2 Rückgeld = Gegeben − barBewegung): genug gegeben → { label: 'Rückgeld', amount }, zu wenig →
 * { label: 'Fehlt', amount: fehlender Betrag, short: true } (nur Hinweis, keine Sperre – „Gegeben“ ist eine Rechenhilfe),
 * nichts eingetragen → { label: 'Rückgeld', amount: null }.
 */
export function changeInfo(cash) {
  if (cash?.change == null) return { label: 'Rückgeld', amount: null, short: false };
  if (cash.change < -EPS) return { label: 'Fehlt', amount: round2(-cash.change), short: true };
  return { label: 'Rückgeld', amount: cash.change, short: false };
}

/**
 * Infozeile im Kassieren-Panel je fremdem Verleih mit offenem Geld (Fall d, §3.1/Q15): „Fremder Verleih V-… (Anna Huber)
 * € 182,00 offen – wird hier nicht kassiert“. list: pendingList({ foreignTouched }).
 */
export const foreignInfoText = (r) => {
  const b = balanceOf(r);
  const what = [b > EPS && `${fmtMoney(b)} offen`, b < -EPS && `Guthaben ${fmtMoney(-b)}`, depositOpen(r) && depositShort(r)].filter(Boolean).join(' · ');
  return `Fremder Verleih ${r.contract_no} (${customerName(r?.customer || r) || 'anderer Kunde'}) ${what || 'offen'} – wird hier nicht kassiert`;
};

/* ---------------------------------------------------------------------------------------------------------------- */
/* §6.3 Ausführung                                                                                                   */
/* ---------------------------------------------------------------------------------------------------------------- */

/**
 * Muss vor dem ersten await ein Druckfenster geöffnet werden (§6.3 Schritt 0)? Ja bei gewähltem Druck oder wenn auf einen
 * Altvertrag gezahlt/erstattet wird (Zahlungsbeleg ist Pflicht).
 */
export function needsPrint(plan, sel) {
  const later = sel.method === LATER;
  const oldPaid = !later && plan.old.some((o) => sel.old?.[o.id]);
  return (!!plan.newRental && !!sel.printContract) || (!!sel.printInvoice && (!!plan.newRental || oldPaid)) || oldPaid;
}

/**
 * Buchungsschritte in Reihenfolge (§6.3 Schritte 4–8; Vorprüfungen, Kunde speichern und Plan-Prüfung macht der Aufrufer
 * davor). opts.keepRest: offene Reservierungsplätze als neue Reservierung behalten (nach dem neuen Vertrag).
 *   { kind: 'stale', ids }                         GET /rentals/:id je Id, Abweichung → alles abbrechen
 *   { kind: 'rental', payment }                    POST /rentals (payment null bei „Später“ oder 0 €)
 *   { kind: 'restReservation' }                    POST /reservations (Rest der übernommenen Reservierung)
 *   { kind: 'pay', id, contract_no, amount, method }   POST /rentals/:id/pay (nach Ende aufsteigend; auch negativ)
 *   { kind: 'deposit', id, contract_no, amount, cash } POST /rentals/:id/deposit-return
 *   { kind: 'print' }                              Druckziel (printTarget) ins vorab geöffnete Fenster
 */
export function stepsFor(plan, sel, opts = {}) {
  const cash = cashMath(plan, sel);
  const steps = [];
  const staleIds = [...new Set([...cash.oldPaid.map((o) => o.id), ...cash.depositsBack.map((d) => d.id)])];
  if (staleIds.length) steps.push({ kind: 'stale', ids: staleIds });
  if (plan.newRental) {
    steps.push({ kind: 'rental', payment: !cash.later && cash.payNew > 0 ? { amount: cash.payNew, method: sel.method } : null });
    if (opts.keepRest) steps.push({ kind: 'restReservation' });
  }
  for (const o of cash.oldPaid) steps.push({ kind: 'pay', id: o.id, contract_no: o.contract_no, amount: o.balance, method: sel.method });
  for (const d of cash.depositsBack) steps.push({ kind: 'deposit', id: d.id, contract_no: d.contract_no, amount: d.amount, cash: d.cash });
  if (needsPrint(plan, sel)) steps.push({ kind: 'print' });
  return steps;
}

/**
 * Hat sich ein Vertrag seit dem Öffnen geändert (andere Kasse)? planRow: Zeile aus plan.old oder plan.deposits, fresh:
 * GET /rentals/:id. Saldo weicht > 0,009 ab oder Kaution inzwischen zurück.
 */
export const staleChanged = (planRow, fresh) =>
  !fresh || Math.abs(balanceOf(fresh) - planRow.balance) > EPS || (planRow.amount != null && !!fresh.deposit_returned);

/** Ids aller Plan-Zeilen, die laut frischem Stand (Map id → Vertrag) nicht mehr stimmen */
export function staleIds(plan, ids, freshById) {
  const rows = new Map();
  for (const o of plan.old) rows.set(o.id, { ...(rows.get(o.id) || {}), balance: o.balance });
  for (const d of plan.deposits) rows.set(d.id, { ...(rows.get(d.id) || {}), balance: d.balance, amount: d.amount });
  return ids.filter((id) => rows.has(id) && staleChanged(rows.get(id), freshById.get(id)));
}

/**
 * Plan-Prüfung nach dem Speichern des Kunden (§6.3 2a): stimmt der neue Verleih noch mit dem Plan beim Öffnen überein?
 * totals: rentalTotals des aktuellen Entwurfs, itemIds: Artikel-Ids des aktuellen Entwurfs.
 */
export function planMatches(plan, totals, itemIds) {
  const ids = [...(itemIds || [])].sort((a, b) => a - b);
  const nr = plan.newRental;
  if (!nr) return ids.length === 0;
  const want = [...nr.itemIds].sort((a, b) => a - b);
  return (
    ids.length === want.length &&
    ids.every((id, i) => id === want[i]) &&
    Math.abs((totals?.toPay ?? NaN) - nr.toPay) <= EPS &&
    Math.abs((totals?.total ?? NaN) - nr.total) <= EPS
  );
}

/**
 * Druckziel (§6.3 Schritt 8, §6.4) aus den GELUNGENEN Schritten: newId = neuer Vertrag (oder null), paidIds = Altverträge,
 * auf die gezahlt/erstattet wurde (Reihenfolge der Buchung), contract = Checkbox „Verleihschein“, invoice = „Rechnung“.
 * Pfad = neuer Vertrag (mit Verleihschein bzw. Rechnung), sonst der erste kassierte Altvertrag mit nurBelege=1.
 * belege = alle kassierten Altverträge (jeder kassierte Betrag bekommt einen Zahlungsbeleg). null = nichts zu drucken.
 */
export function printTarget({ newId = null, paidIds = [], contract = true, invoice = false } = {}) {
  const useNew = newId != null && (contract || invoice);
  const path = useNew ? newId : paidIds[0];
  if (path == null) return null;
  const q = new URLSearchParams();
  if (!useNew || !contract) q.set('nurBelege', '1');
  if (invoice) q.set('doc', 'rechnung');
  if (paidIds.length) q.set('belege', paidIds.join(','));
  const qs = q.toString();
  return `/print/contract/${path}${qs ? `?${qs}` : ''}`;
}

/**
 * Zeile des Protokolls „Kassieren unvollständig“: entry = { kind, ok, contract_no, amount, error, checked }.
 * „✓ V-… neu angelegt“, „✓ V-… € 31,00 kassiert“, „✓ V-… € 12,00 erstattet“, „✓ V-… Kaution zurück“,
 * „✗ V-… € 18,00 – Fehler: …“; checked → „(nachgeprüft)“.
 */
export function logLine(e) {
  const mark = e.ok ? '✓' : '✗';
  const what =
    e.kind === 'rental'
      ? `${e.contract_no || 'Neuer Verleih'} neu angelegt`
      : e.kind === 'pay'
        ? `${e.contract_no} ${fmtMoney(Math.abs(e.amount))}${e.ok ? (e.amount < 0 ? ' erstattet' : ' kassiert') : ''}`
        : e.kind === 'deposit'
          ? `${e.contract_no} Kaution${e.ok ? ' zurück' : ''}`
          : e.kind === 'restReservation'
            ? `${e.contract_no || 'Restreservierung'}${e.ok ? ' reserviert' : ''}`
            : e.contract_no || e.kind;
  return `${mark} ${what}${e.checked ? ' (nachgeprüft)' : ''}${!e.ok && e.error ? ` – Fehler: ${e.error}` : ''}`;
}

/**
 * Erfolgstoast (§6.3 Schritt 9): „V-… gespeichert · € 110,00 kassiert · Kaution V-… zurück“ bzw. „… € 12,00 erstattet“,
 * behaltene Kautionen „Kaution V-… behalten – bleibt beim Kunden offen“.
 */
export function resultText({ contractNo = null, zuZahlen = 0, later = false, depositsBack = [], depositsKept = [] } = {}) {
  return [
    contractNo && `${contractNo} gespeichert`,
    !later && zuZahlen > EPS && `${fmtMoney(zuZahlen)} kassiert`,
    !later && zuZahlen < -EPS && `${fmtMoney(-zuZahlen)} erstattet`,
    ...depositsBack.map((no) => `Kaution ${no} zurück`),
    ...depositsKept.map((no) => `Kaution ${no} behalten – bleibt beim Kunden offen`)
  ]
    .filter(Boolean)
    .join(' · ') || 'Abgeschlossen';
}

/**
 * Erfolgstext in Teilen für die Ergebniszeile (neben „Wieder öffnen“ ist sie bei S knapp): Verleih-Nr. und Betrag bleiben
 * ganz, „gespeichert“ und weitere Angaben dürfen mit „…“ enden (Toast und title zeigen den vollen Text). null = ein Teil.
 */
export function resultParts(text) {
  const segs = String(text || '').split(' · ');
  const m = /^(\S+) gespeichert$/.exec(segs[0]);
  if (!m) return null;
  return [m[1], { cut: ' gespeichert' }, ...(segs[1] ? [` · ${segs[1]}`] : []), ...(segs.length > 2 ? [{ cut: ` · ${segs.slice(2).join(' · ')}` }] : [])];
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* §6.3 Restreservierung und Netzfehler-Nachprüfung                                                                  */
/* ---------------------------------------------------------------------------------------------------------------- */

/** nicht abgeholte Reservierungsplätze (wanted) als Liste „Lena – Ski Kinder“ (Rückfrage „Reservierung nicht vollständig abgeholt“) */
export function openWantedList(persons, nameOf = (p, i) => p.name || `Person ${i + 1}`) {
  return (persons || []).flatMap((p, i) => (p.wanted || []).map((w) => `${nameOf(p, i)} – ${w.category_name || 'Kategorie'}`));
}

/**
 * Body der Restreservierung (§6.3): ein Platz je nicht abgeholtem Stück, Zeitraum der übernommenen Reservierung, ohne
 * Anzahlung (die bleibt beim Vertrag). reservation: übernommene Reservierung (s.reservation), contractNo: neuer Vertrag.
 */
export function restReservationBody({ customerId, reservation, persons, contractNo }) {
  const lines = (persons || []).flatMap((p, i) =>
    (p.wanted || []).map((w) => ({
      category_id: w.category_id,
      person_name: p.name || `Person ${i + 1}`,
      height_cm: p.height_cm || null,
      weight_kg: p.weight_kg || null,
      shoe_size: p.shoe_size || null,
      skier_type: p.skier_type || null,
      quantity: 1
    }))
  );
  return {
    customer_id: customerId,
    start_at: reservation.start_at,
    end_at: reservation.end_at,
    status: 'confirmed',
    source: 'Laden',
    prepaid: 0,
    notes: `Rest aus ${reservation.reservation_no}${contractNo ? ` (abgeholt mit ${contractNo})` : ''}`,
    lines
  };
}

const minuteOf = (v) => String(v ?? '').replace('T', ' ').slice(0, 16);

/**
 * Netzfehler bei POST /rentals (§6.3): Kandidat aus GET /rentals?filter=open&q=<Nachname> – gleicher Kunde, gleicher Beginn
 * (Minute), gleiche Anzahl Positionen, vorher nicht bekannt. Ergebnis: Id oder null (danach Barcodes per sameItems vergleichen).
 */
export function lostRentalCandidate(rows, { customerId, start, count, knownIds = [] }) {
  const known = new Set(knownIds);
  const hit = (rows || []).find((r) => r.customer_id === customerId && minuteOf(r.start_at) === minuteOf(start) && Number(r.items) === count && !known.has(r.id));
  return hit ? hit.id : null;
}

/** Positionen des gefundenen Vertrags = gesendete Artikel (Ids)? */
export function sameItems(rental, articleIds) {
  const a = (rental?.items || []).map((i) => i.article_id).sort((x, y) => x - y);
  const b = [...(articleIds || [])].sort((x, y) => x - y);
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/**
 * Netzfehler bei pay/deposit-return (§6.3): hat sich der Stand um den Betrag geändert, gilt der Schritt als gebucht.
 * step: { kind: 'pay'|'deposit', amount }, before: Vertrag vor dem Schritt, after: Vertrag nach Wiederverbindung.
 */
export function stepBooked(step, before, after) {
  if (!before || !after) return false;
  if (step.kind === 'pay') return Math.abs(round2((Number(after.paid) || 0) - (Number(before.paid) || 0)) - step.amount) <= EPS;
  if (step.kind === 'deposit') return !before.deposit_returned && !!after.deposit_returned;
  return false;
}

/* ---------------------------------------------------------------------------------------------------------------- */
/* §7.5 Plan neu bauen, während der Dialog offen ist (Live-Änderung, „Erlassen“)                                    */
/* ---------------------------------------------------------------------------------------------------------------- */

/**
 * Ids der Altvertrags- und Kautionszeilen, deren Betrag sich zwischen zwei Plänen geändert hat oder die neu dazukamen /
 * wegfielen (Zeile „geändert – neu geladen“, Knopf kurz gesperrt). Neuer Verleih zählt als Id 'new'.
 */
export function changedRows(prev, next) {
  const out = new Set();
  const map = (p) => {
    const m = new Map();
    for (const o of p?.old || []) m.set(`o${o.id}`, `${o.balance}|${o.late}|${o.damage}`);
    for (const d of p?.deposits || []) m.set(`d${d.id}`, `${d.amount}|${d.type}|${d.balance}`);
    if (p?.newRental) m.set('new', `${p.newRental.toPay}|${p.newRental.total}|${p.newRental.count}`);
    return m;
  };
  const a = map(prev);
  const b = map(next);
  for (const k of new Set([...a.keys(), ...b.keys()])) if (a.get(k) !== b.get(k)) out.add(k === 'new' ? 'new' : Number(k.slice(1)));
  return out;
}

/**
 * Auswahl auf einen neu gebauten Plan übertragen: Zahlart, Gegeben, Druck, eigene Kaution-Umschalter und abgewählte
 * Altzeilen bleiben; neue Altzeilen sind dabei (Vorgabe), weggefallene verschwinden. „Jetzt bezahlt“ bleibt nur, solange
 * der neue Verleih denselben Betrag hat. Laufkunde: Zahlart fällt auf Karte zurück, wenn sie nicht erlaubt ist.
 */
export function carrySelection(prevPlan, sel, plan) {
  const old = Object.fromEntries(plan.old.map((o) => [o.id, sel.old?.[o.id] ?? true]));
  const keepIds = new Set(plan.deposits.map((d) => d.id));
  const deposits = Object.fromEntries(Object.entries(sel.deposits || {}).filter(([id]) => keepIds.has(Number(id))));
  const depTouched = Object.fromEntries(Object.entries(sel.depTouched || {}).filter(([id]) => keepIds.has(Number(id))));
  const sameNew = !!plan.newRental && !!prevPlan?.newRental && Math.abs(plan.newRental.toPay - prevPlan.newRental.toPay) <= EPS;
  const allowed = plan.walkin ? WALKIN_METHODS : [...STORED_METHODS, LATER];
  return resolveSelection(plan, {
    ...sel,
    method: allowed.includes(sel.method) ? sel.method : 'karte',
    old,
    deposits,
    depTouched,
    payNew: sameNew ? sel.payNew : null,
    printContract: plan.newRental ? sel.printContract : false
  });
}

/**
 * Hinweis im Fuß des Kassieren-Panels (DESIGN §2.12): was gedruckt wird – „Druckt Verleihschein und 2 Zahlungsbelege“.
 * Ohne Druck bei „Später“: „Nichts wird kassiert …“ – mit neuer Bar-Kaution aber „Nur Kaution € x bar …“ (die bucht der
 * Server immer bar in die Kasse).
 */
export function printHint(plan, sel) {
  const later = sel.method === LATER;
  const paid = later ? 0 : plan.old.filter((o) => sel.old?.[o.id]).length;
  const parts = [
    plan.newRental && sel.printContract && 'Verleihschein',
    sel.printInvoice && (plan.newRental || paid) && 'Rechnung',
    paid && (paid === 1 ? '1 Zahlungsbeleg' : `${paid} Zahlungsbelege`)
  ].filter(Boolean);
  if (!parts.length) {
    if (!later) return 'Kein Druck';
    const dep = plan.newRental?.deposit;
    if (dep?.type === 'bar' && dep.amount > EPS) return `Nur Kaution ${fmtMoney(dep.amount)} bar – Verleihbetrag bleibt offen`;
    return 'Nichts wird kassiert – Beträge bleiben am Verleih offen';
  }
  return `Druckt ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} und ${parts.at(-1)}` : parts[0]}`;
}
