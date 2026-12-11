import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { config } from './config.js';

fs.mkdirSync(path.dirname(config.dbFile), { recursive: true });

export const db = new Database(config.dbFile);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

/**
 * Migrationen: jede Migration läuft genau einmal (user_version).
 * Neue Änderungen IMMER als neue Migration anhängen, nie bestehende ändern.
 */
const migrations = [
  // 1 – Grundschema
  `
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );

  CREATE TABLE branches (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    address TEXT,
    phone TEXT,
    active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    pin_hash TEXT,
    role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin','manager','staff')),
    branch_id INTEGER REFERENCES branches(id),
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE customers (
    id INTEGER PRIMARY KEY,
    customer_no TEXT UNIQUE,
    first_name TEXT,
    last_name TEXT NOT NULL,
    company TEXT,
    email TEXT,
    phone TEXT,
    street TEXT,
    zip TEXT,
    city TEXT,
    country TEXT DEFAULT 'AT',
    birth_date TEXT,
    id_document TEXT,
    hotel TEXT,
    language TEXT DEFAULT 'de',
    discount_percent REAL NOT NULL DEFAULT 0,
    height_cm INTEGER,
    weight_kg INTEGER,
    shoe_size REAL,
    sole_length_mm INTEGER,
    skier_type TEXT,
    notes TEXT,
    blocked INTEGER NOT NULL DEFAULT 0,
    gdpr_consent INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  CREATE INDEX idx_customers_name ON customers(last_name, first_name);
  CREATE INDEX idx_customers_phone ON customers(phone);

  CREATE TABLE categories (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    group_name TEXT NOT NULL DEFAULT 'Ski',
    color TEXT DEFAULT '#3b82f6',
    needs_din INTEGER NOT NULL DEFAULT 0,
    deposit REAL NOT NULL DEFAULT 0,
    sort INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1
  );

  -- Preislisten: tiers = JSON { "1": 30, "2": 55, ... }, extra_day = Preis je weiterem Tag
  CREATE TABLE price_lists (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    valid_from TEXT,
    valid_to TEXT,
    is_default INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE prices (
    id INTEGER PRIMARY KEY,
    price_list_id INTEGER NOT NULL REFERENCES price_lists(id) ON DELETE CASCADE,
    category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    tiers TEXT NOT NULL DEFAULT '{}',
    extra_day REAL NOT NULL DEFAULT 0,
    UNIQUE (price_list_id, category_id)
  );

  CREATE TABLE articles (
    id INTEGER PRIMARY KEY,
    barcode TEXT NOT NULL UNIQUE,
    category_id INTEGER NOT NULL REFERENCES categories(id),
    branch_id INTEGER REFERENCES branches(id),
    brand TEXT,
    model TEXT,
    size TEXT,
    length_cm INTEGER,
    serial_no TEXT,
    season TEXT,
    purchase_date TEXT,
    purchase_price REAL,
    status TEXT NOT NULL DEFAULT 'available'
      CHECK (status IN ('available','rented','reserved','service','defect','retired','sold')),
    condition TEXT NOT NULL DEFAULT 'gut',
    rental_count INTEGER NOT NULL DEFAULT 0,
    rental_days INTEGER NOT NULL DEFAULT 0,
    revenue REAL NOT NULL DEFAULT 0,
    last_service_at TEXT,
    location TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  CREATE INDEX idx_articles_cat ON articles(category_id, status);

  CREATE TABLE rentals (
    id INTEGER PRIMARY KEY,
    contract_no TEXT NOT NULL UNIQUE,
    customer_id INTEGER NOT NULL REFERENCES customers(id),
    branch_id INTEGER REFERENCES branches(id),
    user_id INTEGER REFERENCES users(id),
    reservation_id INTEGER,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','partial','closed','cancelled')),
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    days INTEGER NOT NULL DEFAULT 1,
    subtotal REAL NOT NULL DEFAULT 0,
    discount_percent REAL NOT NULL DEFAULT 0,
    discount_amount REAL NOT NULL DEFAULT 0,
    late_fee REAL NOT NULL DEFAULT 0,
    damage_fee REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL DEFAULT 0,
    paid REAL NOT NULL DEFAULT 0,
    deposit REAL NOT NULL DEFAULT 0,
    deposit_type TEXT,
    deposit_returned INTEGER NOT NULL DEFAULT 0,
    insurance INTEGER NOT NULL DEFAULT 0,
    insurance_fee REAL NOT NULL DEFAULT 0,
    notes TEXT,
    signature TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    closed_at TEXT
  );
  CREATE INDEX idx_rentals_status ON rentals(status, end_at);
  CREATE INDEX idx_rentals_customer ON rentals(customer_id);

  CREATE TABLE rental_persons (
    id INTEGER PRIMARY KEY,
    rental_id INTEGER NOT NULL REFERENCES rentals(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    birth_year INTEGER,
    height_cm INTEGER,
    weight_kg INTEGER,
    shoe_size REAL,
    sole_length_mm INTEGER,
    skier_type TEXT,
    din REAL,
    skier_code TEXT
  );

  CREATE TABLE rental_items (
    id INTEGER PRIMARY KEY,
    rental_id INTEGER NOT NULL REFERENCES rentals(id) ON DELETE CASCADE,
    person_id INTEGER REFERENCES rental_persons(id) ON DELETE SET NULL,
    article_id INTEGER NOT NULL REFERENCES articles(id),
    category_id INTEGER NOT NULL REFERENCES categories(id),
    price REAL NOT NULL DEFAULT 0,
    din REAL,
    issued_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    returned_at TEXT,
    returned_by INTEGER REFERENCES users(id),
    damage_note TEXT,
    damage_fee REAL NOT NULL DEFAULT 0,
    swapped_from INTEGER REFERENCES rental_items(id)
  );
  CREATE INDEX idx_rental_items_article ON rental_items(article_id, returned_at);

  CREATE TABLE reservations (
    id INTEGER PRIMARY KEY,
    reservation_no TEXT NOT NULL UNIQUE,
    customer_id INTEGER NOT NULL REFERENCES customers(id),
    branch_id INTEGER REFERENCES branches(id),
    user_id INTEGER REFERENCES users(id),
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','confirmed','picked_up','cancelled','no_show')),
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'Theke',
    prepaid REAL NOT NULL DEFAULT 0,
    estimated_total REAL NOT NULL DEFAULT 0,
    notes TEXT,
    rental_id INTEGER REFERENCES rentals(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  CREATE INDEX idx_reservations_dates ON reservations(status, start_at, end_at);

  CREATE TABLE reservation_lines (
    id INTEGER PRIMARY KEY,
    reservation_id INTEGER NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
    category_id INTEGER NOT NULL REFERENCES categories(id),
    person_name TEXT,
    height_cm INTEGER,
    weight_kg INTEGER,
    shoe_size REAL,
    skier_type TEXT,
    quantity INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE service_types (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    price REAL NOT NULL DEFAULT 0,
    duration_min INTEGER NOT NULL DEFAULT 30,
    active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE service_orders (
    id INTEGER PRIMARY KEY,
    order_no TEXT NOT NULL UNIQUE,
    customer_id INTEGER REFERENCES customers(id),
    article_id INTEGER REFERENCES articles(id),
    branch_id INTEGER REFERENCES branches(id),
    user_id INTEGER REFERENCES users(id),
    kind TEXT NOT NULL DEFAULT 'customer' CHECK (kind IN ('customer','internal')),
    equipment TEXT,
    status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received','in_progress','ready','picked_up','cancelled')),
    priority INTEGER NOT NULL DEFAULT 0,
    due_at TEXT,
    total REAL NOT NULL DEFAULT 0,
    paid REAL NOT NULL DEFAULT 0,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    done_at TEXT
  );

  CREATE TABLE service_order_lines (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES service_orders(id) ON DELETE CASCADE,
    service_type_id INTEGER REFERENCES service_types(id),
    description TEXT NOT NULL,
    price REAL NOT NULL DEFAULT 0,
    done INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE depot_slots (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    branch_id INTEGER REFERENCES branches(id),
    size TEXT DEFAULT 'Standard',
    season_price REAL NOT NULL DEFAULT 0,
    day_price REAL NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE depot_bookings (
    id INTEGER PRIMARY KEY,
    slot_id INTEGER NOT NULL REFERENCES depot_slots(id),
    customer_id INTEGER NOT NULL REFERENCES customers(id),
    start_at TEXT NOT NULL,
    end_at TEXT,
    price REAL NOT NULL DEFAULT 0,
    paid REAL NOT NULL DEFAULT 0,
    items TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended')),
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE products (
    id INTEGER PRIMARY KEY,
    barcode TEXT UNIQUE,
    name TEXT NOT NULL,
    price REAL NOT NULL DEFAULT 0,
    tax_rate REAL NOT NULL DEFAULT 20,
    stock INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1
  );

  -- Kassenbuch: jede Zahlung (Miete, Service, Depot, Verkauf, Kaution, Einlage/Entnahme)
  CREATE TABLE payments (
    id INTEGER PRIMARY KEY,
    ref_type TEXT NOT NULL,
    ref_id INTEGER,
    customer_id INTEGER REFERENCES customers(id),
    branch_id INTEGER REFERENCES branches(id),
    user_id INTEGER REFERENCES users(id),
    amount REAL NOT NULL,
    method TEXT NOT NULL DEFAULT 'bar' CHECK (method IN ('bar','karte','rechnung','gutschein','online')),
    tax_rate REAL NOT NULL DEFAULT 20,
    text TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  CREATE INDEX idx_payments_date ON payments(created_at);

  CREATE TABLE counters (
    name TEXT PRIMARY KEY,
    value INTEGER NOT NULL
  );

  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY,
    user_id INTEGER,
    action TEXT NOT NULL,
    entity TEXT,
    entity_id INTEGER,
    details TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
  );
  `,

  // 2 – Verleih-Stammdaten: Gerätearten, Marken, Bindungen, Modelle, Preislisten-Rabatte; Verleihgruppen (= categories)
  //     und Verleihartikel (= articles) erweitert. Nur neue Tabellen/Spalten – bestehende Daten bleiben unverändert.
  () => {
    db.exec(`
    CREATE TABLE device_types (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      has_binding INTEGER NOT NULL DEFAULT 0,
      properties TEXT NOT NULL DEFAULT '[]',
      sort INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE brands (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE COLLATE NOCASE,
      active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE bindings (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT,
      brand_id INTEGER REFERENCES brands(id),
      check_required INTEGER NOT NULL DEFAULT 1,
      purchase_price REAL NOT NULL DEFAULT 0,
      sale_price REAL NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE TABLE models (
      id INTEGER PRIMARY KEY,
      device_type_id INTEGER REFERENCES device_types(id),
      name TEXT NOT NULL,
      year TEXT,
      brand_id INTEGER REFERENCES brands(id),
      external_id TEXT,
      purchase_price REAL NOT NULL DEFAULT 0,
      sale_price REAL NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    -- Preislisten als Prozent-Rabatt auf den Standardpreis (z. B. Hausgast 20 %, Kinder nach Alter)
    CREATE TABLE rate_lists (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      percent REAL NOT NULL DEFAULT 0,
      age_from INTEGER,
      age_to INTEGER,
      date_from TEXT,
      date_to TEXT,
      active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE category_rate_lists (
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      rate_list_id INTEGER NOT NULL REFERENCES rate_lists(id) ON DELETE CASCADE,
      PRIMARY KEY (category_id, rate_list_id)
    );

    ALTER TABLE categories ADD COLUMN device_type_id INTEGER REFERENCES device_types(id);
    ALTER TABLE categories ADD COLUMN reservable INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE categories ADD COLUMN no_discount INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE categories ADD COLUMN no_commission INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE categories ADD COLUMN popup_text TEXT;
    ALTER TABLE categories ADD COLUMN swap_fee REAL NOT NULL DEFAULT 0;
    ALTER TABLE categories ADD COLUMN price_h1 REAL;
    ALTER TABLE categories ADD COLUMN price_h2 REAL;
    ALTER TABLE categories ADD COLUMN price_h3 REAL;
    ALTER TABLE categories ADD COLUMN price_halfday REAL;
    ALTER TABLE categories ADD COLUMN downgrade_after_days INTEGER;
    ALTER TABLE categories ADD COLUMN downgrade_to_id INTEGER REFERENCES categories(id);
    ALTER TABLE categories ADD COLUMN service_after_rentals INTEGER;

    ALTER TABLE articles ADD COLUMN barcode2 TEXT;
    ALTER TABLE articles ADD COLUMN manufacturer_code TEXT;
    ALTER TABLE articles ADD COLUMN item_state TEXT NOT NULL DEFAULT 'OK';
    ALTER TABLE articles ADD COLUMN service_lock INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE articles ADD COLUMN model_id INTEGER REFERENCES models(id);
    ALTER TABLE articles ADD COLUMN binding_id INTEGER REFERENCES bindings(id);
    ALTER TABLE articles ADD COLUMN sale_price REAL;
    ALTER TABLE articles ADD COLUMN multi_rent INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE articles ADD COLUMN notes_popup INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE articles ADD COLUMN product_id INTEGER REFERENCES products(id);
    ALTER TABLE articles ADD COLUMN attrs TEXT NOT NULL DEFAULT '{}';
    CREATE UNIQUE INDEX idx_articles_barcode2 ON articles(barcode2) WHERE barcode2 IS NOT NULL;

    ALTER TABLE products ADD COLUMN purchase_price REAL;
    `);
    seedMasterData();
  },
  // 3 – Bilder an Artikel und Modell (Datei im Datenverzeichnis „bilder“, hier nur der Dateiname)
  `
  ALTER TABLE articles ADD COLUMN image TEXT;
  ALTER TABLE models ADD COLUMN image TEXT;
  `
];

