/**
 * Scan-Router des Hauptbildschirms (Theke im EasyRent-Aufbau) als reine Funktionen – SPEC §4.2/§4.3/§4.8.
 * Ein Scanfeld für alles: Kundennummer, Vertragsnummer, Reservierungsnummer, Artikel, sonst Textsuche.
 * Hier wird nur ENTSCHIEDEN, was ein Code bedeutet; Abfragen und Buchungen macht der Aufrufer (desk/useScanQueue,
 * desk/useOpenDevices). Kein React, kein DOM – prüfbar mit `node --test` (client/test/scanRouter.test.js).
 * Darf nur lib/format.js und die reinen Geschwister-Module importieren.
 */
import { STATUS } from '../lib/format.js';

const toDate = (s) => (s instanceof Date ? s : new Date(String(s).replace(' ', 'T')));

/** Nummernformate des Servers (nextNumber): K-2026-000012, V-2026-000123, R-2026-000003 */
export const CODE_RX = {
  customer: /^K-\d{4}-\d{6}$/i,
  contract: /^V-\d{4}-\d{6}$/i,
  reservation: /^R-\d{4}-\d{6}$/i
};

/** sieht aus wie ein Barcode (mindestens eine Ziffer, kein Leerzeichen) – gleiche Regel wie UniSearch */
export const looksLikeCode = (t) => /\d/.test(t) && !/\s/.test(t);

/**
 * Was ist das für ein Code? (§4.2) – Reihenfolge R1 Kunde, R2 Vertrag, R3 Reservierung, R4 Artikel, R5 Text.
 * Nummern kommen groß geschrieben zurück (Vergleich exakt gegen customer_no / contract_no / reservation_no).
 * Ein Artikel, den der Server nicht kennt (404), geht beim Aufrufer weiter an R5 (Textsuche).
 */
export function classify(raw) {
  const code = String(raw ?? '').trim();
  if (!code) return { kind: 'empty', code };
  if (CODE_RX.customer.test(code)) return { kind: 'customer', code: code.toUpperCase() };
  if (CODE_RX.contract.test(code)) return { kind: 'contract', code: code.toUpperCase() };
  if (CODE_RX.reservation.test(code)) return { kind: 'reservation', code: code.toUpperCase() };
  if (looksLikeCode(code)) return { kind: 'article', code };
  return { kind: 'text', code };
}

/** genau dieser Treffer aus einer LIKE-Suche (die Suche liefert Teiltreffer, z. B. Telefonnummern) – sonst null */
const exact = (field) => (list, code) => (list || []).find((x) => String(x?.[field] || '').toUpperCase() === String(code || '').toUpperCase()) || null;
export const exactCustomer = exact('customer_no');
export const exactContract = exact('contract_no');
export const exactReservation = exact('reservation_no');

/** 15 Minuten: so lange gilt eine Position als „eben erst ausgegeben“ */
export const JUST_ISSUED_MS = 15 * 60000;

/**
 * Eben erst ausgegeben (§4.3)? Die Position wurde vor < 15 min angelegt UND der Vertrag beginnt jetzt (± 15 min).
 * Die zweite Bedingung braucht es, weil der Server issued_at immer auf die Anlagezeit setzt – auch bei nachgetragenen
 * Verträgen mit Beginn in der Vergangenheit und bei später getauschten/angehängten Positionen; die fragen nicht.
 */
export function justIssued(item, rental, now = new Date()) {
  if (!item?.issued_at || !rental?.start_at) return false;
  const t = now instanceof Date ? now : toDate(now);
  return t - toDate(item.issued_at) < JUST_ISSUED_MS && Math.abs(t - toDate(rental.start_at)) < JUST_ISSUED_MS;
}

/** Zustand eines Artikels, der nicht verliehen werden kann (Fall g) – deutsch, klein */
export const NOT_RENTABLE = { service: 'Werkstatt', defect: 'defekt', reserved: 'reserviert', retired: 'ausgeschieden', sold: 'verkauft', rented: 'verliehen' };
export const statusText = (st) => NOT_RENTABLE[st] || (STATUS[st]?.[0] || st || 'unbekannt').toLowerCase();

