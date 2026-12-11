import { db } from './db.js';
import { localDate } from './util.js';

export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** Anzahl Miettage (angefangene Kalendertage, mind. 1) */
export function rentalDays(startAt, endAt) {
  const s = new Date(startAt);
  const e = new Date(endAt);
  const sd = Date.UTC(s.getFullYear(), s.getMonth(), s.getDate());
  const ed = Date.UTC(e.getFullYear(), e.getMonth(), e.getDate());
  return Math.max(1, Math.round((ed - sd) / 86400000) + 1);
}

/** Aktive Preisliste für ein Datum (Saisonpreise > Standard) */
export function activePriceList(date = new Date()) {
  const d = localDate(new Date(date));
  return (
    db
      .prepare(
        `SELECT * FROM price_lists WHERE active = 1 AND valid_from IS NOT NULL AND valid_to IS NOT NULL
         AND ? BETWEEN valid_from AND valid_to ORDER BY valid_from DESC LIMIT 1`
      )
      .get(d) || db.prepare('SELECT * FROM price_lists WHERE active = 1 AND is_default = 1 LIMIT 1').get()
  );
}

/** Preis einer Kategorie für n Tage */
export function priceFor(categoryId, days, date = new Date(), priceListId) {
  const pl = priceListId ? { id: priceListId } : activePriceList(date);
  if (!pl) return 0;
  const row = db.prepare('SELECT tiers, extra_day FROM prices WHERE price_list_id = ? AND category_id = ?').get(pl.id, categoryId);
  if (!row) return 0;
  const tiers = JSON.parse(row.tiers || '{}');
  if (tiers[days] != null) return round2(tiers[days]);
  const keys = Object.keys(tiers).map(Number).filter((k) => k <= days).sort((a, b) => a - b);
  if (!keys.length) return round2(row.extra_day * days);
  const maxK = keys[keys.length - 1];
  return round2(tiers[maxK] + (days - maxK) * row.extra_day);
}

/** Summen eines Vertrags neu berechnen */
export function recalcRental(rentalId) {
  const r = db.prepare('SELECT * FROM rentals WHERE id = ?').get(rentalId);
  if (!r) return;
  const items = db.prepare('SELECT price, damage_fee FROM rental_items WHERE rental_id = ?').all(rentalId);
  const subtotal = round2(items.reduce((s, i) => s + i.price, 0));
  const damage = round2(items.reduce((s, i) => s + i.damage_fee, 0));
  const discount = round2((subtotal * (r.discount_percent || 0)) / 100);
  const total = round2(subtotal - discount + r.insurance_fee + r.late_fee + damage);
  db.prepare('UPDATE rentals SET subtotal = ?, discount_amount = ?, damage_fee = ?, total = ? WHERE id = ?').run(
    subtotal,
    discount,
    damage,
    total,
    rentalId
  );
}

/** Preis nach Prozent-Rabatt einer Preisliste (z. B. Hausgast 20 %) */
export const groupPrice = (base, percent) => round2(base * (1 - (Number(percent) || 0) / 100));

/**
 * Passende Preisliste (Rabatt) einer Verleihgruppe: entweder ausdrücklich gewählt (rateListId) oder automatisch nach Alter.
 * Gilt nur, wenn die Liste der Gruppe zugeordnet, aktiv und am Datum gültig ist und die Gruppe keine Rabattsperre hat.
 * Bei mehreren passenden Listen gilt der höchste Rabatt.
 */
export function rateFor(categoryId, { rateListId, age, date = new Date() } = {}) {
  const cat = db.prepare('SELECT no_discount FROM categories WHERE id = ?').get(categoryId);
  if (!cat || cat.no_discount) return null;
  const d = localDate(new Date(date));
  const lists = db
    .prepare(
      `SELECT l.* FROM rate_lists l JOIN category_rate_lists x ON x.rate_list_id = l.id
       WHERE x.category_id = ? AND l.active = 1
         AND (l.date_from IS NULL OR l.date_from <= ?) AND (l.date_to IS NULL OR l.date_to >= ?)
       ORDER BY l.percent DESC`
    )
    .all(categoryId, d, d);
  const fitsAge = (l) => age != null && age !== '' && (l.age_from != null || l.age_to != null) &&
    (l.age_from == null || Number(age) >= l.age_from) && (l.age_to == null || Number(age) <= l.age_to);
  if (rateListId != null && rateListId !== '') return lists.find((l) => l.id === Number(rateListId)) || null;
  return lists.find(fitsAge) || null;
}

/**
 * Automatik der Verleihgruppe nach einer Rückgabe:
 * - Service-Sperre, sobald seit dem letzten Service X Verleihe zusammengekommen sind
 * - Herabstufung in eine andere Gruppe nach X Verleihtagen insgesamt
 */
export function applyGroupAutomation(articleId) {
  const a = db
    .prepare(
      `SELECT a.id, a.rental_days, a.last_service_at, c.service_after_rentals, c.downgrade_after_days, c.downgrade_to_id
       FROM articles a JOIN categories c ON c.id = a.category_id WHERE a.id = ?`
    )
    .get(articleId);
  if (!a) return {};
  const out = {};
  if (a.service_after_rentals > 0) {
    const n = db
      .prepare('SELECT COUNT(*) n FROM rental_items WHERE article_id = ? AND returned_at IS NOT NULL AND returned_at > ?')
      .get(a.id, a.last_service_at || '').n;
    if (n >= a.service_after_rentals) {
      db.prepare('UPDATE articles SET service_lock = 1 WHERE id = ?').run(a.id);
      out.service_lock = true;
    }
  }
  if (a.downgrade_after_days > 0 && a.downgrade_to_id && a.rental_days >= a.downgrade_after_days) {
    db.prepare('UPDATE articles SET category_id = ? WHERE id = ?').run(a.downgrade_to_id, a.id);
    out.downgraded_to = a.downgrade_to_id;
  }
  return out;
}
