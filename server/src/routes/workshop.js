import { Router } from 'express';
import { db, nextNumber, audit, getSettings } from '../db.js';
import { httpError, toLocal, pick, insertRow, updateRow } from '../util.js';
import { emitChange } from '../realtime.js';
import { requireRole } from '../auth.js';
import { round2 } from '../pricing.js';

/** Werkstatt / Service, Skidepot und Shop-Verkauf */
const r = Router();

function pay(user, { ref_type, ref_id, customer_id, amount, method, text, tax_rate }) {
  db.prepare(
    `INSERT INTO payments(ref_type, ref_id, customer_id, branch_id, user_id, amount, method, tax_rate, text)
     VALUES (?,?,?,?,?,?,?,?,?)`
  ).run(ref_type, ref_id, customer_id || null, user.branch_id, user.id, round2(amount), method || 'bar', tax_rate ?? getSettings().tax_rate ?? 20, text);
}

/* ---------------- Service-Leistungen ---------------- */

r.get('/service-types', (req, res) => res.json(db.prepare('SELECT * FROM service_types ORDER BY active DESC, name').all()));

r.post('/service-types', requireRole('manager'), (req, res) => {
  const id = insertRow(db, 'service_types', pick(req.body, ['name', 'price', 'duration_min', 'active']));
  emitChange('service');
  res.status(201).json({ id });
});

r.put('/service-types/:id', requireRole('manager'), (req, res) => {
  updateRow(db, 'service_types', req.params.id, pick(req.body, ['name', 'price', 'duration_min', 'active']));
  emitChange('service');
  res.json({ ok: true });
});

/* ---------------- Service-Aufträge ---------------- */

function loadOrder(id) {
  const o = db
    .prepare(
      `SELECT o.*, c.first_name, c.last_name, c.phone, a.barcode
       FROM service_orders o LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN articles a ON a.id = o.article_id WHERE o.id = ?`
    )
    .get(id);
  if (!o) throw httpError(404, 'Auftrag nicht gefunden');
  o.lines = db.prepare('SELECT * FROM service_order_lines WHERE order_id = ? ORDER BY id').all(id);
  return o;
}

r.get('/service-orders', (req, res) => {
  const where = [];
  const p = {};
  if (req.query.status) {
    where.push('o.status = @status');
    p.status = req.query.status;
  } else if (!req.query.all) where.push("o.status IN ('received','in_progress','ready')");
  if (req.query.kind) {
    where.push('o.kind = @kind');
    p.kind = req.query.kind;
  }
  const rows = db
    .prepare(
      `SELECT o.*, c.first_name, c.last_name, c.phone, a.barcode,
        (SELECT group_concat(description, ', ') FROM service_order_lines WHERE order_id = o.id) AS work
       FROM service_orders o LEFT JOIN customers c ON c.id = o.customer_id LEFT JOIN articles a ON a.id = o.article_id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       ORDER BY o.priority DESC, COALESCE(o.due_at, o.created_at) LIMIT 500`
    )
    .all(p);
  res.json(rows);
});

r.get('/service-orders/:id', (req, res) => res.json(loadOrder(req.params.id)));

function saveLines(orderId, lines) {
  db.prepare('DELETE FROM service_order_lines WHERE order_id = ?').run(orderId);
  const ins = db.prepare('INSERT INTO service_order_lines(order_id, service_type_id, description, price, done) VALUES (?,?,?,?,?)');
  let total = 0;
  for (const l of lines) {
    if (!l.description) continue;
    ins.run(orderId, l.service_type_id || null, l.description, Number(l.price) || 0, l.done ? 1 : 0);
    total += Number(l.price) || 0;
  }
  db.prepare('UPDATE service_orders SET total = ? WHERE id = ?').run(round2(total), orderId);
}

r.post('/service-orders', (req, res) => {
  const b = req.body;
  if (b.kind !== 'internal' && !b.customer_id) throw httpError(400, 'Kunde erforderlich');
  let articleId = b.article_id || null;
  if (!articleId && b.barcode) articleId = db.prepare('SELECT id FROM articles WHERE barcode = ?').get(b.barcode)?.id || null;
  const id = db.transaction(() => {
    const id = insertRow(db, 'service_orders', {
      order_no: nextNumber('service', 'S'),
      customer_id: b.customer_id || null,
      article_id: articleId,
      branch_id: req.user.branch_id,
      user_id: req.user.id,
      kind: b.kind || 'customer',
      equipment: b.equipment || null,
      priority: b.priority ? 1 : 0,
      due_at: b.due_at ? toLocal(b.due_at) : null,
      notes: b.notes || null
    });
    saveLines(id, b.lines || []);
    if (articleId && b.kind === 'internal') db.prepare("UPDATE articles SET status = 'service' WHERE id = ? AND status != 'rented'").run(articleId);
    return id;
  })();
  audit(req.user.id, 'create', 'service_order', id);
  emitChange('service', 'articles');
  res.status(201).json(loadOrder(id));
});

r.put('/service-orders/:id', (req, res) => {
  const o = loadOrder(req.params.id);
  const b = req.body;
  db.transaction(() => {
    const data = pick(b, ['status', 'priority', 'notes', 'equipment', 'customer_id']);
    if (b.due_at !== undefined) data.due_at = b.due_at ? toLocal(b.due_at) : null;
    if (data.status === 'ready' && !o.done_at) data.done_at = toLocal();
    updateRow(db, 'service_orders', o.id, data);
    if (b.lines) saveLines(o.id, b.lines);
    // Interner Service fertig -> Artikel wieder verfügbar
    if (o.kind === 'internal' && o.article_id && ['ready', 'picked_up'].includes(data.status)) {
      db.prepare("UPDATE articles SET status = 'available', last_service_at = ?, service_lock = 0 WHERE id = ? AND status = 'service'").run(toLocal(), o.article_id);
    }
    if (b.payment?.amount) {
      pay(req.user, {
        ref_type: 'service', ref_id: o.id, customer_id: o.customer_id, amount: b.payment.amount,
        method: b.payment.method, text: `Service ${o.order_no}`
      });
      db.prepare('UPDATE service_orders SET paid = paid + ? WHERE id = ?').run(round2(b.payment.amount), o.id);
    }
  })();
  emitChange('service', 'articles', 'payments');
  res.json(loadOrder(o.id));
});

