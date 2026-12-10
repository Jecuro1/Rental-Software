/**
 * Überfällige Verleihe je Kunde ({ [customer_id]: Anzahl }) für das Etikett openRentalsTag in den Kundenauswahlen
 * (Nachname-Suche im Band, CustomerPicker). Die Kundenliste des Servers kennt nur „offen“ – die überfälligen kommen aus
 * /rentals?filter=overdue und werden ein paar Sekunden gemerkt, damit nicht jeder Tastendruck die Liste neu lädt.
 * Fehler → leeres Ergebnis (dann steht eben „n offen“ da).
 */
import { api } from './api.js';

const KEEP_MS = 10000;
let memo = { at: 0, p: null };

/** zählt die überfälligen Verleihe je Kunde (rein) */
export function countOverdue(rentals) {
  const by = {};
  const seen = new Set();
  for (const r of rentals || []) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    if (r.customer_id != null) by[r.customer_id] = (by[r.customer_id] || 0) + 1;
  }
  return by;
}

export function overdueByCustomer() {
  const now = Date.now();
  if (!memo.p || now - memo.at > KEEP_MS) {
    memo = { at: now, p: api.get('/rentals', { filter: 'overdue', limit: 2000 }).then(countOverdue, () => ({})) };
  }
  return memo.p;
}
