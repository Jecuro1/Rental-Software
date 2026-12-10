/**
 * Geld eines Verleih-Entwurfs als reine Funktionen – herausgelöst aus pages/NewRental.jsx, Rechnung 1:1.
 * Darf nur lib/format.js, lib/din.js und die Geschwister-Module importieren (prüfbar mit `node --test`, client/test).
 */
import { parseNum, parsePct, numOrEmpty, round2, DATE_HINT } from '../format.js';
import { dinOf } from './model.js';

/** Umsatzart-Rabatt auf einen Listenpreis: pct 0 / leer / unlesbar / über 100 → Listenpreis unverändert */
export function catPrice(list, pct) {
  const p = parsePct(pct ?? '');
  if (!Number.isFinite(p) || p <= 0 || p > 100) return list;
  return round2(list * (1 - p / 100));
}

/** Prozent eines Umsatzart-Rabatts, wenn er wirkt (sonst 0) */
const catPct = (catDiscount, catId) => {
  const p = parsePct(catDiscount?.[catId] ?? '');
  return Number.isFinite(p) && p > 0 && p <= 100 ? p : 0;
};

/**
 * Alle Beträge des Entwurfs – genau wie der Server rechnet (pricing.js recalcRental, rentals.js applyInsurance): Preise und
 * Teilbeträge einzeln auf Cent, Bruchschutz vom Betrag mit UNGERUNDETEM Rabatt – sonst kassiert die Theke 1 Cent mehr oder
 * weniger als im Vertrag steht.
 * prices: { [category_id]: Listenpreis } aus /quote; catDiscount (optional): { [category_id]: Prozent } Rabatt pro Umsatzart.
 */
export function rentalTotals({ persons, prices = {}, discount, insurance, insurancePercent, reservation, pay, deposit, categories, catDiscount }) {
  const items = persons.flatMap((p) => p.items);
  const listOf = (it) => prices[it.category_id] ?? 0;
  const priceOf = (it) =>
    it.price_override != null && it.price_override !== '' ? Number(it.price_override) : catDiscount ? catPrice(listOf(it), catDiscount[it.category_id]) : listOf(it);
  // Rabatt nur 0–100 %: sonst sperren (ein Tippfehler 15 → 150 ergäbe einen negativen Vertrag) und mit 0 % rechnen.
  // Komma erlaubt („7,5“); Unlesbares ist NaN und sperrt ebenfalls (nie still 0 %)
  const discNum = parsePct(discount);
  const badDiscount = !Number.isFinite(discNum) || discNum < 0 || discNum > 100;
  const pct = badDiscount ? 0 : discNum;
  const itemSum = items.reduce((t, it) => t + round2(priceOf(it)), 0);
  const subtotal = round2(itemSum);
  const discountAmt = round2((subtotal * pct) / 100);
  const insuranceFee = insurance ? round2(((itemSum - (itemSum * pct) / 100) * Number(insurancePercent || 0)) / 100) : 0;
  const total = round2(subtotal - discountAmt + insuranceFee);
  const prepaid = reservation?.prepaid || 0;
  const toPay = Math.max(0, round2(total - prepaid));
  const payAmount = pay.method === 'later' ? 0 : pay.amount == null ? toPay : parseNum(pay.amount);
  // mehr eingetragen als zu zahlen → würde als Guthaben gebucht (Rückgabe bietet dann „erstatten“ an)
  const over = pay.method === 'later' ? 0 : round2(payAmount - toPay);
  // Bargeld: Miete (bei Zahlart Bar) und eine Bar-Kaution werden zusammen kassiert – das Rückgeld rechnet beides
  const cashDeposit = deposit.type === 'bar' ? parseNum(deposit.amount) : 0;
  const cashDue = round2((pay.method === 'bar' ? payAmount : 0) + cashDeposit);
  const showCash = pay.method === 'bar' || cashDeposit > 0;
  const change = showCash && pay.given !== '' && cashDue > 0 ? round2(parseNum(pay.given) - cashDue) : null;
  const depositNoType = parseNum(deposit.amount) > 0 && !deposit.type;
  // Kautionsvorschlag je ARTIKEL (nicht je Kategorie)
  const depositSuggestion = items.reduce((t, it) => t + (categories?.find((c) => c.id === it.category_id)?.deposit || 0), 0);
  return { items, listOf, priceOf, discNum, badDiscount, pct, itemSum, subtotal, discountAmt, insuranceFee, total, prepaid, toPay, payAmount, over, cashDeposit, cashDue, showCash, change, depositNoType, depositSuggestion };
}

