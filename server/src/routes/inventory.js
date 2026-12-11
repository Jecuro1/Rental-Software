import { Router } from 'express';
import { db, audit } from '../db.js';
import { pick, updateRow, insertRow, httpError, toCsv, toLocal } from '../util.js';
import { emitChange } from '../realtime.js';
import { requireRole } from '../auth.js';
import { priceFor, rentalDays, activePriceList, rateFor, groupPrice } from '../pricing.js';

const r = Router();

/* ---------------- Kategorien ---------------- */

r.get('/categories', (req, res) => {
  const rows = db
    .prepare(
      `SELECT c.*,
        (SELECT COUNT(*) FROM articles a WHERE a.category_id = c.id AND a.status NOT IN ('retired','sold')) AS total,
        (SELECT COUNT(*) FROM articles a WHERE a.category_id = c.id AND a.status = 'available') AS available,
        (SELECT COUNT(*) FROM articles a WHERE a.category_id = c.id AND a.status = 'rented') AS rented,
        (SELECT COUNT(*) FROM articles a WHERE a.category_id = c.id AND a.status IN ('service','defect')) AS in_service,
        t.name AS device_type_name, t.has_binding, t.properties
       FROM categories c LEFT JOIN device_types t ON t.id = c.device_type_id ORDER BY c.sort, c.name`
    )
    .all();
  const pl = activePriceList();
  const links = db.prepare('SELECT * FROM category_rate_lists').all();
  for (const c of rows) {
    c.properties = JSON.parse(c.properties || '[]');
    c.rate_list_ids = links.filter((l) => l.category_id === c.id).map((l) => l.rate_list_id);
    c.price_day1 = pl ? priceFor(c.id, 1, new Date(), pl.id) : 0;
  }
  res.json(rows);
});

/** Verleihgruppe mit Preistabelle der Standard-Preisliste (Tag 1–31, „ab Tag X“ = extra_day) */
r.get('/categories/:id', (req, res) => {
  const c = db.prepare('SELECT * FROM categories WHERE id = ?').get(req.params.id);
  if (!c) throw httpError(404, 'Verleihgruppe nicht gefunden');
  const pl = db.prepare('SELECT * FROM price_lists WHERE active = 1 AND is_default = 1 LIMIT 1').get();
  const row = pl && db.prepare('SELECT tiers, extra_day FROM prices WHERE price_list_id = ? AND category_id = ?').get(pl.id, c.id);
  c.price_list = pl ? { id: pl.id, name: pl.name } : null;
  c.tiers = row ? JSON.parse(row.tiers || '{}') : {};
  c.extra_day = row ? row.extra_day : 0;
  c.rate_list_ids = db.prepare('SELECT rate_list_id FROM category_rate_lists WHERE category_id = ?').all(c.id).map((x) => x.rate_list_id);
  res.json(c);
});

const CAT_FIELDS = [
  'name', 'group_name', 'color', 'needs_din', 'deposit', 'sort', 'active', 'device_type_id', 'reservable', 'no_discount',
  'no_commission', 'popup_text', 'swap_fee', 'price_h1', 'price_h2', 'price_h3', 'price_halfday', 'downgrade_after_days',
  'downgrade_to_id', 'service_after_rentals'
];
const CAT_NUM = ['deposit', 'swap_fee', 'price_h1', 'price_h2', 'price_h3', 'price_halfday', 'downgrade_after_days', 'service_after_rentals'];

function catData(body) {
  const d = pick(body, CAT_FIELDS);
  for (const k of CAT_NUM) if (k in d && d[k] != null) d[k] = Number(String(d[k]).replace(',', '.')) || 0;
  for (const k of ['deposit', 'swap_fee']) if (k in d && d[k] == null) d[k] = 0;
  for (const k of ['downgrade_after_days', 'service_after_rentals']) if (d[k] === 0) d[k] = null;
  return d;
}

