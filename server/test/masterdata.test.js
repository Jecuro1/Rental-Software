import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';

/*
 * Verleih-Stammdaten: Migration 2 auf einer bestehenden Datenbank (Stand Migration 1 mit Daten) und die neuen Routen.
 */
const port = 19000 + Math.floor(Math.random() * 1000);
const base = `http://127.0.0.1:${port}/api`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alpinrent-md-'));
let proc;
let token;

async function api(method, url, body) {
  const res = await fetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(data?.error || res.status), { status: res.status, data });
  return data;
}

/** Datenbank im Stand „Migration 1“ mit einem alten Artikel anlegen (wie eine bestehende Installation) */
function makeOldDb() {
  const src = fs.readFileSync(new URL('../src/db.js', import.meta.url), 'utf8');
  const m1 = src.split('// 1 – Grundschema')[1].split('\n  `,')[0].replace(/^\s*`/, '');
  const db = new Database(path.join(dataDir, 'alpinrent.db'));
  db.exec(m1);
  db.pragma('user_version = 1');
  const b = db.prepare('INSERT INTO branches(name) VALUES (?)').run('Alt').lastInsertRowid;
  db.prepare('INSERT INTO users(username, display_name, password_hash, role, branch_id) VALUES (?,?,?,?,?)').run('admin', 'Admin', bcrypt.hashSync('admin', 4), 'admin', b);
  const c = db.prepare("INSERT INTO categories(name, group_name) VALUES ('Ski Alt', 'Ski')").run().lastInsertRowid;
  const pl = db.prepare("INSERT INTO price_lists(name, is_default) VALUES ('Std', 1)").run().lastInsertRowid;
  db.prepare('INSERT INTO prices(price_list_id, category_id, tiers, extra_day) VALUES (?,?,?,?)').run(pl, c, JSON.stringify({ 1: 30, 2: 55 }), 20);
  db.prepare("INSERT INTO articles(barcode, category_id, brand, model, length_cm, rental_count) VALUES ('A1', ?, 'Hagan', 'Alt', 160, 7)").run(c);
  db.prepare("INSERT INTO settings(key, value) VALUES ('demo_bikes', 'true')").run();
  db.close();
}

before(async () => {
  makeOldDb();
  proc = spawn(process.execPath, ['src/index.js'], { env: { ...process.env, PORT: port, ALPINRENT_DATA: dataDir }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try {
      await fetch(base + '/health');
      const r = await api('POST', '/auth/login', { username: 'admin', password: 'admin' });
      token = r.token;
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  throw new Error('Server startet nicht');
});
after(() => {
  proc.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('Migration: alter Artikel, Gruppe und Preise bleiben erhalten, Geräteart zugeordnet', async () => {
  const arts = await api('GET', '/articles?q=A1');
  assert.equal(arts.length, 1);
  assert.equal(arts[0].brand, 'Hagan');
  assert.equal(arts[0].rental_count, 7);
  assert.equal(arts[0].item_state, 'OK');
  assert.equal(arts[0].multi_rent, 0);
  const cats = await api('GET', '/categories');
  const ski = cats.find((c) => c.name === 'Ski Alt');
  assert.equal(ski.device_type_name, 'Ski');
  assert.equal(ski.price_day1, 30);
  const types = await api('GET', '/device-types');
  assert.ok(types.find((t) => t.name === 'Ski').properties.some((p) => p.key === 'jupiter'));
  const brands = await api('GET', '/brands');
  assert.ok(brands.some((b) => b.name === 'Hagan'), 'Marke aus altem Artikel übernommen');
});

test('Stammdaten anlegen und bearbeiten', async () => {
  const t = await api('POST', '/device-types', { name: 'Schneeschuh', properties: [{ label: 'Größe', required: true }, { label: '' }] });
  await api('PUT', `/device-types/${t.id}`, { active: 0 });
  const tt = (await api('GET', '/device-types')).find((x) => x.id === t.id);
  assert.equal(tt.active, 0);
  assert.equal(tt.properties.length, 1);
  assert.equal(tt.properties[0].required, true);

  const br = await api('POST', '/brands', { name: 'Testmarke' });
  await assert.rejects(api('POST', '/brands', { name: 'testmarke' }), { status: 409 });
  const bi = await api('POST', '/bindings', { name: 'Test 12', type: 'ALPIN', brand_id: br.id, purchase_price: '50,5', sale_price: 99 });
  const bind = (await api('GET', '/bindings')).find((x) => x.id === bi.id);
  assert.equal(bind.purchase_price, 50.5);
  assert.equal(bind.brand_name, 'Testmarke');
  const types = await api('GET', '/device-types');
  const m = await api('POST', '/models', { name: 'Racer', year: '2026', brand_id: br.id, device_type_id: types[0].id, sale_price: 500 });
  const model = (await api('GET', '/models')).find((x) => x.id === m.id);
  assert.equal(model.articles, 0);
  assert.equal(model.brand_name, 'Testmarke');
});

test('Verleihgruppe: Preistabelle, Preisliste mit Rabatt, Quote', async () => {
  const types = await api('GET', '/device-types');
  const g = await api('POST', '/categories', {
    name: 'Ski Test', device_type_id: types[0].id, swap_fee: '5', price_h1: 10,
    tiers: { 1: 40, 2: 70, 3: 95 }, extra_day: 20
  });
  const rl = await api('POST', '/rate-lists', { name: 'Hausgast', percent: 20 });
  const kids = await api('POST', '/rate-lists', { name: 'Kinder', percent: 50, age_from: 0, age_to: 12 });
  await api('PUT', `/categories/${g.id}`, { rate_list_ids: [rl.id, kids.id] });
  const cg = await api('GET', `/categories/${g.id}`);
  assert.equal(cg.tiers[3], 95);
  assert.equal(cg.extra_day, 20);
  assert.equal(cg.swap_fee, 5);
  assert.deepEqual(cg.rate_list_ids.sort(), [rl.id, kids.id].sort());

  const start = new Date();
  const end5 = new Date(Date.now() + 4 * 86400000);
  const q = await api('POST', '/quote', { category_ids: [g.id], start_at: start.toISOString(), end_at: end5.toISOString() });
  assert.equal(q.prices[g.id], 95 + 2 * 20, 'ab Tag 4 je 20 €');
  const qh = await api('POST', '/quote', { category_ids: [g.id], start_at: start.toISOString(), end_at: start.toISOString(), rate_list_id: rl.id });
  assert.equal(qh.prices[g.id], 32);
  const qk = await api('POST', '/quote', { category_ids: [g.id], start_at: start.toISOString(), end_at: start.toISOString(), age: 8 });
  assert.equal(qk.prices[g.id], 20);
  // Rabattsperre: keine Preisliste greift
  await api('PUT', `/categories/${g.id}`, { no_discount: 1 });
  const qs = await api('POST', '/quote', { category_ids: [g.id], start_at: start.toISOString(), end_at: start.toISOString(), age: 8 });
  assert.equal(qs.prices[g.id], 40);
});

test('Verleihartikel: Zweitcode scanbar, Status, Service-Sperre, Verlauf, Verkaufsartikel', async () => {
  const cats = await api('GET', '/categories');
  const ski = cats.find((c) => c.name === 'Ski Alt');
  const a = await api('POST', '/articles', {
    barcode: 'C100', barcode2: 'Z100', category_id: ski.id, manufacturer_code: 'H-1', attrs: { color: 'rot', corr_r: '0,5' }
  });
  await assert.rejects(api('POST', '/articles', { barcode: 'Z100', category_id: ski.id }), { status: 409 });
  await assert.rejects(api('POST', '/articles', { barcode: 'C101', barcode2: 'A1', category_id: ski.id }), { status: 409 });
  const bySecond = await api('GET', '/articles/barcode/Z100');
  assert.equal(bySecond.id, a.id);
  assert.equal(bySecond.attrs.color, 'rot');

  await api('PUT', `/articles/${a.id}`, { item_state: 'Verschliffen', service_lock: true });
  await assert.rejects(api('PUT', `/articles/${a.id}`, { item_state: 'Kaputt' }), { status: 400 });
  const full = await api('GET', `/articles/${a.id}`);
  assert.equal(full.item_state, 'Verschliffen');
  assert.equal(full.service_lock, 1);
  assert.ok(full.changes.some((c) => c.details && c.details.includes('item_state')));
  assert.ok(full.properties.length > 0);

  const cust = await api('POST', '/customers', { last_name: 'Sperre' });
  await assert.rejects(api('POST', '/rentals', { customer_id: cust.id, persons: [{ items: [{ barcode: 'Z100' }] }] }), { status: 409 });
  await api('PUT', `/articles/${a.id}`, { service_lock: false });
  const rent = await api('POST', '/rentals', { customer_id: cust.id, persons: [{ items: [{ barcode: 'Z100' }] }] });
  assert.equal(rent.items[0].article_id, a.id);
  const back = await api('POST', '/rentals/return', { barcode: 'Z100' });
  assert.equal(back.rental_status, 'closed');

  await api('POST', '/products', { barcode: 'VK1', name: 'Ski Verkauf', price: 399, purchase_price: 250 });
  const p = await api('GET', '/products/lookup/VK1');
  assert.equal(p.purchase_price, 250);
  await assert.rejects(api('GET', '/products/lookup/gibtsnicht'), { status: 404 });
});

test('Mehrfachverleih und Automatik Service-Sperre', async () => {
  const types = await api('GET', '/device-types');
  const g = await api('POST', '/categories', { name: 'Rodel Auto', device_type_id: types[0].id, service_after_rentals: 2, tiers: { 1: 10 } });
  const a = await api('POST', '/articles', { barcode: 'R1', category_id: g.id, multi_rent: true });
  const cust = await api('POST', '/customers', { last_name: 'Mehrfach' });
  await api('POST', '/rentals', { customer_id: cust.id, persons: [{ items: [{ barcode: 'R1' }] }] });
  await api('POST', '/rentals', { customer_id: cust.id, persons: [{ items: [{ barcode: 'R1' }] }] });
  await api('POST', '/rentals/return', { barcode: 'R1' });
  assert.equal((await api('GET', `/articles/${a.id}`)).status, 'rented', 'noch in zweitem Verleih');
  await api('POST', '/rentals/return', { barcode: 'R1' });
  const after2 = await api('GET', `/articles/${a.id}`);
  assert.equal(after2.status, 'available');
  assert.equal(after2.service_lock, 1, 'nach 2 Verleihen gesperrt');
});
