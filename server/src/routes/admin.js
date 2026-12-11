import { Router } from 'express';
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';
import { db, getSettings, setSetting, audit } from '../db.js';
import { httpError, toLocal, localDate, pick, insertRow, updateRow, toCsv } from '../util.js';
import { emitChange, onlineUsers } from '../realtime.js';
import { requireRole } from '../auth.js';
import { calculateDin, ageFrom } from '../din.js';
import { round2 } from '../pricing.js';
import { runBackup, listBackups } from '../backup.js';
import { config } from '../config.js';

const r = Router();

/* ---------------- Einstellungen ---------------- */

r.get('/settings', (req, res) => res.json(getSettings()));

r.put('/settings', requireRole('admin'), (req, res) => {
  for (const [k, v] of Object.entries(req.body || {})) setSetting(k, v);
  audit(req.user.id, 'update', 'settings', null, Object.keys(req.body || {}));
  emitChange('settings');
  res.json(getSettings());
});

/* ---------------- Benutzer & Filialen ---------------- */

r.get('/users', requireRole('manager'), (req, res) =>
  res.json(db.prepare('SELECT id, username, display_name, role, branch_id, active, created_at FROM users ORDER BY display_name').all())
);

r.post('/users', requireRole('admin'), (req, res) => {
  const b = req.body;
  if (!b.username || !b.password) throw httpError(400, 'Benutzername und Passwort erforderlich');
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(b.username)) throw httpError(409, 'Benutzername vergeben');
  const id = insertRow(db, 'users', {
    username: b.username,
    display_name: b.display_name || b.username,
    password_hash: bcrypt.hashSync(b.password, 10),
    pin_hash: b.pin ? bcrypt.hashSync(String(b.pin), 10) : null,
    role: b.role || 'staff',
    branch_id: b.branch_id || null
  });
  audit(req.user.id, 'create', 'user', id);
  res.status(201).json({ id });
});

r.put('/users/:id', requireRole('admin'), (req, res) => {
  const data = pick(req.body, ['display_name', 'role', 'branch_id', 'active']);
  if (req.body.password) data.password_hash = bcrypt.hashSync(req.body.password, 10);
  if (req.body.pin !== undefined) data.pin_hash = req.body.pin ? bcrypt.hashSync(String(req.body.pin), 10) : null;
  if (Number(req.params.id) === req.user.id && (data.active === 0 || (data.role && data.role !== 'admin'))) {
    throw httpError(409, 'Eigenes Admin-Konto kann nicht deaktiviert/herabgestuft werden');
  }
  updateRow(db, 'users', req.params.id, data);
  audit(req.user.id, 'update', 'user', Number(req.params.id));
  res.json({ ok: true });
});

r.get('/branches', (req, res) => res.json(db.prepare('SELECT * FROM branches ORDER BY name').all()));

r.post('/branches', requireRole('admin'), (req, res) => {
  const id = insertRow(db, 'branches', pick(req.body, ['name', 'address', 'phone', 'active']));
  res.status(201).json({ id });
});

r.put('/branches/:id', requireRole('admin'), (req, res) => {
  updateRow(db, 'branches', req.params.id, pick(req.body, ['name', 'address', 'phone', 'active']));
  res.json({ ok: true });
});

r.get('/online', (req, res) => res.json(onlineUsers()));

/* ---------------- Bindungseinstellung ---------------- */

r.post('/din', (req, res) => {
  const b = req.body;
  res.json(
    calculateDin({
      weightKg: Number(b.weight_kg),
      heightCm: Number(b.height_cm) || null,
      age: b.age ? Number(b.age) : ageFrom(b.birth_year || b.birth_date),
      skierType: b.skier_type || '1',
      soleLengthMm: Number(b.sole_length_mm)
    })
  );
});

/* ---------------- Kasse ---------------- */