const listOf = (c) => (c instanceof Map ? [...c.values()] : Array.isArray(c) ? c : Object.values(c || {}));
const hasId = (c, id) => (c instanceof Map ? c.has(id) : listOf(c).some((r) => r?.id === id));
const getId = (c, id) => (c instanceof Map ? c.get(id) : listOf(c).find((r) => r?.id === id)) || null;
const isToday = (at, now) => toDate(at).toDateString() === (now instanceof Date ? now : toDate(now)).toDateString();

/**
 * Rasterzeile „zurück“ für diesen Artikel (Fall e): in diesem Vorgang zurückgebucht (returnedNow) oder heute zurück in
 * einem angezeigten Vertrag. Ergebnis { rentalId, item } (jüngste Rückgabe) oder null.
 */
export function recentReturn(articleId, contracts, returnedNow, now = new Date()) {
  let best = null;
  for (const r of listOf(contracts)) {
    for (const it of r?.items || []) {
      if (it.article_id !== articleId || !it.returned_at) continue;
      const mine = returnedNow instanceof Map ? returnedNow.has(it.id) : false;
      if (!mine && !isToday(it.returned_at, now)) continue;
      if (!best || toDate(it.returned_at) > toDate(best.item.returned_at)) best = { rentalId: r.id, item: it };
    }
  }
  return best;
}

/**
 * Was passiert mit einem gescannten Artikel (§4.3, Fälle a–h)?
 * a: Antwort von GET /articles/barcode/:code (frisch – nie der Index); null/undefined = unbekannt (404 → R5).
 * ctx:
 *   customerId  geladener Kunde C (oder null)
 *   walkin      Laufkunde geladen (§1.7: nur in diesem Vorgang berührte Verträge zählen als „eigene“)
 *   dirty       Vorgang offen (§1.2, alle sechs Bedingungen) – nur ohne Kunde von Bedeutung (b oder c)
 *   isNew       Neukunde-Modus mit Bandeingaben (dann kein „<Name> übernehmen“ in Fall c)
 *   blocked     geladener Kunde ist gesperrt (Fall f → kein neuer Verleih)
 *   contracts   angezeigte Altverträge des Kunden (Map id → Vertrag, Array oder Objekt)
 *   rental      der Vertrag zu a.current.rental_id, falls schon geladen (aus contracts oder per GET /rentals/:id)
 *   index       openByBarcode (Map barcode → { rentalId, item }) – nur für Fall h (Raster zeigt „verliehen“)
 *   returnedNow Map itemId → { rentalId, late } der in diesem Vorgang zurückgebuchten Positionen
 *   now         Zeitpunkt (Date)
 * Ergebnis { case, … }:
 *   'text'       unbekannter Artikel → R5 (Textsuche)
 *   'needRental' Vertrag rentalId erst laden (GET /rentals/:id), dann erneut entscheiden (mit ctx.rental)
 *   'a'          eigener Kunde: sofort zurückbuchen (expectRental); reload = Vertrag fehlt noch in contracts;
 *                justIssued → erst Rückfrage „Eben erst ausgegeben“ (a′)
 *   'b'          leerer Schirm: Kunde des Vertrags laden (customerId), dann zurückbuchen; justIssued → b′ (Rückfrage)
 *   'c'          Vorgang ohne Kunde, aber offen: Rückfrage „Artikel gehört …“; adopt = Knopf „<Name> übernehmen …“ erlaubt
 *   'd'          Artikel eines anderen Kunden: Rückfrage (danger), nach Buchung foreignTouched
 *   'e'          eben zurückgekommen: nicht automatisch neu verleihen, Hinweis mit „Neu verleihen“ (→ f)
 *   'f'          frei → neue Position (addArticle); blocked → Hinweis statt Hinzufügen
 *   'g'          nicht verleihbar (status, statusText)
 *   'h'          Raster zeigt „verliehen“, Server sagt schon zurück: Vertrag rentalId neu laden, Hinweis
 * Jedes Ergebnis mit Buchungsbezug trägt rentalId, itemId und (falls bekannt) item.
 */
