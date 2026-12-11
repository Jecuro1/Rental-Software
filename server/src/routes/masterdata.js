import { Router } from 'express';
import { db } from '../db.js';
import { pick, updateRow, insertRow, httpError } from '../util.js';
import { emitChange } from '../realtime.js';
import { requireRole } from '../auth.js';

/**
 * Verleih-Stammdaten: Gerätearten, Marken, Bindungen, Modelle, Preislisten (Rabatte) und Verkaufsartikel-Nachschlag.
 * Verleihgruppen sind die bestehenden „categories“ (routes/inventory.js), Verleihartikel die „articles“.
 */
const r = Router();

const num = (v) => (v === '' || v == null ? null : Number(String(v).replace(',', '.')));
const flag = (v) => (v ? 1 : 0);

function cleanProps(list) {
  if (!Array.isArray(list)) return '[]';
  const seen = new Set();
  const out = [];
  for (const p of list) {
    const label = String(p?.label || '').trim();
    if (!label) continue;
    let key = String(p.key || '').trim() || label.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'feld';
    while (seen.has(key)) key += '_';
    seen.add(key);
    out.push({ key, label, required: !!p.required });
  }
  return JSON.stringify(out.slice(0, 12));
}

/* ---------------- Gerätearten ---------------- */

r.get('/device-types', (req, res) => {
  const rows = db
    .prepare(
      `SELECT t.*, (SELECT COUNT(*) FROM categories c WHERE c.device_type_id = t.id) AS groups,
        (SELECT COUNT(*) FROM models m WHERE m.device_type_id = t.id) AS models
       FROM device_types t ORDER BY t.sort, t.name`
    )
    .all();
  for (const t of rows) t.properties = JSON.parse(t.properties || '[]');
  res.json(rows);
});

function deviceTypeData(body) {
  const d = pick(body, ['name', 'active', 'has_binding', 'sort']);
  if ('active' in d) d.active = flag(d.active);
  if ('has_binding' in d) d.has_binding = flag(d.has_binding);
  if (body.properties !== undefined) d.properties = cleanProps(body.properties);
  return d;
}

r.post('/device-types', requireRole('manager'), (req, res) => {
  const d = deviceTypeData(req.body);
  if (!String(d.name || '').trim()) throw httpError(400, 'Name erforderlich');
  const id = insertRow(db, 'device_types', d);
  emitChange('masterdata');
  res.status(201).json({ id });
});

r.put('/device-types/:id', requireRole('manager'), (req, res) => {
  const d = deviceTypeData(req.body);
  if ('name' in d && !String(d.name || '').trim()) throw httpError(400, 'Name erforderlich');
  updateRow(db, 'device_types', req.params.id, d);
  emitChange('masterdata', 'categories');
  res.json({ ok: true });
});

/* ---------------- Marken ---------------- */

r.get('/brands', (req, res) => {
  res.json(
    db
      .prepare(
        `SELECT b.*, (SELECT COUNT(*) FROM models m WHERE m.brand_id = b.id) AS models,
          (SELECT COUNT(*) FROM articles a WHERE a.brand = b.name COLLATE NOCASE) AS articles
         FROM brands b ORDER BY b.name COLLATE NOCASE`
      )
      .all()
  );
});

r.post('/brands', requireRole('manager'), (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) throw httpError(400, 'Name erforderlich');
  if (db.prepare('SELECT 1 FROM brands WHERE name = ? COLLATE NOCASE').get(name)) throw httpError(409, `Marke „${name}“ gibt es schon`);
  const id = insertRow(db, 'brands', { name, active: req.body.active === undefined ? 1 : flag(req.body.active) });
  emitChange('masterdata');
  res.status(201).json({ id });
});

r.put('/brands/:id', requireRole('manager'), (req, res) => {
  const d = pick(req.body, ['name', 'active']);
  if ('name' in d) {
    d.name = String(d.name || '').trim();
    if (!d.name) throw httpError(400, 'Name erforderlich');
    if (db.prepare('SELECT 1 FROM brands WHERE name = ? COLLATE NOCASE AND id != ?').get(d.name, req.params.id)) throw httpError(409, `Marke „${d.name}“ gibt es schon`);
  }
  if ('active' in d) d.active = flag(d.active);
  updateRow(db, 'brands', req.params.id, d);
  emitChange('masterdata');
  res.json({ ok: true });
});

/* ---------------- Bindungen ---------------- */

r.get('/bindings', (req, res) => {
  res.json(
    db
      .prepare(
        `SELECT b.*, br.name AS brand_name, (SELECT COUNT(*) FROM articles a WHERE a.binding_id = b.id) AS articles
         FROM bindings b LEFT JOIN brands br ON br.id = b.brand_id ORDER BY b.name COLLATE NOCASE`
      )
      .all()
  );
});