const P = (key, label, required = false) => ({ key, label, required });
/** Vorbelegung der Gerätearten: Eigenschaften = Zusatzfelder im Artikel-Fenster (length_cm/size = eigene Spalten) */
export const DEVICE_TYPE_DEFAULTS = [
  ['Ski', 1, [P('length_cm', 'Länge (cm)', true), P('mark', 'Kennzeichen'), P('color', 'Farbe'), P('jupiter', 'Jupiter-Code'), P('performance', 'Ski-Performance'), P('corr_r', 'Korrekturwert rechts'), P('corr_l', 'Korrekturwert links')]],
  ['Snowboard', 1, [P('length_cm', 'Länge (cm)', true), P('mark', 'Kennzeichen'), P('color', 'Farbe')]],
  ['Skischuh', 0, [P('size', 'Schuhgröße', true), P('sole', 'Sohle (mm)'), P('color', 'Farbe')]],
  ['Snowboardschuh', 0, [P('size', 'Schuhgröße', true), P('color', 'Farbe')]],
  ['Helm', 0, [P('size', 'Größe', true), P('mark', 'Kennzeichen'), P('color', 'Farbe')]],
  ['Rodel', 0, [P('color', 'Farbe')]],
  ['Langlaufset', 0, [P('length_cm', 'Länge (cm)'), P('size', 'Schuhgröße')]],
  ['Stöcke', 0, [P('length_cm', 'Länge (cm)')]],
  ['Bike', 0, [P('size', 'Rahmengröße'), P('color', 'Farbe')]],
  ['Bekleidung', 0, [P('size', 'Größe'), P('color', 'Farbe')]],
  ['Sonstige', 0, []]
];
const BRAND_DEFAULTS = ['Alpina', 'Armada', 'Atomic', 'Burton', 'Fischer', 'Head', 'K2', 'Kästle', 'Nordica', 'Petzl', 'Rossignol', 'Salomon', 'Tecnica', 'Uvex', 'Völkl'];

