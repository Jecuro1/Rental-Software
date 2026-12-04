import { Router } from 'express';
import { db, audit } from '../db.js';
import { pick, updateRow, insertRow, httpError, toCsv, toLocal } from '../util.js';
import { emitChange } from '../realtime.js';
import { requireRole } from '../auth.js';
import { priceFor, rentalDays, activePriceList } from '../pricing.js';

const r = Router();

/* ---------------- Kategorien ---------------- */

r.get('/categories', (req, res) => {
  const rows = db
    .prepare(
      `SELECT c.*,
        (SELECT COUNT(*) FROM articles a WHERE a.category_id = c.id AND a.status NOT IN ('retired','sold')) AS total,
        (SELECT COUNT(*) FROM articles a WHERE a.category_id = c.id AND a.status = 'available') AS available,
        (SELECT COUNT(*) FROM articles a WHERE a.category_id = c.id AND a.status = 'rented') AS rented,
        (SELECT COUNT(*) FROM articles a WHERE a.category_id = c.id AND a.status IN ('service','defect')) AS in_service
       FROM categories c ORDER BY c.sort, c.name`
    )
    .all();
  res.json(rows);
});

const CAT_FIELDS = ['name', 'group_name', 'color', 'needs_din', 'deposit', 'sort', 'active'];

r.post('/categories', requireRole('manager'), (req, res) => {
  const data = pick(req.body, CAT_FIELDS);
  if (!data.name) throw httpError(400, 'Name erforderlich');
  const id = insertRow(db, 'categories', data);
  emitChange('categories');
  res.status(201).json({ id });
});

r.put('/categories/:id', requireRole('manager'), (req, res) => {
  updateRow(db, 'categories', req.params.id, pick(req.body, CAT_FIELDS));
  emitChange('categories');
  res.json({ ok: true });
});

/* ---------------- Preislisten ---------------- */

r.get('/price-lists', (req, res) => {
  const lists = db.prepare('SELECT * FROM price_lists ORDER BY is_default DESC, valid_from').all();
  const prices = db.prepare('SELECT * FROM prices').all();
  for (const l of lists) {
    l.prices = prices
      .filter((p) => p.price_list_id === l.id)
      .map((p) => ({ ...p, tiers: JSON.parse(p.tiers || '{}') }));
  }
  res.json({ lists, active: activePriceList()?.id });
});

r.post('/price-lists', requireRole('manager'), (req, res) => {
  const data = pick(req.body, ['name', 'valid_from', 'valid_to', 'is_default', 'active']);
  if (!data.name) throw httpError(400, 'Name erforderlich');
  const tx = db.transaction(() => {
    if (data.is_default) db.prepare('UPDATE price_lists SET is_default = 0').run();
    const id = insertRow(db, 'price_lists', data);
    // Preise einer bestehenden Liste kopieren
    if (req.body.copy_from) {
      db.prepare(
        'INSERT INTO prices(price_list_id, category_id, tiers, extra_day) SELECT ?, category_id, tiers, extra_day FROM prices WHERE price_list_id = ?'
      ).run(id, req.body.copy_from);
    }
    return id;
  });
  const id = tx();
  emitChange('prices');
  res.status(201).json({ id });
});

r.put('/price-lists/:id', requireRole('manager'), (req, res) => {
  const id = Number(req.params.id);
  const tx = db.transaction(() => {
    const data = pick(req.body, ['name', 'valid_from', 'valid_to', 'is_default', 'active']);
    if (data.is_default) db.prepare('UPDATE price_lists SET is_default = 0').run();
    updateRow(db, 'price_lists', id, data);
    if (Array.isArray(req.body.prices)) {
      const up = db.prepare(
        `INSERT INTO prices(price_list_id, category_id, tiers, extra_day) VALUES (?,?,?,?)
         ON CONFLICT(price_list_id, category_id) DO UPDATE SET tiers = excluded.tiers, extra_day = excluded.extra_day`
      );
      for (const p of req.body.prices) {
        const tiers = {};
        for (const [k, v] of Object.entries(p.tiers || {})) if (v !== '' && v != null) tiers[k] = Number(v);
        up.run(id, p.category_id, JSON.stringify(tiers), Number(p.extra_day) || 0);
      }
    }
  });
  tx();
  audit(req.user.id, 'update', 'price_list', id);
  emitChange('prices');
  res.json({ ok: true });
});

r.delete('/price-lists/:id', requireRole('admin'), (req, res) => {
  const pl = db.prepare('SELECT * FROM price_lists WHERE id = ?').get(req.params.id);
  if (pl?.is_default) throw httpError(409, 'Die Standard-Preisliste kann nicht gelöscht werden');
  db.prepare('DELETE FROM price_lists WHERE id = ?').run(req.params.id);
  emitChange('prices');
  res.json({ ok: true });
});