function bindingData(body) {
  const d = pick(body, ['name', 'type', 'brand_id', 'check_required', 'purchase_price', 'sale_price', 'active']);
  for (const k of ['check_required', 'active']) if (k in d) d[k] = flag(d[k]);
  for (const k of ['purchase_price', 'sale_price']) if (k in d) d[k] = num(d[k]) ?? 0;
  return d;
}

r.post('/bindings', requireRole('manager'), (req, res) => {
  const d = bindingData(req.body);
  if (!String(d.name || '').trim()) throw httpError(400, 'Bezeichnung erforderlich');
  const id = insertRow(db, 'bindings', d);
  emitChange('masterdata');
  res.status(201).json({ id });
});

r.put('/bindings/:id', requireRole('manager'), (req, res) => {
  const d = bindingData(req.body);
  if ('name' in d && !String(d.name || '').trim()) throw httpError(400, 'Bezeichnung erforderlich');
  updateRow(db, 'bindings', req.params.id, d);
  emitChange('masterdata');
  res.json({ ok: true });
});

/* ---------------- Modelle ---------------- */

r.get('/models', (req, res) => {
  res.json(
    db
      .prepare(
        `SELECT m.*, t.name AS device_type_name, br.name AS brand_name,
          (SELECT COUNT(*) FROM articles a WHERE a.model_id = m.id) AS articles
         FROM models m LEFT JOIN device_types t ON t.id = m.device_type_id LEFT JOIN brands br ON br.id = m.brand_id
         ORDER BY t.sort, t.name, br.name, m.name COLLATE NOCASE`
      )
      .all()
  );
});

function modelData(body) {
  const d = pick(body, ['device_type_id', 'name', 'year', 'brand_id', 'external_id', 'purchase_price', 'sale_price', 'active']);
  if ('active' in d) d.active = flag(d.active);
  for (const k of ['purchase_price', 'sale_price']) if (k in d) d[k] = num(d[k]) ?? 0;
  return d;
}

r.post('/models', requireRole('manager'), (req, res) => {
  const d = modelData(req.body);
  if (!String(d.name || '').trim()) throw httpError(400, 'Bezeichnung erforderlich');
  const id = insertRow(db, 'models', d);
  emitChange('masterdata');
  res.status(201).json({ id });
});

r.put('/models/:id', requireRole('manager'), (req, res) => {
  const d = modelData(req.body);
  if ('name' in d && !String(d.name || '').trim()) throw httpError(400, 'Bezeichnung erforderlich');
  updateRow(db, 'models', req.params.id, d);
  emitChange('masterdata');
  res.json({ ok: true });
});

/* ---------------- Preislisten (Rabatt in %) ---------------- */

r.get('/rate-lists', (req, res) => {
  const rows = db.prepare('SELECT * FROM rate_lists ORDER BY active DESC, name COLLATE NOCASE').all();
  const links = db.prepare('SELECT * FROM category_rate_lists').all();
  for (const l of rows) l.category_ids = links.filter((x) => x.rate_list_id === l.id).map((x) => x.category_id);
  res.json(rows);
});

function rateData(body) {
  const d = pick(body, ['name', 'percent', 'age_from', 'age_to', 'date_from', 'date_to', 'active']);
  if ('percent' in d) {
    d.percent = num(d.percent) ?? 0;
    if (d.percent < 0 || d.percent > 100) throw httpError(400, 'Rabatt muss zwischen 0 und 100 % liegen');
  }
  for (const k of ['age_from', 'age_to']) if (k in d) d[k] = num(d[k]);
  if ('active' in d) d.active = flag(d.active);
  return d;
}

r.post('/rate-lists', requireRole('manager'), (req, res) => {
  const d = rateData(req.body);
  if (!String(d.name || '').trim()) throw httpError(400, 'Bezeichnung erforderlich');
  const id = insertRow(db, 'rate_lists', d);
  emitChange('masterdata', 'prices');
  res.status(201).json({ id });
});

r.put('/rate-lists/:id', requireRole('manager'), (req, res) => {
  updateRow(db, 'rate_lists', req.params.id, rateData(req.body));
  emitChange('masterdata', 'prices');
  res.json({ ok: true });
});

/* ---------------- Verkaufsartikel (lokale Tabelle bis zur Warenwirtschafts-Schnittstelle) ---------------- */

r.get('/products/lookup/:code', (req, res) => {
  const code = String(req.params.code || '').trim();
  const p = db.prepare('SELECT * FROM products WHERE barcode = ? OR CAST(id AS TEXT) = ?').get(code, code);
  if (!p)
    throw httpError(
      404,
      `Verkaufsartikel ${code} nicht gefunden. Es gibt noch keine Schnittstelle zur Warenwirtschaft – Verkaufsartikel bitte unter Verleih-Stammdaten › Verkaufsartikel anlegen.`
    );
  res.json(p);
});

export default r;
