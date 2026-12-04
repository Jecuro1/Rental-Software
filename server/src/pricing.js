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
