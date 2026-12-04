import { Router } from 'express';
import { db, nextNumber, audit, getSettings } from '../db.js';
import { httpError, toLocal, pick } from '../util.js';
import { emitChange } from '../realtime.js';
import { priceFor, rentalDays, round2 } from '../pricing.js';
import { availability } from './inventory.js';

const r = Router();

function load(id) {
  const s = db.prepare('SELECT * FROM reservations WHERE id = ?').get(id);
  if (!s) throw httpError(404, 'Reservierung nicht gefunden');
  s.customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(s.customer_id);
  s.lines = db
    .prepare(
      `SELECT l.*, c.name AS category_name, c.color AS category_color FROM reservation_lines l
       JOIN categories c ON c.id = l.category_id WHERE l.reservation_id = ? ORDER BY l.person_name, c.sort`
    )
    .all(id);
  return s;
}

r.get('/', (req, res) => {
  const where = [];
  const p = {};
  if (req.query.status) {
    where.push('s.status = @status');
    p.status = req.query.status;
  } else if (!req.query.all) {
    where.push("s.status IN ('open','confirmed')");
  }
  if (req.query.from) {
    where.push('date(s.end_at) >= date(@from)');
    p.from = req.query.from;
  }
  if (req.query.to) {
    where.push('date(s.start_at) <= date(@to)');
    p.to = req.query.to;
  }
  if (req.query.q) {
    where.push('(s.reservation_no LIKE @q OR c.last_name LIKE @q OR c.first_name LIKE @q OR c.hotel LIKE @q)');
    p.q = `%${req.query.q}%`;
  }
  const rows = db
    .prepare(
      `SELECT s.*, c.first_name, c.last_name, c.phone, c.hotel,
        (SELECT COALESCE(SUM(quantity),0) FROM reservation_lines WHERE reservation_id = s.id) AS qty,
        (SELECT group_concat(cat.name || ' ×' || l.quantity, ', ') FROM reservation_lines l JOIN categories cat ON cat.id = l.category_id WHERE l.reservation_id = s.id) AS summary
       FROM reservations s JOIN customers c ON c.id = s.customer_id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       ORDER BY s.start_at LIMIT 500`
    )
    .all(p);
  res.json(rows);
});

r.get('/:id', (req, res) => res.json(load(req.params.id)));

function saveLines(id, lines, start, end) {
  db.prepare('DELETE FROM reservation_lines WHERE reservation_id = ?').run(id);
  const ins = db.prepare(
    `INSERT INTO reservation_lines(reservation_id, category_id, person_name, height_cm, weight_kg, shoe_size, skier_type, quantity)
     VALUES (?,?,?,?,?,?,?,?)`
  );
  const days = rentalDays(start, end);
  let total = 0;
  for (const l of lines) {
    if (!l.category_id) continue;
    const qty = Math.max(1, Number(l.quantity) || 1);
    ins.run(id, l.category_id, l.person_name || null, l.height_cm || null, l.weight_kg || null, l.shoe_size || null, l.skier_type || null, qty);
    total += priceFor(l.category_id, days, start) * qty;
  }
  db.prepare('UPDATE reservations SET estimated_total = ? WHERE id = ?').run(round2(total), id);
}

function checkAvailability(lines, start, end, excludeId = 0) {
  const avail = availability(start, end, excludeId);
  const need = {};
  for (const l of lines) need[l.category_id] = (need[l.category_id] || 0) + (Number(l.quantity) || 1);
  const short = [];
  for (const [cid, n] of Object.entries(need)) {
    const a = avail.find((x) => x.id === Number(cid));
    if (a && a.free < n) short.push(`${a.name}: ${n} benötigt, ${Math.max(0, a.free)} frei`);
  }
  return short;
}

r.post('/', (req, res) => {
  const b = req.body;
  if (!b.customer_id) throw httpError(400, 'Kunde erforderlich');
  const start = toLocal(b.start_at);
  const end = toLocal(b.end_at);
  if (end < start) throw httpError(400, 'Ende liegt vor Beginn');
  const lines = b.lines || [];
  if (!lines.length) throw httpError(400, 'Mindestens eine Position erforderlich');
  const short = checkAvailability(lines, start, end);
  if (short.length && !b.force) return res.status(409).json({ error: 'Nicht ausreichend verfügbar', short });

  const id = db.transaction(() => {
    const id = db
      .prepare(
        `INSERT INTO reservations(reservation_no, customer_id, branch_id, user_id, status, start_at, end_at, source, prepaid, notes)
         VALUES (?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        nextNumber('reservation', 'R'), b.customer_id, req.user.branch_id, req.user.id, b.status || 'confirmed', start, end,
        b.source || 'Theke', Number(b.prepaid || 0), b.notes || null
      ).lastInsertRowid;
    saveLines(id, lines, start, end);
    if (Number(b.prepaid) > 0) {
      db.prepare(
        `INSERT INTO payments(ref_type, ref_id, customer_id, branch_id, user_id, amount, method, tax_rate, text)
         VALUES ('reservation',?,?,?,?,?,?,?,?)`
      ).run(id, b.customer_id, req.user.branch_id, req.user.id, Number(b.prepaid), b.prepaid_method || 'karte', getSettings().tax_rate ?? 20, 'Anzahlung Reservierung');
    }
    return id;
  })();
  audit(req.user.id, 'create', 'reservation', id);
  emitChange('reservations', 'payments');
  res.status(201).json({ ...load(id), warnings: short });
});

r.put('/:id', (req, res) => {
  const cur = load(req.params.id);
  const b = req.body;
  const start = b.start_at ? toLocal(b.start_at) : cur.start_at;
  const end = b.end_at ? toLocal(b.end_at) : cur.end_at;
  if (b.lines) {
    const short = checkAvailability(b.lines, start, end, cur.id);
    if (short.length && !b.force) return res.status(409).json({ error: 'Nicht ausreichend verfügbar', short });
  }
  db.transaction(() => {
    const data = pick(b, ['status', 'source', 'notes', 'customer_id']);
    data.start_at = start;
    data.end_at = end;
    const keys = Object.keys(data);
    db.prepare(`UPDATE reservations SET ${keys.map((k) => `${k} = @${k}`).join(', ')} WHERE id = @id`).run({ ...data, id: cur.id });
    if (b.lines) saveLines(cur.id, b.lines, start, end);
  })();
  audit(req.user.id, 'update', 'reservation', cur.id);
  emitChange('reservations');
  res.json(load(cur.id));
});

export default r;
