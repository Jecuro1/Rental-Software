import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const port = 18000 + Math.floor(Math.random() * 1000);
const base = `http://127.0.0.1:${port}/api`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alpinrent-test-'));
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

before(async () => {
  proc = spawn(process.execPath, ['src/index.js'], { env: { ...process.env, PORT: port, ALPINRENT_DATA: dataDir }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try {
      await fetch(base + '/health');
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

test('Login', async () => {
  await assert.rejects(api('POST', '/auth/login', { username: 'admin', password: 'falsch' }), { status: 401 });
  const r = await api('POST', '/auth/login', { username: 'admin', password: 'admin' });
  token = r.token;
  assert.equal(r.user.role, 'admin');
});

test('DIN-Berechnung', async () => {
  const r = await api('POST', '/din', { weight_kg: 75, height_cm: 180, age: 35, skier_type: '2', sole_length_mm: 305 });
  assert.equal(r.code, 'L');
  assert.equal(r.din, 6.5);
});

test('Kompletter Verleih: anlegen, tauschen, verlängern, zurückgeben, bezahlen', async () => {
  const cust = await api('POST', '/customers', { first_name: 'Test', last_name: 'Kunde', phone: '123' });
  const cats = await api('GET', '/categories');
  const ski = cats.find((c) => c.name === 'Ski Standard');
  const boots = cats.find((c) => c.name === 'Skischuhe');
  const skiArts = await api('GET', `/articles?category_id=${ski.id}&status=available`);
  const bootArts = await api('GET', `/articles?category_id=${boots.id}&status=available`);

  const start = new Date();
  const end = new Date(Date.now() + 2 * 86400000);
  const rental = await api('POST', '/rentals', {
    customer_id: cust.id,
    start_at: start.toISOString(),
    end_at: end.toISOString(),
    persons: [{ name: 'Test Kunde', weight_kg: 70, height_cm: 175, sole_length_mm: 300, skier_type: '2', birth_year: 1990, is_customer: true,
      items: [{ barcode: skiArts[0].barcode }, { barcode: bootArts[0].barcode }] }],
    payment: { amount: 10, method: 'bar' }
  });
  assert.equal(rental.status, 'active');
  assert.equal(rental.days, 3);
  assert.equal(rental.items.length, 2);
  assert.ok(rental.persons[0].din > 0);
  assert.ok(rental.total > 0);
  assert.equal(rental.paid, 10);

  // doppelt verleihen geht nicht
  await assert.rejects(
    api('POST', '/rentals', { customer_id: cust.id, persons: [{ items: [{ barcode: skiArts[0].barcode }] }] }),
    { status: 409 }
  );

  // Schuh tauschen
  const bootItem = rental.items.find((i) => i.category_id === boots.id);
  const swapped = await api('POST', `/rentals/${rental.id}/swap`, { item_id: bootItem.id, barcode: bootArts[1].barcode });
  assert.equal(swapped.items.filter((i) => !i.returned_at).length, 2);
  assert.equal(swapped.total, rental.total);

  // Verlängern auf 5 Tage -> teurer
  const ext = await api('POST', `/rentals/${rental.id}/extend`, { end_at: new Date(Date.now() + 4 * 86400000).toISOString() });
  assert.equal(ext.days, 5);
  assert.ok(ext.total > rental.total);

  // Rückgabe per Scan
  const r1 = await api('POST', '/rentals/return', { barcode: skiArts[0].barcode });
  assert.equal(r1.rental_status, 'partial');
  const r2 = await api('POST', '/rentals/return', { barcode: bootArts[1].barcode, damage_note: 'Schnalle locker' });
  assert.equal(r2.rental_status, 'closed');

  const art = await api('GET', `/articles/barcode/${bootArts[1].barcode}`);
  assert.equal(art.status, 'service');
  const orders = await api('GET', '/service-orders');
  assert.ok(orders.some((o) => o.kind === 'internal'));

  const final = await api('POST', `/rentals/${rental.id}/pay`, { amount: r2.rental.balance, method: 'karte' });
  assert.equal(final.balance, 0);

  const cash = await api('GET', '/payments');
  assert.ok(cash.revenue >= final.total);
});

test('Reservierung mit Verfügbarkeitsprüfung', async () => {
  const cust = await api('POST', '/customers', { last_name: 'Reservierer' });
  const cats = await api('GET', '/categories');
  const helm = cats.find((c) => c.name === 'Helm');
  const s = new Date(Date.now() + 10 * 86400000).toISOString();
  const e = new Date(Date.now() + 12 * 86400000).toISOString();
  const res = await api('POST', '/reservations', { customer_id: cust.id, start_at: s, end_at: e, lines: [{ category_id: helm.id, quantity: 3 }] });
  assert.ok(res.estimated_total > 0);
  await assert.rejects(
    api('POST', '/reservations', { customer_id: cust.id, start_at: s, end_at: e, lines: [{ category_id: helm.id, quantity: 100 }] }),
    { status: 409 }
  );
  const av = await api('GET', `/availability?start=${encodeURIComponent(s)}&end=${encodeURIComponent(e)}`);
  assert.equal(av.find((a) => a.id === helm.id).reserved, 3);
});

test('Dashboard und Auswertungen', async () => {
  const d = await api('GET', '/dashboard');
  assert.ok('kpi' in d);
  const r = await api('GET', '/reports');
  assert.ok(r.byCategory.length > 0);
});

test('Verfügbarkeit: laufender Verleih blockiert nur bis zum Mietende', async () => {
  const cust = await api('POST', '/customers', { last_name: 'Kurzmieter' });
  const cats = await api('GET', '/categories');
  const tour = cats.find((c) => c.name === 'Tourenski');
  const [art] = await api('GET', `/articles?category_id=${tour.id}&status=available`);
  await api('POST', '/rentals', {
    customer_id: cust.id,
    start_at: new Date().toISOString(),
    end_at: new Date(Date.now() + 86400000).toISOString(),
    persons: [{ items: [{ barcode: art.barcode }] }]
  });
  const now = await api('GET', '/availability');
  assert.equal(now.find((a) => a.id === tour.id).rented, 1);
  const later = new Date(Date.now() + 5 * 86400000).toISOString();
  const future = await api('GET', `/availability?start=${encodeURIComponent(later)}&end=${encodeURIComponent(later)}`);
  assert.equal(future.find((a) => a.id === tour.id).rented, 0);
});
