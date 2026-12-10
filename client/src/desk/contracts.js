/**
 * Altverträge eines Kunden auf dem Hauptbildschirm als reine Funktionen – SPEC §3.1/§3.2/§4.4/§5.1.
 * Welche Verträge geladen und angezeigt werden, Index der offenen Geräte, offenes Geld aus Rückgaben („pending“) und
 * die Texte dazu. Kein React, kein DOM – prüfbar mit `node --test` (client/test/contracts.test.js).
 */
import { fmtMoney, customerName, round2, toDateInput, addDays } from '../lib/format.js';
import { hasDeposit, depositType, leaveParts } from '../components/rental/leftOpen.js';

export { hasDeposit };

const toDate = (s) => (s instanceof Date ? s : new Date(String(s).replace(' ', 'T')));
/** Map, Array oder Objekt → Liste der Verträge */
export const listOf = (c) => (c instanceof Map ? [...c.values()] : Array.isArray(c) ? c : Object.values(c || {}));
const inSet = (s, id) => (s instanceof Set || s instanceof Map ? s.has(id) : Array.isArray(s) ? s.includes(id) : false);

export const OPEN = ['active', 'partial'];
export const isOpen = (r) => !!r && OPEN.includes(r.status);
/** Positionen ohne Rückgabe */
export const openItems = (r) => (r?.items || []).filter((i) => !i.returned_at);
/** alles zurück (auch eingetauschte alte Positionen zählen als zurück) */
export const allBack = (r) => !!r && (r.items || []).every((i) => i.returned_at);
/** Kaution hinterlegt und noch nicht zurück (auch Ausweis ohne Betrag) */
export const depositOpen = (r) => hasDeposit(r) && !r.deposit_returned;
/** Saldo des Vertrags (signiert, < 0 = Guthaben) – wie der Server: round2(total − paid) */
export const balanceOf = (r) => (r?.balance != null ? Number(r.balance) : round2(Number(r?.total || 0) - Number(r?.paid || 0)));

/** Tage, die ein geschlossener Vertrag ohne Kautionsbetrag als Kandidat gilt (Ausweis/Kreditkarte, §5.1) */
export const DEPOSIT_WINDOW_DAYS = 60;

/**
 * Kandidaten aus der Vertragsliste (§5.1 Schritt 2): lists = { open, unpaid, closed } (Antworten von GET /rentals mit
 * filter=open|unpaid|closed und q = Nachname – eine Obermenge, deshalb hier auf customer_id gefiltert).
 * Geschlossene nur mit Guthaben, offener Bar-Kaution oder (ohne Betrag) möglicher Ausweis-/Kreditkarten-Kaution der letzten
 * 60 Tage – die Liste liefert kein deposit_type, erst GET /rentals/:id entscheidet. Ergebnis: Ids ohne Doppel.
 */
export function candidateIds(lists, customerId, now = new Date()) {
  const ids = new Set();
  const mine = (rows) => (rows || []).filter((r) => r.customer_id === customerId);
  for (const r of mine(lists?.open)) if (isOpen(r)) ids.add(r.id);
  for (const r of mine(lists?.unpaid)) if (r.status !== 'cancelled') ids.add(r.id);
  const since = toDateInput(addDays(now, -DEPOSIT_WINDOW_DAYS));
  for (const r of mine(lists?.closed)) {
    const credit = Number(r.total || 0) - Number(r.paid || 0) < -0.009;
    const cash = !r.deposit_returned && Number(r.deposit) > 0;
    const maybeId = !r.deposit_returned && !(Number(r.deposit) > 0) && String(r.end_at || '').slice(0, 10) >= since;
    if (credit || cash || maybeId) ids.add(r.id);
  }
  return [...ids];
}