/** Preistabelle (Standard-Preisliste) und Preislisten-Zuordnung einer Gruppe speichern */
function saveCatExtras(id, body) {
  if (body.tiers && typeof body.tiers === 'object') {
    const pl = db.prepare('SELECT id FROM price_lists WHERE active = 1 AND is_default = 1 LIMIT 1').get();
    if (!pl) throw httpError(409, 'Keine Standard-Preisliste vorhanden');
    const tiers = {};
    for (const [k, v] of Object.entries(body.tiers)) if (v !== '' && v != null && Number(k) >= 1 && Number(k) <= 31) tiers[k] = Number(String(v).replace(',', '.')) || 0;
    db.prepare(
      `INSERT INTO prices(price_list_id, category_id, tiers, extra_day) VALUES (?,?,?,?)
       ON CONFLICT(price_list_id, category_id) DO UPDATE SET tiers = excluded.tiers, extra_day = excluded.extra_day`
    ).run(pl.id, id, JSON.stringify(tiers), Number(String(body.extra_day ?? 0).replace(',', '.')) || 0);
  }
  if (Array.isArray(body.rate_list_ids)) {
    db.prepare('DELETE FROM category_rate_lists WHERE category_id = ?').run(id);
    const ins = db.prepare('INSERT OR IGNORE INTO category_rate_lists(category_id, rate_list_id) VALUES (?,?)');
    for (const rl of body.rate_list_ids) ins.run(id, Number(rl));
  }
}

r.post('/categories', requireRole('manager'), (req, res) => {
  const data = catData(req.body);
  if (!data.name) throw httpError(400, 'Name erforderlich');
  const id = db.transaction(() => {
    const nid = insertRow(db, 'categories', data);
    saveCatExtras(nid, req.body);
    return nid;
  })();
  emitChange('categories', 'prices');
  res.status(201).json({ id });
});