/** Preisberechnung für Kategorien und Zeitraum */
r.post('/quote', (req, res) => {
  const { category_ids = [], start_at, end_at } = req.body;
  const days = rentalDays(start_at || new Date(), end_at || new Date());
  res.json({
    days,
    prices: Object.fromEntries(category_ids.map((id) => [id, priceFor(id, days, start_at || new Date())]))
  });
});

/* ---------------- Artikel ---------------- */

const ART_FIELDS = [
  'barcode', 'category_id', 'branch_id', 'brand', 'model', 'size', 'length_cm', 'serial_no', 'season',
  'purchase_date', 'purchase_price', 'status', 'condition', 'location', 'notes', 'last_service_at'
];

r.get('/articles', (req, res) => {
  const where = [];
  const p = {};
  if (req.query.q) {
    where.push(`(a.barcode LIKE @q OR a.brand LIKE @q OR a.model LIKE @q OR a.serial_no LIKE @q OR a.size LIKE @q)`);
    p.q = `%${req.query.q}%`;
  }
  if (req.query.category_id) {
    where.push('a.category_id = @cat');
    p.cat = req.query.category_id;
  }
  if (req.query.status) {
    where.push('a.status = @status');
    p.status = req.query.status;
  } else if (!req.query.all) {
    where.push("a.status NOT IN ('retired','sold')");
  }
  if (req.query.length) {
    where.push('ABS(a.length_cm - @len) <= 5');
    p.len = Number(req.query.length);
  }
  p.limit = Math.min(Number(req.query.limit) || 300, 5000);
  const rows = db
    .prepare(
      `SELECT a.*, c.name AS category_name, c.color AS category_color, c.needs_din
       FROM articles a JOIN categories c ON c.id = a.category_id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       ORDER BY c.sort, a.brand, a.length_cm, a.size, a.barcode LIMIT @limit`
    )
    .all(p);
  res.json(rows);
});

r.get('/articles/export.csv', requireRole('manager'), (req, res) => {
  const rows = db
    .prepare('SELECT a.*, c.name AS kategorie FROM articles a JOIN categories c ON c.id = a.category_id ORDER BY a.barcode')
    .all();
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="artikel.csv"');
  res.send(toCsv(rows));
});

/** Scan: Barcode nachschlagen inkl. aktuellem Vorgang */
r.get('/articles/barcode/:code', (req, res) => {
  const a = db
    .prepare(
      `SELECT a.*, c.name AS category_name, c.color AS category_color, c.needs_din
       FROM articles a JOIN categories c ON c.id = a.category_id WHERE a.barcode = ?`
    )
    .get(req.params.code.trim());
  if (!a) throw httpError(404, `Artikel ${req.params.code} nicht gefunden`);
  a.current = db
    .prepare(
      `SELECT ri.id AS item_id, r.id AS rental_id, r.contract_no, r.end_at, cu.first_name, cu.last_name
       FROM rental_items ri JOIN rentals r ON r.id = ri.rental_id JOIN customers cu ON cu.id = r.customer_id
       WHERE ri.article_id = ? AND ri.returned_at IS NULL AND r.status IN ('active','partial')`
    )
    .get(a.id);
  res.json(a);
});

r.get('/articles/:id', (req, res) => {
  const a = db
    .prepare(
      `SELECT a.*, c.name AS category_name, c.color AS category_color FROM articles a
       JOIN categories c ON c.id = a.category_id WHERE a.id = ?`
    )
    .get(req.params.id);
  if (!a) throw httpError(404, 'Artikel nicht gefunden');
  a.history = db
    .prepare(
      `SELECT ri.*, r.contract_no, r.start_at, r.end_at, cu.first_name, cu.last_name
       FROM rental_items ri JOIN rentals r ON r.id = ri.rental_id JOIN customers cu ON cu.id = r.customer_id
       WHERE ri.article_id = ? ORDER BY ri.issued_at DESC LIMIT 100`
    )
    .all(a.id);
  a.services = db
    .prepare('SELECT id, order_no, status, created_at, done_at, notes FROM service_orders WHERE article_id = ? ORDER BY created_at DESC')
    .all(a.id);
  res.json(a);
});

r.post('/articles', requireRole('manager'), (req, res) => {
  const data = pick(req.body, ART_FIELDS);
  if (!data.barcode || !data.category_id) throw httpError(400, 'Barcode und Kategorie erforderlich');
  if (db.prepare('SELECT 1 FROM articles WHERE barcode = ?').get(data.barcode)) throw httpError(409, 'Barcode existiert bereits');
  const id = insertRow(db, 'articles', data);
  audit(req.user.id, 'create', 'article', id);
  emitChange('articles', 'categories');
  res.status(201).json({ id });
});