/**
 * Wird ein geladener Vertrag angezeigt (§3.2)? 'full' = Kopf + alle Positionen, 'head' = nur Kopfzeile, null = verwerfen.
 * opts: { touched, pinned (Set/Array der Ids), walkin }.
 * - offen (active/partial): immer voll (Laufkunde: nur berührte/angeheftete)
 * - geschlossen: berührt/angeheftet → voll; sonst nur mit Saldo ≠ 0 oder offener Kaution → Kopfzeile
 * - storniert: nur angeheftet
 */
export function showContract(r, opts = {}) {
  if (!r) return null;
  const marked = inSet(opts.touched, r.id) || inSet(opts.pinned, r.id);
  if (opts.walkin) return marked ? 'full' : null;
  if (r.status === 'cancelled') return inSet(opts.pinned, r.id) ? 'full' : null;
  if (isOpen(r) || marked) return 'full';
  if (Math.abs(balanceOf(r)) > 0.009 || depositOpen(r)) return 'head';
  return null;
}

/** angezeigte Verträge nach Ende aufsteigend (Überfällige zuerst), bei gleichem Ende nach Nummer */
export const contractOrder = (list) =>
  [...listOf(list)].sort((a, b) => toDate(a.end_at) - toDate(b.end_at) || String(a.contract_no).localeCompare(String(b.contract_no)));

/**
 * Index der offenen Geräte (§5.1 Schritt 4): barcode → { rentalId, item } über alle Positionen ohne Rückgabe offener
 * Verträge. Nur für Anzeige, Auswahl und Hervorheben – nie Grundlage einer Buchung (die fragt immer den Server).
 */
export function openIndex(contracts) {
  const m = new Map();
  for (const r of listOf(contracts)) {
    if (!isOpen(r)) continue;
    for (const it of openItems(r)) if (it.barcode) m.set(it.barcode, { rentalId: r.id, item: it });
  }
  return m;
}

/**
 * Offenes Geld aus einer Rückgabe (§4.4 Punkt 1, wie Returns „pending“): alles zurück und noch Saldo, Guthaben oder Kaution.
 * Teilrückgaben fragen nie.
 */
export const isPending = (r) =>
  !!r && allBack(r) && (balanceOf(r) > 0.009 || (balanceOf(r) < -0.009 && r.status !== 'cancelled') || depositOpen(r));

/**
 * Verträge, die vor dem Verlassen/Wechseln eine Rückfrage auslösen: berührte eigene (touched, aus contracts) und fremde
 * (foreignTouched: Map id → Vertrag), jeweils nur „pending“. skipCustomerId: Wechselziel – dessen fremde Verträge
 * fragen nicht (sie gehen in den neuen Vorgang über, §4.4).
 */
export function pendingList({ contracts, touched, foreignTouched, skipCustomerId } = {}) {
  const out = [];
  const byId = contracts instanceof Map ? contracts : new Map(listOf(contracts).map((r) => [r.id, r]));
  for (const id of touched || []) {
    const r = byId.get(id);
    if (isPending(r)) out.push(r);
  }
  for (const r of listOf(foreignTouched)) if (isPending(r) && r.customer_id !== skipCustomerId) out.push(r);
  return out;
}

/**
 * Kurzfassung des offenen Geldes für den geparkten Entwurf (§7.2, „Betrag aus dem Stand beim Parken“): list = pendingList(…).
 * { due: Summe offener Salden, credit: Guthaben, deposit: Bar-Kautionen, doc?: „Ausweis hinterlegt“ } – null, wenn nichts offen.
 */
export function pendingSummary(list) {
  if (!list?.length) return null;
  let due = 0;
  let credit = 0;
  let deposit = 0;
  let doc = null;
  for (const r of list) {
    const b = balanceOf(r);
    if (b > 0.009) due += b;
    else if (b < -0.009 && r.status !== 'cancelled') credit -= b;
    if (!depositOpen(r)) continue;
    if (Number(r.deposit) > 0) deposit += Number(r.deposit);
    else doc ??= depositShort(r);
  }
  const p = { due: round2(due), credit: round2(credit), deposit: round2(deposit) };
  if (doc) p.doc = doc;
  return p.due > 0 || p.credit > 0 || p.deposit > 0 || p.doc ? p : null;
}