/** Sperrgrund, solange eine Quote aussteht oder eine Kategorie noch keinen Preis hat (sonst würde mit 0 € kassiert) */
export const PRICES_LOADING = 'Preise werden geladen …';

/**
 * EIN Grund für Knopf UND F9 – beide sperren gleich; '' = bereit.
 * pricesLoading (optional): Preise aus /quote noch nicht da – sperrt zuletzt (Eingabefehler werden zuerst genannt).
 */
export const blockReason = ({ customer, itemCount, dateBad, badPeriod, badDiscount, depositNoType, pricesLoading }) =>
  !customer ? 'Zuerst einen Kunden wählen' : !itemCount ? 'Noch keine Artikel' : dateBad ? DATE_HINT : badPeriod ? 'Rückgabe liegt vor der Ausgabe – Tage erhöhen' : badDiscount ? 'Rabatt nur 0–100 %' : depositNoType ? 'Kaution: Art wählen' : pricesLoading ? PRICES_LOADING : '';

/** gelb statt grau: Sperre wegen einer Eingabe (nicht wegen eines fehlenden Schritts) */
export const blockWarn = ({ customer, itemCount, dateBad, badPeriod, badDiscount }) => !!customer && itemCount > 0 && (badPeriod || dateBad || badDiscount);

/**
 * Body für POST /rentals aus Entwurf s und Beträgen t (rentalTotals) – exakt wie bisher in NewRental:
 * alle Personenfelder (...p), Name „Person n“ für Namenlose, Maße mit Komma als Zahl, Z-Wert und Code (dinOf),
 * Preis je Position nur bei Handpreis (bzw. wirkendem Umsatzart-Rabatt – der Server kennt nur Handpreise).
 */
export function rentalPayload(s, t) {
  const { customer, start, end, insurance, deposit, notes, reservation, pay, persons, catDiscount } = s;
  const sent = (it) => it.price_override ?? (catPct(catDiscount, it.category_id) ? t.priceOf(it) : undefined);
  return {
    customer_id: customer.id,
    start_at: start,
    end_at: end,
    discount_percent: t.pct,
    insurance,
    deposit: parseNum(deposit.amount),
    deposit_type: deposit.type || null,
    notes,
    reservation_id: reservation?.id,
    payment: t.payAmount > 0 ? { amount: t.payAmount, method: pay.method } : null,
    persons: persons.map((p, i) => {
      const d = dinOf(p);
      return { ...p, name: p.name || `Person ${i + 1}`, weight_kg: numOrEmpty(p.weight_kg), shoe_size: numOrEmpty(p.shoe_size), din: d.din, skier_code: d.code, items: p.items.map((it) => ({ article_id: it.id, price: sent(it) })) };
    })
  };
}

/**
 * Betrag centgenau nach Gewichten auf Zeilen verteilen (Verfahren des größten Rests): Σ Ergebnis = Betrag auf den Cent.
 * Für die Rasterspalten „Schutz“ und „Offen“ (anteilig je Zeile). Ohne Gewicht (alle 0) zu gleichen Teilen.
 */
export function spread(amount, weights) {
  const n = weights.length;
  if (!n) return [];
  const cents = Math.round((Number(amount) || 0) * 100);
  if (cents < 0) return spread(-amount, weights).map((v) => (v ? -v : 0));
  const w = weights.map((x) => Math.max(0, Number(x) || 0));
  const sum = w.reduce((t, x) => t + x, 0);
  const raw = sum > 0 ? w.map((x) => (cents * x) / sum) : w.map(() => cents / n);
  const out = raw.map(Math.floor);
  let rest = cents - out.reduce((t, x) => t + x, 0);
  const order = raw.map((r, i) => [r - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; rest > 0; k++, rest--) out[order[k % n][1]] += 1;
  return out.map((c) => c / 100);
}
