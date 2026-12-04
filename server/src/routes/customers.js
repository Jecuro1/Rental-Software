import { Router } from 'express';
import { db, nextNumber, audit } from '../db.js';
import { pick, updateRow, insertRow, httpError, toCsv, toLocal } from '../util.js';
import { emitChange } from '../realtime.js';
import { requireRole } from '../auth.js';

const r = Router();

const FIELDS = [
  'first_name', 'last_name', 'company', 'email', 'phone', 'street', 'zip', 'city', 'country', 'birth_date',
  'id_document', 'hotel', 'language', 'discount_percent', 'height_cm', 'weight_kg', 'shoe_size',
  'sole_length_mm', 'skier_type', 'notes', 'blocked', 'gdpr_consent'
];

r.get('/', (req, res) => {
  const q = (req.query.q || '').trim();
  const limit = Math.min(Number(req.query.limit) || 50, 500);
  let rows;
  if (q) {
    const like = `%${q}%`;
    rows = db
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM rentals WHERE customer_id = c.id AND status IN ('active','partial')) AS open_rentals
         FROM customers c
         WHERE c.last_name LIKE @like OR c.first_name LIKE @like OR (c.first_name || ' ' || c.last_name) LIKE @like
            OR (c.last_name || ' ' || c.first_name) LIKE @like
            OR c.phone LIKE @like OR c.email LIKE @like OR c.customer_no LIKE @like OR c.hotel LIKE @like OR c.company LIKE @like
         ORDER BY c.last_name, c.first_name LIMIT @limit`
      )
      .all({ like, limit });
  } else {
    rows = db
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM rentals WHERE customer_id = c.id AND status IN ('active','partial')) AS open_rentals
         FROM customers c ORDER BY c.updated_at DESC LIMIT ?`
      )
      .all(limit);
  }
  res.json(rows);
});

r.get('/export.csv', requireRole('manager'), (req, res) => {
  const rows = db.prepare('SELECT * FROM customers ORDER BY last_name').all();
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="kunden.csv"');
  res.send(toCsv(rows));
});

r.get('/:id', (req, res) => {
  const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(req.params.id);
  if (!c) throw httpError(404, 'Kunde nicht gefunden');
  c.rentals = db
    .prepare(
      `SELECT r.id, r.contract_no, r.status, r.start_at, r.end_at, r.total, r.paid,
        (SELECT COUNT(*) FROM rental_items WHERE rental_id = r.id) AS items
       FROM rentals r WHERE customer_id = ? ORDER BY r.start_at DESC LIMIT 100`
    )
    .all(c.id);
  c.reservations = db
    .prepare('SELECT id, reservation_no, status, start_at, end_at, estimated_total FROM reservations WHERE customer_id = ? ORDER BY start_at DESC LIMIT 50')
    .all(c.id);
  c.service_orders = db
    .prepare('SELECT id, order_no, status, equipment, total, created_at FROM service_orders WHERE customer_id = ? ORDER BY created_at DESC LIMIT 50')
    .all(c.id);
  c.depot = db
    .prepare(
      `SELECT b.*, s.code FROM depot_bookings b JOIN depot_slots s ON s.id = b.slot_id
       WHERE b.customer_id = ? ORDER BY b.start_at DESC LIMIT 20`
    )
    .all(c.id);
  c.stats = db
    .prepare('SELECT COUNT(*) AS rentals, COALESCE(SUM(total),0) AS revenue FROM rentals WHERE customer_id = ? AND status != \'cancelled\'')
    .get(c.id);
  res.json(c);
});

r.post('/', (req, res) => {
  const data = pick(req.body, FIELDS);
  if (!data.last_name) throw httpError(400, 'Nachname ist erforderlich');
  data.customer_no = nextNumber('customer', 'K');
  const id = insertRow(db, 'customers', data);
  audit(req.user.id, 'create', 'customer', id);
  emitChange('customers');
  res.status(201).json(db.prepare('SELECT * FROM customers WHERE id = ?').get(id));
});

r.put('/:id', (req, res) => {
  const data = pick(req.body, FIELDS);
  data.updated_at = toLocal();
  updateRow(db, 'customers', req.params.id, data);
  audit(req.user.id, 'update', 'customer', Number(req.params.id));
  emitChange('customers');
  res.json(db.prepare('SELECT * FROM customers WHERE id = ?').get(req.params.id));
});

/** DSGVO: Kunden mit Historie werden anonymisiert, sonst gelöscht */
r.delete('/:id', requireRole('manager'), (req, res) => {
  const id = Number(req.params.id);
  const open = db.prepare("SELECT COUNT(*) n FROM rentals WHERE customer_id = ? AND status IN ('active','partial')").get(id).n;
  if (open) throw httpError(409, 'Kunde hat noch offene Verleihvorgänge');
  const refs =
    db.prepare('SELECT COUNT(*) n FROM rentals WHERE customer_id = ?').get(id).n +
    db.prepare('SELECT COUNT(*) n FROM reservations WHERE customer_id = ?').get(id).n +
    db.prepare('SELECT COUNT(*) n FROM service_orders WHERE customer_id = ?').get(id).n +
    db.prepare('SELECT COUNT(*) n FROM depot_bookings WHERE customer_id = ?').get(id).n +
    db.prepare('SELECT COUNT(*) n FROM payments WHERE customer_id = ?').get(id).n;
  if (refs) {
    db.prepare(
      `UPDATE customers SET first_name = NULL, last_name = 'Anonymisiert', company = NULL, email = NULL, phone = NULL,
       street = NULL, zip = NULL, city = NULL, birth_date = NULL, id_document = NULL, hotel = NULL, notes = NULL,
       height_cm = NULL, weight_kg = NULL, shoe_size = NULL, sole_length_mm = NULL, updated_at = ? WHERE id = ?`
    ).run(toLocal(), id);
    audit(req.user.id, 'anonymize', 'customer', id);
  } else {
    db.prepare('DELETE FROM customers WHERE id = ?').run(id);
    audit(req.user.id, 'delete', 'customer', id);
  }
  emitChange('customers');
  res.json({ ok: true, anonymized: !!refs });
});

export default r;