/* ---------------- Skidepot ---------------- */

r.get('/depot', (req, res) => {
  const slots = db
    .prepare(
      `SELECT s.*, b.id AS booking_id, b.customer_id, b.start_at, b.end_at, b.items, b.price, b.paid,
        c.first_name, c.last_name, c.phone
       FROM depot_slots s
       LEFT JOIN depot_bookings b ON b.slot_id = s.id AND b.status = 'active'
       LEFT JOIN customers c ON c.id = b.customer_id
       WHERE s.active = 1 ORDER BY s.code`
    )
    .all();
  res.json(slots);
});

r.post('/depot/slots', requireRole('manager'), (req, res) => {
  const { prefix = 'D', from = 1, to = 10, season_price = 0, day_price = 0, size = 'Standard' } = req.body;
  const ins = db.prepare('INSERT OR IGNORE INTO depot_slots(code, branch_id, size, season_price, day_price) VALUES (?,?,?,?,?)');
  db.transaction(() => {
    for (let i = Number(from); i <= Number(to); i++) ins.run(`${prefix}${String(i).padStart(3, '0')}`, req.user.branch_id, size, season_price, day_price);
  })();
  emitChange('depot');
  res.json({ ok: true });
});

r.post('/depot/book', (req, res) => {
  const b = req.body;
  const slot = db.prepare('SELECT * FROM depot_slots WHERE id = ?').get(b.slot_id);
  if (!slot) throw httpError(404, 'Fach nicht gefunden');
  if (db.prepare("SELECT 1 FROM depot_bookings WHERE slot_id = ? AND status = 'active'").get(slot.id)) throw httpError(409, 'Fach ist belegt');
  if (!b.customer_id) throw httpError(400, 'Kunde erforderlich');
  const id = db.transaction(() => {
    const price = b.price != null ? Number(b.price) : slot.season_price;
    const id = insertRow(db, 'depot_bookings', {
      slot_id: slot.id, customer_id: b.customer_id, start_at: toLocal(b.start_at || new Date()),
      end_at: b.end_at ? toLocal(b.end_at) : null, price, items: b.items || null
    });
    if (b.payment?.amount) {
      pay(req.user, { ref_type: 'depot', ref_id: id, customer_id: b.customer_id, amount: b.payment.amount, method: b.payment.method, text: `Depot ${slot.code}` });
      db.prepare('UPDATE depot_bookings SET paid = ? WHERE id = ?').run(round2(b.payment.amount), id);
    }
    return id;
  })();
  emitChange('depot', 'payments');
  res.status(201).json({ id });
});

r.post('/depot/:bookingId/end', (req, res) => {
  const bk = db.prepare('SELECT * FROM depot_bookings WHERE id = ?').get(req.params.bookingId);
  if (!bk) throw httpError(404, 'Buchung nicht gefunden');
  db.transaction(() => {
    if (req.body.payment?.amount) {
      pay(req.user, { ref_type: 'depot', ref_id: bk.id, customer_id: bk.customer_id, amount: req.body.payment.amount, method: req.body.payment.method, text: 'Depot' });
      db.prepare('UPDATE depot_bookings SET paid = paid + ? WHERE id = ?').run(round2(req.body.payment.amount), bk.id);
    }
    db.prepare("UPDATE depot_bookings SET status = 'ended', end_at = ? WHERE id = ?").run(toLocal(), bk.id);
  })();
  emitChange('depot', 'payments');
  res.json({ ok: true });
});

/* ---------------- Shop / Verkauf ---------------- */

r.get('/products', (req, res) => res.json(db.prepare('SELECT * FROM products ORDER BY active DESC, name').all()));

r.post('/products', requireRole('manager'), (req, res) => {
  const id = insertRow(db, 'products', pick(req.body, ['barcode', 'name', 'price', 'purchase_price', 'tax_rate', 'stock', 'active']));
  emitChange('products');
  res.status(201).json({ id });
});

r.put('/products/:id', requireRole('manager'), (req, res) => {
  updateRow(db, 'products', req.params.id, pick(req.body, ['barcode', 'name', 'price', 'purchase_price', 'tax_rate', 'stock', 'active']));
  emitChange('products');
  res.json({ ok: true });
});

r.post('/sales', (req, res) => {
  const { lines = [], method = 'bar', customer_id } = req.body;
  if (!lines.length) throw httpError(400, 'Keine Positionen');
  const no = nextNumber('sale', 'B');
  let total = 0;
  db.transaction(() => {
    for (const l of lines) {
      const p = db.prepare('SELECT * FROM products WHERE id = ?').get(l.product_id);
      if (!p) throw httpError(404, 'Produkt nicht gefunden');
      const qty = Number(l.qty) || 1;
      const amount = round2((l.price ?? p.price) * qty);
      total += amount;
      db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?').run(qty, p.id);
      pay(req.user, { ref_type: 'sale', ref_id: p.id, customer_id, amount, method, text: `${no}: ${qty}× ${p.name}`, tax_rate: p.tax_rate });
    }
  })();
  emitChange('products', 'payments');
  res.status(201).json({ receipt_no: no, total: round2(total) });
});

export default r;