/** Zusatz der Zeile „In Arbeit“: „Rückgabe offen: € 18,00 · Kaution € 50,50“ – jeder Teil nur, wenn er nicht 0 ist */
export function pendingSummaryText(p) {
  if (!p) return '';
  const parts = [
    p.due > 0.009 && fmtMoney(p.due),
    p.credit > 0.009 && `Guthaben ${fmtMoney(p.credit)}`,
    p.deposit > 0.009 && `Kaution ${fmtMoney(p.deposit)}`,
    p.doc
  ].filter(Boolean);
  return parts.length ? `Rückgabe offen: ${parts.join(' · ')}` : '';
}

/** Name des Kunden eines Vertrags (aus loadRental: r.customer, sonst Listenfelder) */
export const ownerName = (r) => customerName(r?.customer || r) || 'Kunde';

/** eine Zeile der Rückfrage „Vertrag noch nicht erledigt“: „V-… (Max Müller): Noch € 18,00 offen · Kaution € 100,00 bar zurückgeben“ */
export const pendingLine = (r) => `${r.contract_no} (${ownerName(r)}): ${leaveParts(r).join(' · ')}`;

/**
 * Rückfrage vor dem Verlassen/Wechseln (gleicher Aufbau wie Returns leaveConfirm, eine Zeile je Vertrag). lines: die Zeilen
 * einzeln (der Aufrufer setzt sie bei mehreren Verträgen als Liste), message: alles als ein Text.
 */
export const pendingConfirm = (list) => ({
  title: list.length === 1 ? 'Verleih noch nicht erledigt' : 'Verleihe noch nicht erledigt',
  lines: list.map(pendingLine),
  message: `${list.map(pendingLine).join(' · ')} – trotzdem weiter?`,
  ok: 'Trotzdem weiter',
  cancel: 'Zurück',
  focusCancel: true
});

/** Warnhinweis nach „Trotzdem weiter“ (je Vertrag ein Toast) */
export const leftBehindText = (r) => `${r.contract_no} (${ownerName(r)}): ${leaveParts(r).join(' · ')} – unter Verleihe › Unbezahlt`;

/**
 * Übernommene Reservierungs-Anzahlung eines Verleihs (Druck: Rechnung, Zahlungsbeleg). Bei der Übernahme rechnet der Server
 * die Anzahlung in `paid` ein; die Zahlung selbst steht unter der Reservierung (ref_type 'reservation') und fehlt in
 * `r.payments`. paid − Σ Verleih-Zahlungen = Anzahlung, damit Summe − Anzahlung − Zahlungen auf dem Papier den Saldo ergibt.
 */
export const prepaidOf = (r) =>
  round2((Number(r?.paid) || 0) - (r?.payments || []).filter((p) => p.ref_type === 'rental').reduce((t, p) => t + (Number(p.amount) || 0), 0));

/** Kaution kurz: „Kaution € 100,00 bar“ / „Ausweis hinterlegt“ */
export const depositShort = (r) =>
  Number(r.deposit) > 0 ? `Kaution ${fmtMoney(r.deposit)}${r.deposit_type ? ` ${depositType(r).toLowerCase()}` : ''}` : `${depositType(r) || 'Kaution'} hinterlegt`;

/** Zeile der gelben Leiste für fremde Verträge (§3.1): „V-… · Max Müller · € 18,00 offen · Kaution € 100,00 bar“ */
export function foreignLine(r) {
  const b = balanceOf(r);
  return [
    r.contract_no,
    ownerName(r),
    b > 0.009 ? `${fmtMoney(b)} offen` : b < -0.009 && r.status !== 'cancelled' ? `Guthaben ${fmtMoney(-b)}` : null,
    depositOpen(r) ? depositShort(r) : null
  ]
    .filter(Boolean)
    .join(' · ');
}

/** fremder Vertrag ist erledigt (Saldo 0, Kaution zurück) – verschwindet aus der gelben Leiste */
export const foreignDone = (r) => Math.abs(balanceOf(r)) <= 0.009 && !depositOpen(r);