r.get('/payments', (req, res) => {
  const day = req.query.date || localDate();
  const to = req.query.to || day;
  const rows = db
    .prepare(
      `SELECT p.*, u.display_name AS user_name, c.first_name, c.last_name
       FROM payments p LEFT JOIN users u ON u.id = p.user_id LEFT JOIN customers c ON c.id = p.customer_id
       WHERE date(p.created_at) BETWEEN date(?) AND date(?) ORDER BY p.created_at DESC`
    )
    .all(day, to);
  const sum = (f) => round2(rows.filter(f).reduce((s, p) => s + p.amount, 0));
  const isRevenue = (p) => !['deposit', 'deposit_return', 'cash_in', 'cash_out'].includes(p.ref_type);
  const byMethod = {};
  for (const p of rows) byMethod[p.method] = round2((byMethod[p.method] || 0) + p.amount);
  const byType = {};
  for (const p of rows.filter(isRevenue)) byType[p.ref_type] = round2((byType[p.ref_type] || 0) + p.amount);
  const byTax = {};
  for (const p of rows.filter(isRevenue)) {
    const k = p.tax_rate;
    byTax[k] ||= { gross: 0, net: 0, tax: 0 };
    byTax[k].gross = round2(byTax[k].gross + p.amount);
    byTax[k].net = round2(byTax[k].gross / (1 + k / 100));
    byTax[k].tax = round2(byTax[k].gross - byTax[k].net);
  }
  res.json({
    from: day,
    to,
    rows,
    revenue: sum(isRevenue),
    cash_total: sum((p) => p.method === 'bar'),
    by_method: byMethod,
    by_type: byType,
    by_tax: byTax
  });
});

/** Einlage / Entnahme in die Kasse */
r.post('/payments/cash', requireRole('manager'), (req, res) => {
  const amount = round2(Number(req.body.amount));
  if (!amount) throw httpError(400, 'Betrag fehlt');
  db.prepare(
    `INSERT INTO payments(ref_type, branch_id, user_id, amount, method, tax_rate, text) VALUES (?,?,?,?, 'bar', 0, ?)`
  ).run(amount > 0 ? 'cash_in' : 'cash_out', req.user.branch_id, req.user.id, amount, req.body.text || (amount > 0 ? 'Einlage' : 'Entnahme'));
  emitChange('payments');
  res.json({ ok: true });
});

r.get('/payments/export.csv', requireRole('manager'), (req, res) => {
  const rows = db
    .prepare(
      `SELECT p.created_at AS datum, p.ref_type AS art, p.text, p.amount AS betrag, p.method AS zahlart, p.tax_rate AS ust,
        u.display_name AS mitarbeiter FROM payments p LEFT JOIN users u ON u.id = p.user_id
       WHERE date(p.created_at) BETWEEN date(?) AND date(?) ORDER BY p.created_at`
    )
    .all(req.query.from || localDate(), req.query.to || localDate());
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="kassenbuch.csv"');
  res.send(toCsv(rows));
});

/* ---------------- Dashboard & Auswertungen ---------------- */