function seedMasterData() {
  const ins = db.prepare('INSERT INTO device_types(name, has_binding, properties, sort) VALUES (?,?,?,?)');
  DEVICE_TYPE_DEFAULTS.forEach(([name, b, props], i) => ins.run(name, b, JSON.stringify(props), i));
  const insB = db.prepare('INSERT OR IGNORE INTO brands(name) VALUES (?)');
  for (const b of BRAND_DEFAULTS) insB.run(b);
  // Marken aus vorhandenen Artikeln übernehmen (bestehende Datenbanken)
  for (const { brand } of db.prepare("SELECT DISTINCT TRIM(brand) AS brand FROM articles WHERE TRIM(COALESCE(brand,'')) != ''").all()) insB.run(brand);
  linkDeviceTypes();
}

/** Verleihgruppen ohne Geräteart nach Name/Gruppe zuordnen (einmalig nach Migration bzw. Erstinstallation) */
export function linkDeviceTypes() {
  const types = Object.fromEntries(db.prepare('SELECT id, name FROM device_types').all().map((t) => [t.name, t.id]));
  const guess = (c) => {
    const n = `${c.name} ${c.group_name || ''}`.toLowerCase();
    if (/helm/.test(n)) return 'Helm';
    if (/snowboard/.test(n) && /(boot|schuh)/.test(n)) return 'Snowboardschuh';
    if (/(schuh|boot)/.test(n)) return 'Skischuh';
    if (/snowboard/.test(n)) return 'Snowboard';
    if (/langlauf/.test(n)) return 'Langlaufset';
    if (/rodel/.test(n)) return 'Rodel';
    if (/st(ö|oe)ck/.test(n)) return 'Stöcke';
    if (/bike|rad/.test(n)) return 'Bike';
    if (/ski|touren/.test(n)) return 'Ski';
    return null;
  };
  const up = db.prepare('UPDATE categories SET device_type_id = ? WHERE id = ?');
  for (const c of db.prepare('SELECT id, name, group_name FROM categories WHERE device_type_id IS NULL').all()) {
    const t = types[guess(c)];
    if (t) up.run(t, c.id);
  }
}