r.put('/categories/:id', requireRole('manager'), (req, res) => {
  const id = Number(req.params.id);
  const data = catData(req.body);
  if (data.downgrade_to_id && Number(data.downgrade_to_id) === id) throw httpError(400, 'Herabstufung in dieselbe Gruppe ist nicht möglich');
  db.transaction(() => {
    updateRow(db, 'categories', id, data);
    saveCatExtras(id, req.body);
  })();
  emitChange('categories', 'prices');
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

/** Preisberechnung für Kategorien und Zeitraum; optional mit Preisliste (Rabatt) bzw. Alter der Person */
r.post('/quote', (req, res) => {
  const { category_ids = [], start_at, end_at, rate_list_id, age } = req.body;
  const days = rentalDays(start_at || new Date(), end_at || new Date());
  const out = { days, prices: {} };
  if (rate_list_id != null || age != null) out.rates = {};
  for (const id of category_ids) {
    const base = priceFor(id, days, start_at || new Date());
    out.prices[id] = base;
    if (out.rates) {
      const rate = rateFor(id, { rateListId: rate_list_id, age, date: start_at || new Date() });
      out.rates[id] = rate ? { ...rate, price: groupPrice(base, rate.percent) } : null;
      if (rate) out.prices[id] = out.rates[id].price;
    }
  }
  res.json(out);
});

/* ---------------- Artikel ---------------- */

const ART_FIELDS = [
  'barcode', 'category_id', 'branch_id', 'brand', 'model', 'size', 'length_cm', 'serial_no', 'season',
  'purchase_date', 'purchase_price', 'status', 'condition', 'location', 'notes', 'last_service_at',
  'barcode2', 'manufacturer_code', 'item_state', 'service_lock', 'model_id', 'binding_id', 'sale_price', 'multi_rent',
  'notes_popup', 'product_id', 'attrs'
];
export const ITEM_STATES = ['OK', 'Defekt', 'Verschlissen', 'Verschliffen', 'Gestohlen', 'Abgängig'];

/** Artikel-Daten prüfen und normalisieren (Codes, Status, Zusatzfelder) */
function articleData(body, id = 0) {
  const d = pick(body, ART_FIELDS);
  for (const k of ['barcode', 'barcode2']) if (k in d && d[k] != null) d[k] = String(d[k]).trim() || null;
  if ('item_state' in d && !ITEM_STATES.includes(d.item_state)) throw httpError(400, 'Ungültiger Artikelstatus');
  for (const k of ['service_lock', 'multi_rent', 'notes_popup']) if (k in d) d[k] = d[k] ? 1 : 0;
  if ('attrs' in d) d.attrs = JSON.stringify(d.attrs && typeof d.attrs === 'object' ? d.attrs : {});
  for (const code of [d.barcode, d.barcode2].filter(Boolean)) {
    const dup = db.prepare('SELECT barcode FROM articles WHERE (barcode = ? OR barcode2 = ?) AND id != ?').get(code, code, id);
    if (dup) throw httpError(409, `Code ${code} ist schon bei Artikel ${dup.barcode} vergeben`);
  }
  if (d.barcode && d.barcode2 && d.barcode === d.barcode2) throw httpError(400, 'Code und Zweitcode müssen verschieden sein');
  return d;
}
const parseArticle = (a) => {
  if (a) a.attrs = JSON.parse(a.attrs || '{}');
  return a;
};

r.get('/articles', (req, res) => {
  const where = [];
  const p = {};
  if (req.query.q) {
    where.push(`(a.barcode LIKE @q OR a.barcode2 LIKE @q OR a.manufacturer_code LIKE @q OR a.brand LIKE @q OR a.model LIKE @q OR a.serial_no LIKE @q OR a.size LIKE @q OR CAST(a.length_cm AS TEXT) LIKE @q OR c.name LIKE @q)`);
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
      `SELECT a.*, c.name AS category_name, c.color AS category_color, c.needs_din, mo.image AS model_image
       FROM articles a JOIN categories c ON c.id = a.category_id LEFT JOIN models mo ON mo.id = a.model_id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       ORDER BY c.sort, a.brand, a.length_cm, a.size, a.barcode LIMIT @limit`
    )
    .all(p);
  res.json(rows.map(parseArticle));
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
      `SELECT a.*, c.name AS category_name, c.color AS category_color, c.needs_din, c.popup_text AS category_popup, mo.image AS model_image
       FROM articles a JOIN categories c ON c.id = a.category_id LEFT JOIN models mo ON mo.id = a.model_id WHERE a.barcode = @c OR a.barcode2 = @c
       ORDER BY a.barcode = @c DESC LIMIT 1`
    )
    .get({ c: req.params.code.trim() });
  if (!a) throw httpError(404, `Artikel ${req.params.code} nicht gefunden`);
  a.current = db
    .prepare(
      `SELECT ri.id AS item_id, r.id AS rental_id, r.contract_no, r.end_at, cu.first_name, cu.last_name
       FROM rental_items ri JOIN rentals r ON r.id = ri.rental_id JOIN customers cu ON cu.id = r.customer_id
       WHERE ri.article_id = ? AND ri.returned_at IS NULL AND r.status IN ('active','partial')`
    )
    .get(a.id);
  res.json(parseArticle(a));
});

r.get('/articles/:id', (req, res) => {
  const a = db
    .prepare(
      `SELECT a.*, c.name AS category_name, c.color AS category_color, c.device_type_id, t.name AS device_type_name,
        t.has_binding, t.properties, b.name AS binding_name, b.sale_price AS binding_sale_price,
        b.purchase_price AS binding_purchase_price, m.name AS model_name, m.image AS model_image, p.name AS product_name, p.barcode AS product_barcode
       FROM articles a JOIN categories c ON c.id = a.category_id LEFT JOIN device_types t ON t.id = c.device_type_id
       LEFT JOIN bindings b ON b.id = a.binding_id LEFT JOIN models m ON m.id = a.model_id LEFT JOIN products p ON p.id = a.product_id
       WHERE a.id = ?`
    )
    .get(req.params.id);
  if (!a) throw httpError(404, 'Artikel nicht gefunden');
  parseArticle(a);
  a.properties = JSON.parse(a.properties || '[]');
  a.changes = db
    .prepare(
      `SELECT l.id, l.action, l.details, l.created_at, u.display_name AS user_name FROM audit_log l
       LEFT JOIN users u ON u.id = l.user_id WHERE l.entity = 'article' AND l.entity_id = ? ORDER BY l.id DESC LIMIT 100`
    )
    .all(a.id);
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
  const data = articleData(req.body);
  if (!data.barcode || !data.category_id) throw httpError(400, 'Barcode und Kategorie erforderlich');
  const id = insertRow(db, 'articles', data);
  audit(req.user.id, 'create', 'article', id);
  emitChange('articles', 'categories');
  res.status(201).json({ id });
});

/** Serienanlage: mehrere gleiche Artikel mit fortlaufenden Barcodes */
r.post('/articles/bulk', requireRole('manager'), (req, res) => {
  const { count = 1, start_barcode, sizes } = req.body;
  const base = pick(req.body, ART_FIELDS.filter((f) => !['barcode', 'barcode2', 'size'].includes(f)));
  if (base.attrs && typeof base.attrs === 'object') base.attrs = JSON.stringify(base.attrs);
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
  const id = Number(req.params.id);
  const old = db.prepare('SELECT * FROM articles WHERE id = ?').get(id);
  if (!old) throw httpError(404, 'Artikel nicht gefunden');
  const data = articleData(req.body, id);
  if ('barcode' in data && !data.barcode) throw httpError(400, 'Code erforderlich');
  updateRow(db, 'articles', id, data);
  // Protokoll: welche Felder sich wie geändert haben (Reiter „Verlauf“ im Artikel-Fenster)
  const changed = {};
  for (const [k, v] of Object.entries(data)) if (String(old[k] ?? '') !== String(v ?? '')) changed[k] = [old[k], v];
  audit(req.user.id, 'update', 'article', id, Object.keys(changed).length ? changed : null);
  emitChange('articles', 'categories');
  res.json({ ok: true });
});

/** Status schnell ändern (z.B. per Scan im Lager: in Service / verfügbar) */
r.post('/articles/status', (req, res) => {
  const { barcode, status, note } = req.body;
  const allowed = ['available', 'service', 'defect', 'retired'];
  if (!allowed.includes(status)) throw httpError(400, 'Ungültiger Status');
  const code = String(barcode).trim();
  const a = db.prepare('SELECT * FROM articles WHERE barcode = ? OR barcode2 = ? ORDER BY barcode = ? DESC').get(code, code, code);
  if (!a) throw httpError(404, 'Artikel nicht gefunden');
  if (a.status === 'rented') throw httpError(409, 'Artikel ist verliehen – bitte zuerst zurücknehmen');
  const extra = status === 'available' && a.status === 'service' ? ", last_service_at = datetime('now','localtime'), service_lock = 0" : '';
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
  const now = toLocal();
  const cats = db.prepare("SELECT id, name, color, group_name FROM categories WHERE active = 1 ORDER BY sort, name").all();
  const out = [];
  for (const c of cats) {
    const total = db
      .prepare("SELECT COUNT(*) n FROM articles WHERE category_id = ? AND status NOT IN ('retired','sold','defect')")
      .get(c.id).n;
    // Unterwegs im Zeitraum: Rückgabe erst nach Beginn ODER bereits überfällig (noch nicht zurück)
    const rented = db
      .prepare(
        `SELECT COUNT(*) n FROM rental_items ri JOIN rentals r ON r.id = ri.rental_id
         WHERE ri.category_id = ? AND ri.returned_at IS NULL AND r.status IN ('active','partial')
           AND (r.end_at >= ? OR r.end_at < ?)`
      )
      .get(c.id, start, now).n;
    const reserved = db
      .prepare(
        `SELECT COALESCE(SUM(l.quantity),0) n FROM reservation_lines l JOIN reservations s ON s.id = l.reservation_id
         WHERE l.category_id = ? AND s.status IN ('open','confirmed') AND s.start_at <= ? AND s.end_at >= ? AND s.id != ?`
      )
      .get(c.id, end, start, excludeReservationId).n;
    out.push({ ...c, total, rented, reserved, free: total - rented - reserved });
  }
  return out;
}

r.get('/availability', (req, res) => {
  const start = req.query.start ? toLocal(req.query.start) : toLocal();
  const end = req.query.end ? toLocal(req.query.end) : start;
  res.json(availability(start, end, Number(req.query.exclude) || 0));
});

export default r;