r.get('/dashboard', (req, res) => {
  const now = toLocal();
  const today = localDate();
  const one = (sql, ...p) => db.prepare(sql).get(...p);
  const kpi = {
    open_rentals: one("SELECT COUNT(*) n FROM rentals WHERE status IN ('active','partial')").n,
    items_out: one("SELECT COUNT(*) n FROM rental_items ri JOIN rentals r ON r.id = ri.rental_id WHERE ri.returned_at IS NULL AND r.status IN ('active','partial')").n,
    due_today: one("SELECT COUNT(*) n FROM rentals WHERE status IN ('active','partial') AND date(end_at) = date(?)", today).n,
    overdue: one("SELECT COUNT(*) n FROM rentals WHERE status IN ('active','partial') AND end_at < ?", now).n,
    pickups_today: one("SELECT COUNT(*) n FROM reservations WHERE status IN ('open','confirmed') AND date(start_at) = date(?)", today).n,
    new_today: one("SELECT COUNT(*) n FROM rentals WHERE date(created_at) = date(?) AND status != 'cancelled'", today).n,
    revenue_today: round2(
      one("SELECT COALESCE(SUM(amount),0) s FROM payments WHERE date(created_at) = date(?) AND ref_type NOT IN ('deposit','deposit_return','cash_in','cash_out')", today).s
    ),
    unpaid_count: one("SELECT COUNT(*) n FROM rentals WHERE status != 'cancelled' AND total - paid > 0.009").n,
    unpaid: round2(one("SELECT COALESCE(SUM(total - paid),0) s FROM rentals WHERE status != 'cancelled' AND total - paid > 0.009").s),
    service_open: one("SELECT COUNT(*) n FROM service_orders WHERE status IN ('received','in_progress')").n,
    service_ready: one("SELECT COUNT(*) n FROM service_orders WHERE status = 'ready'").n,
    depot_used: one("SELECT COUNT(*) n FROM depot_bookings WHERE status = 'active'").n,
    depot_total: one('SELECT COUNT(*) n FROM depot_slots WHERE active = 1').n
  };
  const utilization = db
    .prepare(
      `SELECT c.id, c.name, c.color,
        SUM(CASE WHEN a.status NOT IN ('retired','sold') THEN 1 ELSE 0 END) AS total,
        SUM(CASE WHEN a.status = 'rented' THEN 1 ELSE 0 END) AS rented,
        SUM(CASE WHEN a.status = 'available' THEN 1 ELSE 0 END) AS available
       FROM categories c LEFT JOIN articles a ON a.category_id = c.id WHERE c.active = 1 GROUP BY c.id ORDER BY c.sort`
    )
    .all();
  const revenue = db
    .prepare(
      `SELECT date(created_at) AS day, ROUND(SUM(amount),2) AS amount FROM payments
       WHERE date(created_at) >= date(?, '-13 days') AND ref_type NOT IN ('deposit','deposit_return','cash_in','cash_out')
       GROUP BY day ORDER BY day`
    )
    .all(today);
  const dueList = db
    .prepare(
      `SELECT r.id, r.contract_no, r.end_at, c.first_name, c.last_name, c.phone, c.hotel,
        (SELECT COUNT(*) FROM rental_items WHERE rental_id = r.id AND returned_at IS NULL) AS items_out
       FROM rentals r JOIN customers c ON c.id = r.customer_id
       WHERE r.status IN ('active','partial') AND date(r.end_at) <= date(?) ORDER BY r.end_at LIMIT 30`
    )
    .all(today);
  const pickups = db
    .prepare(
      `SELECT s.id, s.reservation_no, s.start_at, c.first_name, c.last_name, c.hotel,
        (SELECT COALESCE(SUM(quantity),0) FROM reservation_lines WHERE reservation_id = s.id) AS qty
       FROM reservations s JOIN customers c ON c.id = s.customer_id
       WHERE s.status IN ('open','confirmed') AND date(s.start_at) <= date(?, '+1 day') ORDER BY s.start_at LIMIT 30`
    )
    .all(today);
  res.json({ kpi, utilization, revenue, dueList, pickups, online: onlineUsers() });
});