function migrate() {
  const current = db.pragma('user_version', { simple: true });
  for (let i = current; i < migrations.length; i++) {
    db.transaction(() => {
      if (typeof migrations[i] === 'function') migrations[i]();
      else db.exec(migrations[i]);
      db.pragma(`user_version = ${i + 1}`);
    })();
    console.log(`[db] Migration ${i + 1} angewendet`);
  }
}

/** Fortlaufende Nummern, z.B. Vertragsnummern: V-2026-000123 */
export function nextNumber(name, prefix) {
  const row = db
    .prepare(
      `INSERT INTO counters(name, value) VALUES (?, 1)
       ON CONFLICT(name) DO UPDATE SET value = value + 1
       RETURNING value`
    )
    .get(name);
  const year = new Date().getFullYear();
  return `${prefix}-${year}-${String(row.value).padStart(6, '0')}`;
}

export function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const out = {};
  for (const r of rows) {
    try {
      out[r.key] = JSON.parse(r.value);
    } catch {
      out[r.key] = r.value;
    }
  }
  return out;
}

export function setSetting(key, value) {
  db.prepare(
    'INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, JSON.stringify(value));
}

export function audit(userId, action, entity, entityId, details) {
  db.prepare(
    'INSERT INTO audit_log(user_id, action, entity, entity_id, details) VALUES (?,?,?,?,?)'
  ).run(userId ?? null, action, entity ?? null, entityId ?? null, details ? JSON.stringify(details) : null);
}

function seed() {
  const hasUsers = db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0;
  if (hasUsers) return;
  console.log('[db] Erstinstallation – lege Grunddaten an');

  const defaults = {
    company_name: 'Mein Sportverleih',
    company_address: 'Dorfstraße 1, 6580 St. Anton am Arlberg',
    company_phone: '+43 5446 0000',
    company_email: 'info@example.com',
    company_uid: 'ATU00000000',
    currency: 'EUR',
    tax_rate: 20,
    late_fee_mode: 'extra_day',
    grace_minutes: 60,
    insurance_percent: 10,
    contract_terms:
      'Der Mieter übernimmt die Ausrüstung in einwandfreiem Zustand und haftet für Verlust und Beschädigung. ' +
      'Die Bindungseinstellung erfolgte nach ISO 11088 auf Basis der Angaben des Mieters. ' +
      'Bei verspäteter Rückgabe wird jeder angefangene Tag zusätzlich verrechnet.',
    return_hour: 17
  };
  for (const [k, v] of Object.entries(defaults)) setSetting(k, v);

  const branchId = db
    .prepare('INSERT INTO branches(name, address) VALUES (?, ?)')
    .run('Hauptfiliale', defaults.company_address).lastInsertRowid;

  db.prepare(
    'INSERT INTO users(username, display_name, password_hash, role, branch_id) VALUES (?,?,?,?,?)'
  ).run('admin', 'Administrator', bcrypt.hashSync('admin', 10), 'admin', branchId);

  const cats = [
    ['Ski Premium', 'Ski', '#2563eb', 1, 100],
    ['Ski Standard', 'Ski', '#3b82f6', 1, 50],
    ['Ski Kinder', 'Ski', '#06b6d4', 1, 30],
    ['Snowboard', 'Snowboard', '#8b5cf6', 0, 50],
    ['Skischuhe', 'Schuhe', '#f59e0b', 0, 0],
    ['Snowboardboots', 'Schuhe', '#f97316', 0, 0],
    ['Helm', 'Zubehör', '#10b981', 0, 0],
    ['Tourenski', 'Touren', '#ef4444', 1, 100],
    ['Langlaufski', 'Langlauf', '#14b8a6', 0, 30]
  ];
  const insCat = db.prepare(
    'INSERT INTO categories(name, group_name, color, needs_din, deposit, sort) VALUES (?,?,?,?,?,?)'
  );
  const catIds = cats.map((c, i) => insCat.run(...c, i).lastInsertRowid);

  const plId = db
    .prepare('INSERT INTO price_lists(name, is_default) VALUES (?, 1)')
    .run('Hauptsaison').lastInsertRowid;
  const base = [42, 32, 18, 32, 18, 16, 8, 45, 20];
  const insPrice = db.prepare('INSERT INTO prices(price_list_id, category_id, tiers, extra_day) VALUES (?,?,?,?)');
  catIds.forEach((cid, i) => {
    const b = base[i];
    const tiers = {};
    // degressive Staffel: jeder Folgetag günstiger
    let sum = 0;
    for (let d = 1; d <= 7; d++) {
      sum += d === 1 ? b : Math.round(b * (d <= 3 ? 0.9 : 0.75));
      tiers[d] = sum;
    }
    insPrice.run(plId, cid, JSON.stringify(tiers), Math.round(b * 0.7));
  });

  // Demo-Artikel
  const brands = {
    0: [['Atomic', 'Redster X9'], ['Head', 'Supershape e-Rally'], ['Völkl', 'Deacon 84']],
    1: [['Fischer', 'RC One 78'], ['Rossignol', 'Experience 80'], ['Salomon', 'S/Max 8']],
    2: [['Atomic', 'Redster J4'], ['Head', 'Supershape Team']],
    3: [['Burton', 'Custom'], ['Nitro', 'Team']],
    4: [['Atomic', 'Hawx Prime'], ['Lange', 'LX 90'], ['Head', 'Edge LYT']],
    5: [['Burton', 'Moto'], ['Salomon', 'Launch']],
    6: [['Uvex', 'Wanted'], ['Salomon', 'Pioneer']],
    7: [['Dynafit', 'Blacklight 88'], ['Black Diamond', 'Helio 95']],
    8: [['Fischer', 'Twin Skin'], ['Madshus', 'Active']]
  };
  const insArt = db.prepare(
    `INSERT INTO articles(barcode, category_id, branch_id, brand, model, size, length_cm, season, condition)
     VALUES (?,?,?,?,?,?,?,?,?)`
  );
  let n = 1000;
  catIds.forEach((cid, i) => {
    const list = brands[i];
    for (let k = 0; k < 8; k++) {
      const [brand, model] = list[k % list.length];
      let size = null;
      let len = null;
      if ([0, 1, 7].includes(i)) len = 150 + (k % 5) * 7;
      if (i === 2) len = 100 + (k % 5) * 10;
      if (i === 3) len = 145 + (k % 4) * 5;
      if (i === 8) len = 180 + (k % 4) * 10;
      if (i === 4 || i === 5) size = String(24 + (k % 7) * 0.5 + 0.5).replace('.', ',') + ' MP';
      if (i === 6) size = ['S', 'M', 'L', 'XL'][k % 4];
      insArt.run(String(++n), cid, branchId, brand, model, size, len, '2026/27', 'gut');
    }
  });

  const insSt = db.prepare('INSERT INTO service_types(name, price, duration_min) VALUES (?,?,?)');
  [
    ['Wachsen', 15, 10],
    ['Kanten schleifen + Wachsen', 35, 25],
    ['Komplettservice (Belag, Kanten, Wachs)', 49, 40],
    ['Bindung einstellen + Prüfprotokoll', 20, 15],
    ['Belagsreparatur (P-Tex)', 25, 20],
    ['Schuhanpassung / Ausweiten', 30, 30]
  ].forEach((s) => insSt.run(...s));

  const insSlot = db.prepare('INSERT INTO depot_slots(code, branch_id, season_price, day_price) VALUES (?,?,?,?)');
  for (let i = 1; i <= 40; i++) insSlot.run(`D${String(i).padStart(3, '0')}`, branchId, 120, 6);

  const insProd = db.prepare('INSERT INTO products(barcode, name, price, stock) VALUES (?,?,?,?)');
  [
    ['9000001', 'Skisocken', 19.9, 40],
    ['9000002', 'Handschuhe', 49.9, 20],
    ['9000003', 'Skibrille', 89, 12],
    ['9000004', 'Sonnencreme LSF 50', 12.5, 30]
  ].forEach((p) => insProd.run(...p));

  const insCust = db.prepare(
    `INSERT INTO customers(customer_no, first_name, last_name, email, phone, city, country, height_cm, weight_kg, shoe_size, sole_length_mm, skier_type, birth_date)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`
  );
  [
    ['Anna', 'Huber', 'anna.huber@example.com', '+43 660 1234567', 'Innsbruck', 'AT', 168, 62, 39, 275, '2', '1988-03-12'],
    ['Max', 'Müller', 'max.mueller@example.com', '+49 171 2345678', 'München', 'DE', 182, 84, 44, 305, '3', '1979-11-02'],
    ['Sophie', 'Dubois', 'sophie@example.com', '+33 6 12 34 56 78', 'Lyon', 'FR', 160, 55, 38, 265, '1', '1995-07-21']
  ].forEach((c) => insCust.run(nextNumber('customer', 'K'), ...c));
}

migrate();
seed();
seedBikes();
if (!getSettings().device_types_linked) {
  // Erstinstallation: Demo-Gruppen entstehen erst nach der Migration – Geräteart jetzt einmalig zuordnen
  linkDeviceTypes();
  setSetting('device_types_linked', true);
}

/** Bike-Verleih: Kategorien, Preise und Demo-Artikel (einmalig, nur bei Demo-Daten oder Neuinstallation) */
function seedBikes() {
  if (getSettings().demo_bikes) return;
  const isDemo = db.prepare("SELECT COUNT(*) n FROM articles WHERE barcode = '1001'").get().n > 0;
  const hasBike = db.prepare("SELECT COUNT(*) n FROM categories WHERE group_name = 'Bike'").get().n > 0;
  setSetting('demo_bikes', 1);
  if (!isDemo || hasBike) return;
  const branchId = db.prepare('SELECT id FROM branches ORDER BY id LIMIT 1').get()?.id ?? null;
  const pl = db.prepare('SELECT id FROM price_lists WHERE is_default = 1 ORDER BY id LIMIT 1').get();
  const maxSort = db.prepare('SELECT COALESCE(MAX(sort),0) m FROM categories').get().m;
  const cats = [
    ['E-Bike', '#16a34a', 150, 45, [['KTM', 'Macina Kapoho'], ['Cube', 'Stereo Hybrid'], ['Haibike', 'AllMtn 3']]],
    ['Mountainbike', '#65a30d', 100, 29, [['Scott', 'Spark 960'], ['Specialized', 'Rockhopper'], ['Trek', 'Marlin 7']]],
    ['Kinderbike', '#84cc16', 50, 15, [['Woom', 'OFF 5'], ['Cube', 'Acid 240']]],
    ['Fahrradhelm', '#0d9488', 0, 5, [['Uvex', 'Quatro'], ['Giro', 'Fixture']]]
  ];
  const insCat = db.prepare('INSERT INTO categories(name, group_name, color, needs_din, deposit, sort) VALUES (?,?,?,?,?,?)');
  const insPrice = db.prepare('INSERT INTO prices(price_list_id, category_id, tiers, extra_day) VALUES (?,?,?,?)');
  const insArt = db.prepare(
    `INSERT OR IGNORE INTO articles(barcode, category_id, branch_id, brand, model, size, season, condition) VALUES (?,?,?,?,?,?,?,?)`
  );
  let n = 2000;
  cats.forEach(([name, color, deposit, base, brands], i) => {
    const cid = insCat.run(name, 'Bike', color, 0, deposit, maxSort + 1 + i).lastInsertRowid;
    if (pl) {
      const tiers = {};
      let sum = 0;
      for (let d = 1; d <= 7; d++) {
        sum += d === 1 ? base : Math.round(base * (d <= 3 ? 0.85 : 0.7));
        tiers[d] = sum;
      }
      insPrice.run(pl.id, cid, JSON.stringify(tiers), Math.round(base * 0.65));
    }
    for (let k = 0; k < 8; k++) {
      const [brand, model] = brands[k % brands.length];
      const size = name === 'Kinderbike' ? ['20"', '24"'][k % 2] : ['S', 'M', 'L', 'XL'][k % 4];
      insArt.run(String(++n), cid, branchId, brand, model, size, '2026', 'gut');
    }
  });
}