export function decideArticle(a, ctx = {}) {
  if (!a) return { case: 'text' };
  const now = ctx.now || new Date();
  const C = ctx.customerId ?? null;
  const cur = a.current;
  if (cur) {
    const rentalId = cur.rental_id;
    const inContracts = hasId(ctx.contracts, rentalId);
    const rental = (ctx.rental?.id === rentalId ? ctx.rental : null) || getId(ctx.contracts, rentalId);
    if (!rental) return { case: 'needRental', rentalId };
    const item = (rental.items || []).find((i) => i.id === cur.item_id) || null;
    const base = { rentalId, itemId: cur.item_id, item, rental, justIssued: justIssued(item, rental, now) };
    if (C == null) {
      if (!ctx.dirty) return { case: 'b', ...base, customerId: rental.customer_id };
      return { case: 'c', ...base, customerId: rental.customer_id, adopt: !ctx.isNew };
    }
    const own = inContracts || (!ctx.walkin && rental.customer_id === C);
    if (own) return { case: 'a', ...base, reload: !inContracts };
    return { case: 'd', ...base, customerId: rental.customer_id };
  }
  // kein offener Verleih beim Server – zeigt das Raster ihn noch als „verliehen“, war ein anderer Platz schneller
  const hit = ctx.index instanceof Map ? ctx.index.get(a.barcode) : null;
  if (hit) return { case: 'h', rentalId: hit.rentalId, itemId: hit.item?.id, item: hit.item };
  if (a.status === 'available') {
    const back = recentReturn(a.id, ctx.contracts, ctx.returnedNow, now);
    if (back) return { case: 'e', rentalId: back.rentalId, itemId: back.item.id, item: back.item, returnedAt: back.item.returned_at };
    return ctx.blocked ? { case: 'f', blocked: true } : { case: 'f' };
  }
  return { case: 'g', status: a.status, statusText: statusText(a.status) };
}

/** Fälle mit Zurückbuchen (Schadensmodus wirkt nur auf a/b, §4.2) */
export const RETURN_CASES = ['a', 'b'];

/**
 * Tauschmodus (§4.8): swap = { item } (alte Position gewählt – der Scan ist der NEUE Artikel) oder { item: null }
 * (Werkzeug ohne Auswahl – der Scan ist die ALTE, offene Position dieses Kunden).
 * ctx: { customerId, walkin, contracts, rental (zu a.current.rental_id), draftIds (Set der Artikel-Ids im Entwurf) }.
 * Ergebnis:
 *   { ok: 'swap', item, rentalId, otherCategory }  neuer Artikel passt → POST /rentals/:rentalId/swap {item_id, barcode}
 *   { ok: 'pick', item, rentalId }                 alte Position bestimmt → Modus wechselt auf { item }
 *   { case: 'needRental', rentalId }              erst Vertrag laden (nur bei { item: null })
 *   { error: 'unknown' | 'inDraft' | 'rented' | 'notAvailable' | 'notOwn', … }  Hinweis, Modus bleibt
 */
export function decideSwap(a, swap, ctx = {}) {
  if (!a) return { error: 'unknown' };
  if (swap?.item) {
    const old = swap.item;
    if (ctx.draftIds && (ctx.draftIds instanceof Set ? ctx.draftIds.has(a.id) : [].concat(ctx.draftIds).includes(a.id))) return { error: 'inDraft' };
    if (a.current) return { error: 'rented', current: a.current };
    if (a.status !== 'available') return { error: 'notAvailable', status: a.status, statusText: statusText(a.status) };
    return { ok: 'swap', item: old, rentalId: old.rental_id, otherCategory: a.category_id !== old.category_id };
  }
  const cur = a.current;
  if (!cur) return { error: 'notOwn' };
  const inContracts = hasId(ctx.contracts, cur.rental_id);
  const rental = (ctx.rental?.id === cur.rental_id ? ctx.rental : null) || getId(ctx.contracts, cur.rental_id);
  if (!rental) return { case: 'needRental', rentalId: cur.rental_id };
  const own = ctx.customerId != null && (inContracts || (!ctx.walkin && rental.customer_id === ctx.customerId));
  const item = (rental.items || []).find((i) => i.id === cur.item_id && !i.returned_at);
  if (!own || !item) return { error: 'notOwn' };
  return { ok: 'pick', item, rentalId: rental.id };
}

/**
 * Zeilenaktion „Zurück“/„Zurück mit Schaden“ (§4.3): gebucht wird nur, wenn der Server die Position noch beim selben
 * Vertrag sieht (a.current.rental_id === Zeile). Sonst entscheidet der Scan-Fall neu – nie aus dem Zeilenkontext buchen.
 */
export const rowStillOpen = (a, rentalId) => !!a?.current && a.current.rental_id === rentalId;