r.get('/reports', requireRole('manager'), (req, res) => {
  const from = req.query.from || localDate(new Date(Date.now() - 30 * 86400000));
  const to = req.query.to || localDate();
  const byCategory = db
    .prepare(
      `SELECT c.name, c.color, COUNT(ri.id) AS rentals, ROUND(SUM(ri.price),2) AS revenue,
        ROUND(AVG(r.days),1) AS avg_days
       FROM rental_items ri JOIN rentals r ON r.id = ri.rental_id JOIN categories c ON c.id = ri.category_id
       WHERE r.status != 'cancelled' AND date(r.start_at) BETWEEN date(?) AND date(?)
       GROUP BY c.id ORDER BY revenue DESC`
    )
    .all(from, to);
  const byDay = db
    .prepare(
      `SELECT date(created_at) AS day, ROUND(SUM(amount),2) AS amount FROM payments
       WHERE date(created_at) BETWEEN date(?) AND date(?) AND ref_type NOT IN ('deposit','deposit_return','cash_in','cash_out')
       GROUP BY day ORDER BY day`
    )
    .all(from, to);
  const byType = db
    .prepare(
      `SELECT ref_type, ROUND(SUM(amount),2) AS amount FROM payments
       WHERE date(created_at) BETWEEN date(?) AND date(?) AND ref_type NOT IN ('deposit','deposit_return','cash_in','cash_out')
       GROUP BY ref_type`
    )
    .all(from, to);
  const topArticles = db
    .prepare(
      `SELECT a.id, a.barcode, a.brand, a.model, a.length_cm, a.size, c.name AS category, a.rental_count, a.rental_days,
        ROUND(a.revenue,2) AS revenue, a.purchase_price,
        CASE WHEN a.purchase_price > 0 THEN ROUND(a.revenue / a.purchase_price * 100) END AS roi
       FROM articles a JOIN categories c ON c.id = a.category_id ORDER BY a.revenue DESC LIMIT 25`
    )
    .all();
  const idle = db
    .prepare(
      `SELECT a.id, a.barcode, a.brand, a.model, a.length_cm, a.size, c.name AS category,
        (SELECT MAX(issued_at) FROM rental_items WHERE article_id = a.id) AS last_rental
       FROM articles a JOIN categories c ON c.id = a.category_id
       WHERE a.status = 'available' ORDER BY last_rental IS NOT NULL, last_rental LIMIT 25`
    )
    .all();
  const totals = db
    .prepare(
      `SELECT COUNT(*) AS rentals, ROUND(COALESCE(SUM(total),0),2) AS revenue, ROUND(COALESCE(AVG(total),0),2) AS avg_value,
        ROUND(COALESCE(AVG(days),0),1) AS avg_days
       FROM rentals WHERE status != 'cancelled' AND date(start_at) BETWEEN date(?) AND date(?)`
    )
    .get(from, to);
  const byUser = db
    .prepare(
      `SELECT u.display_name AS name, COUNT(r.id) AS rentals, ROUND(SUM(r.total),2) AS revenue
       FROM rentals r JOIN users u ON u.id = r.user_id
       WHERE r.status != 'cancelled' AND date(r.start_at) BETWEEN date(?) AND date(?) GROUP BY u.id ORDER BY revenue DESC`
    )
    .all(from, to);
  const byCountry = db
    .prepare(
      `SELECT COALESCE(c.country,'?') AS country, COUNT(DISTINCT c.id) AS customers, ROUND(SUM(r.total),2) AS revenue
       FROM rentals r JOIN customers c ON c.id = r.customer_id
       WHERE r.status != 'cancelled' AND date(r.start_at) BETWEEN date(?) AND date(?) GROUP BY country ORDER BY revenue DESC`
    )
    .all(from, to);
  res.json({ from, to, totals, byCategory, byDay, byType, topArticles, idle, byUser, byCountry });
});

r.get('/audit', requireRole('admin'), (req, res) => {
  res.json(
    db
      .prepare(
        `SELECT l.*, u.display_name AS user_name FROM audit_log l LEFT JOIN users u ON u.id = l.user_id
         ORDER BY l.id DESC LIMIT ?`
      )
      .all(Math.min(Number(req.query.limit) || 200, 2000))
  );
});

/* ---------------- Datensicherung ---------------- */

r.get('/backups', requireRole('admin'), (req, res) => res.json({ dir: config.backupDir, files: listBackups() }));

r.post('/backups', requireRole('admin'), async (req, res) => {
  const file = await runBackup('manuell');
  audit(req.user.id, 'backup', null, null, { file });
  res.json({ file: path.basename(file) });
});

r.get('/backups/:name', requireRole('admin'), (req, res) => {
  const name = path.basename(req.params.name);
  const file = path.join(config.backupDir, name);
  if (!name.endsWith('.db') || !fs.existsSync(file)) throw httpError(404, 'Sicherung nicht gefunden');
  res.download(file);
});

export default r;