/** Serienanlage: mehrere gleiche Artikel mit fortlaufenden Barcodes */
r.post('/articles/bulk', requireRole('manager'), (req, res) => {
  const { count = 1, start_barcode, sizes } = req.body;
  const base = pick(req.body, ART_FIELDS.filter((f) => f !== 'barcode' && f !== 'size'));
  if (!base.category_id || !start_barcode) throw httpError(400, 'Kategorie und Start-Barcode erforderlich');
  const m = String(start_barcode).match(/^(.*?)(\d+)$/);
  if (!m) throw httpError(400, 'Start-Barcode muss mit einer Zahl enden');
  const [, prefix, num] = m;
  const sizeList = sizes ? String(sizes).split(',').map((s) => s.trim()).filter(Boolean) : [null];
  const n = Math.min(Number(count) || 1, 1000);
  const created = [];
  db.transaction(() => {
    let k = 0;
    for (let i = 0; i < n * sizeList.length; i++) {
      let code;
      do code = prefix + String(Number(num) + k++).padStart(num.length, '0');
      while (db.prepare('SELECT 1 FROM articles WHERE barcode = ?').get(code));
      const size = sizeList[Math.floor(i / n)];
      const id = insertRow(db, 'articles', { ...base, barcode: code, size, length_cm: base.length_cm });
      created.push({ id, barcode: code });
    }
  })();
  audit(req.user.id, 'bulk_create', 'article', null, { count: created.length });
  emitChange('articles', 'categories');
  res.status(201).json(created);
});

r.put('/articles/:id', requireRole('manager'), (req, res) => {
  const data = pick(req.body, ART_FIELDS);
  if (data.barcode) {
    const dup = db.prepare('SELECT id FROM articles WHERE barcode = ? AND id != ?').get(data.barcode, req.params.id);
    if (dup) throw httpError(409, 'Barcode existiert bereits');
  }
  updateRow(db, 'articles', req.params.id, data);
  audit(req.user.id, 'update', 'article', Number(req.params.id), data.status ? { status: data.status } : null);
  emitChange('articles', 'categories');
  res.json({ ok: true });
});

/** Status schnell ändern (z.B. per Scan im Lager: in Service / verfügbar) */
r.post('/articles/status', (req, res) => {
  const { barcode, status, note } = req.body;
  const allowed = ['available', 'service', 'defect', 'retired'];
  if (!allowed.includes(status)) throw httpError(400, 'Ungültiger Status');
  const a = db.prepare('SELECT * FROM articles WHERE barcode = ?').get(String(barcode).trim());
  if (!a) throw httpError(404, 'Artikel nicht gefunden');
  if (a.status === 'rented') throw httpError(409, 'Artikel ist verliehen – bitte zuerst zurücknehmen');
  const extra = status === 'available' && a.status === 'service' ? ", last_service_at = datetime('now','localtime')" : '';
  db.prepare(`UPDATE articles SET status = ?, notes = COALESCE(?, notes) ${extra} WHERE id = ?`).run(status, note || null, a.id);
  audit(req.user.id, 'status', 'article', a.id, { from: a.status, to: status });
  emitChange('articles', 'categories');
  res.json({ ...a, status });
});

/* ---------------- Verfügbarkeit ---------------- */

/**
 * Verfügbarkeit je Kategorie für einen Zeitraum:
 * Bestand - im Zeitraum noch verliehen - reserviert (überlappend)
 */
export function availability(start, end, excludeReservationId = 0) {
  const cats = db.prepare("SELECT id, name, color, group_name FROM categories WHERE active = 1 ORDER BY sort, name").all();
  const out = [];
  for (const c of cats) {
    const total = db
      .prepare("SELECT COUNT(*) n FROM articles WHERE category_id = ? AND status NOT IN ('retired','sold','defect')")
      .get(c.id).n;
    const rented = db
      .prepare(
        `SELECT COUNT(*) n FROM rental_items ri JOIN rentals r ON r.id = ri.rental_id
         WHERE ri.category_id = ? AND ri.returned_at IS NULL AND r.status IN ('active','partial') AND r.end_at >= ?`
      )
      .get(c.id, start).n;
    const overdue = db
      .prepare(
        `SELECT COUNT(*) n FROM rental_items ri JOIN rentals r ON r.id = ri.rental_id
         WHERE ri.category_id = ? AND ri.returned_at IS NULL AND r.status IN ('active','partial') AND r.end_at < ?`
      )
      .get(c.id, start).n;
    const reserved = db
      .prepare(
        `SELECT COALESCE(SUM(l.quantity),0) n FROM reservation_lines l JOIN reservations s ON s.id = l.reservation_id
         WHERE l.category_id = ? AND s.status IN ('open','confirmed') AND s.start_at <= ? AND s.end_at >= ? AND s.id != ?`
      )
      .get(c.id, end, start, excludeReservationId).n;
    out.push({ ...c, total, rented: rented + overdue, reserved, free: total - rented - overdue - reserved });
  }
  return out;
}

r.get('/availability', (req, res) => {
  const start = req.query.start ? toLocal(req.query.start) : toLocal();
  const end = req.query.end ? toLocal(req.query.end) : start;
  res.json(availability(start, end, Number(req.query.exclude) || 0));
});

export default r;