/**
 * Live-Wiederverbindung (§7.5): nur der Übergang false → true lädt alles neu (nicht das erste Verbinden).
 * prev: vorheriger Wert (undefined = noch nie gesehen).
 */
export const reconnected = (prev, cur) => prev === false && cur === true;

/** Bezeichnung einer Position kurz: „Atomic Redster“, sonst die Kategorie („Ski Premium“) */
export const itemLabel = (i) => [i?.brand, i?.model].filter(Boolean).join(' ') || i?.category_name || '';

/**
 * Ergebniszeile in Teilen (DESIGN 1.4: Kennungen und Beträge werden nie gekürzt): Text = fester Teil, { cut: Text } =
 * darf bei Platzmangel mit „…“ enden (Artikelbezeichnung). partsText ergibt den vollen Satz (role=status, title).
 */
export const partsText = (parts) => (parts || []).map((x) => (typeof x === 'string' ? x : x?.cut || '')).join('').replace(/ {2,}/g, ' ');
/** „1025 Snowboard Burton Custom → Tom (neu)“: Barcode und Rest fest, Bezeichnung kürzbar */
export const articleParts = (barcode, label, tail) => [String(barcode || ''), ...(label ? [{ cut: ` ${label}` }] : []), tail].filter((x) => x !== '');

/** Ergebniszeile nach einer Rückgabe (§4.5) in Teilen: „↩ 1005“ · „ Ski Premium“ (kürzbar) · „ zurück · V-… (Verspätung € 96,00)“ */
export const returnParts = (it, r, late) =>
  articleParts(`↩ ${it?.barcode || ''}`, itemLabel(it), ` zurück · ${r?.contract_no || ''}${Number(late) > 0.009 ? ` (Verspätung ${fmtMoney(late)})` : ''}`);
/** Ergebniszeile nach einer Rückgabe (§4.5): „↩ 1005 Ski Premium zurück · V-… (Verspätung € 96,00)“ */
export const returnLine = (it, r, late) => partsText(returnParts(it, r, late));

/** Warnung, wenn der Server einen anderen Vertrag zurückgebucht hat als erwartet (Rennen, §4.5) */
export const mismatchText = (barcode, r, expectedNo) =>
  `ACHTUNG: ${barcode} wurde bei ${r.contract_no} (${ownerName(r)}) zurückgebucht, nicht bei ${expectedNo || 'dem erwarteten Verleih'} – bitte prüfen`;

/**
 * Hinweis nach Fall d (§4.3): „1001 gehörte zu Max Müller (V-…) – zurückgebucht. Dort offen: …“.
 * Sind dort noch Artikel draußen, wird die Kaution nur genannt („Kaution € 200,00 bar“ / „Ausweis hinterlegt“ wie in der
 * gelben Leiste) – „… bar zurückgeben“ / „… aushändigen“ erst, wenn alles zurück ist.
 */
export function foreignReturnText(barcode, r) {
  const n = openItems(r).length;
  // „Noch € x offen“ → „€ x“: das „offen“ steht schon im Vorsatz „Dort offen:“
  const money = leaveParts({ ...r, deposit_returned: true }).map((t) => t.replace(/^Noch (.+) offen$/, '$1'));
  const deposit = !depositOpen(r) ? [] : n ? [depositShort(r)] : leaveParts({ ...r, balance: 0 });
  const left = [...(n ? [`${n} Artikel`] : []), ...money, ...deposit];
  return `${barcode} gehörte zu ${ownerName(r)} (${r.contract_no}) – zurückgebucht.${left.length ? ` Dort offen: ${left.join(' · ')}` : ''}`;
}

/** Verträge mit diesem Kunden unter den fremden (Wechselziel übernimmt sie in touched + pinned, §4.4) */
export const foreignOf = (foreignTouched, customerId) => listOf(foreignTouched).filter((r) => r.customer_id === customerId).map((r) => r.id);
