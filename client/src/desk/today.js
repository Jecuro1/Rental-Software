/**
 * Einträge der Heute-Liste im Leerzustand (SPEC §9, DESIGN §2.16) – reine Funktion, mit node --test geprüft (client/test/today.test.js).
 */
import { customerName } from '../lib/format.js';
import { toDate, isoDay } from '../lib/when.js';
import { pendingSummaryText } from './contracts.js';

const OPEN_RES = ['open', 'confirmed'];

/**
 * Einträge der Heute-Liste (rein): drafts (useDrafts), resv (/reservations bis morgen), open (/rentals?filter=open).
 * Ergebnis [{ key, type: 'draft'|'pickup'|'return', late, at, … }] in SPEC-Reihenfolge. Entwürfe mit offenem Geld aus
 * Rückgaben (§7.2) tragen owed = „Rückgabe offen: € x · Kaution € y“. persons = Zahl der Personen (Entwurf, Verleih);
 * Abholungen haben keine (die Reservierungsliste des Servers liefert nur Menge und Kurzinhalt).
 * Spalte „Offen“: open = Saldo der Rückgabe (offen), prepaid = Anzahlung der Abholung (schon bezahlt, leise angezeigt).
 */
export function todayEntries({ drafts = [], resv = [], open = [], now = new Date() }) {
  const today = isoDay(now);
  const out = [];
  for (const d of drafts) {
    out.push({ key: `d${d.id}`, type: 'draft', at: new Date(d.at), name: d.name, ref: d.reservation_no || '', what: `${d.items} Artikel`, persons: d.persons, id: d.id, owed: pendingSummaryText(d.pending) });
  }
  const picks = [];
  for (const r of resv) {
    if (r.start_at.slice(0, 10) > today || !OPEN_RES.includes(r.status)) continue;
    const at = toDate(r.start_at);
    picks.push({ key: `s${r.id}`, type: 'pickup', late: at < now, at, name: customerName(r), ref: r.reservation_no, what: r.summary || `${r.qty} Artikel`, phone: r.phone, id: r.id, prepaid: r.prepaid });
  }
  picks.sort((a, b) => b.late - a.late || a.at - b.at);
  const rets = [];
  for (const r of open) {
    if (r.end_at.slice(0, 10) > today) continue;
    const at = toDate(r.end_at);
    const bal = Math.round((r.total - r.paid) * 100) / 100;
    rets.push({ key: `r${r.id}`, type: 'return', late: at < now, at, name: customerName(r), ref: r.contract_no, what: r.items_out < r.items ? `${r.items_out} von ${r.items} Geräten offen` : `${r.items_out} ${r.items_out === 1 ? 'Gerät' : 'Geräte'} offen`, phone: r.phone, id: r.id, open: bal, persons: r.persons });
  }
  rets.sort((a, b) => b.late - a.late || a.at - b.at || a.ref.localeCompare(b.ref));
  return [...out, ...picks, ...rets];
}
