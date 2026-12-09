// Server-Annahmen des Hauptbildschirms (SPEC §14.7) – prüft nur vorhandenes Verhalten, ändert am Server nichts.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const port = 19100 + Math.floor(Math.random() * 800);
const base = `http://127.0.0.1:${port}/api`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alpinrent-desk-'));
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

const DAY = 86400000;
let cats;
/** freie Artikel einer Kategorie (jeder Aufruf nimmt andere) */
const used = new Set();
async function freeArticle(catName) {
  const cat = cats.find((c) => c.name === catName);
  const list = await api('GET', `/articles?category_id=${cat.id}&status=available`);
  const a = list.find((x) => !used.has(x.barcode));
  assert.ok(a, `kein freier Artikel in ${catName}`);
  used.add(a.barcode);
  return { ...a, category_id: cat.id };
}
async function newCustomer(last, extra = {}) {
  return api('POST', '/customers', { first_name: 'Test', last_name: last, phone: '+43 660 1', ...extra });
}
/** Vertrag mit einem Artikel; Beginn/Ende relativ zu jetzt in Tagen */
async function rentalWith(cust, article, startDays, endDays, extra = {}) {
  return api('POST', '/rentals', {
    customer_id: cust.id,
    start_at: new Date(Date.now() + startDays * DAY).toISOString(),
    end_at: new Date(Date.now() + endDays * DAY).toISOString(),
    persons: [{ name: `${cust.first_name} ${cust.last_name}`, is_customer: true, items: [{ barcode: article.barcode }] }],
    ...extra
  });
}

before(async () => {
  proc = spawn(process.execPath, ['src/index.js'], { env: { ...process.env, PORT: port, ALPINRENT_DATA: dataDir }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try {
      await fetch(base + '/health');
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  token = (await api('POST', '/auth/login', { username: 'admin', password: 'admin' })).token;
  cats = await api('GET', '/categories');
});
after(() => {
  proc?.kill();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('(1) GET /customers?q=<Kundennummer> findet den Kunden über die Nummer genau einmal', async () => {
  const c = await newCustomer('Nummernsuche');
  const rows = await api('GET', `/customers?q=${encodeURIComponent(c.customer_no)}`);
  const exact = rows.filter((r) => r.customer_no === c.customer_no);
  assert.equal(exact.length, 1);
  assert.equal(exact[0].id, c.id);
});

test('(2) PUT /customers/:id als Teil-Update lässt nicht gesendete Felder unverändert', async () => {
  const c = await newCustomer('Teilupdate', { hotel: 'Hotel Alt', email: 'alt@example.com', city: 'Lech', height_cm: 180 });
  const u = await api('PUT', `/customers/${c.id}`, { hotel: 'Hotel Neu' });
  assert.equal(u.hotel, 'Hotel Neu');
  assert.equal(u.email, 'alt@example.com');
  assert.equal(u.city, 'Lech');
  assert.equal(u.phone, c.phone);
  assert.equal(u.height_cm, 180);
  assert.equal(u.last_name, 'Teilupdate');
});

test('(3) überfälliger Vertrag → POST /rentals/return bucht die Verspätung exakt, waive_late_fee bucht 0', async () => {
  const c = await newCustomer('Verspaetung');
  const a = await freeArticle('Ski Standard');
  const r = await rentalWith(c, a, -3, -2);
  // erwartet: Preis für die tatsächliche Dauer minus Preis für die vereinbarte Dauer (gleiche Rechnung wie der Server)
  const startIso = new Date(r.start_at).toISOString();
  const agreed = await api('POST', '/quote', { category_ids: [a.category_id], start_at: startIso, end_at: new Date(r.end_at).toISOString() });
  const actual = await api('POST', '/quote', { category_ids: [a.category_id], start_at: startIso, end_at: new Date().toISOString() });
  const expected = Math.round((actual.prices[a.category_id] - agreed.prices[a.category_id]) * 100) / 100;
  assert.ok(expected > 0, 'Testaufbau: Verspätung muss > 0 sein');
  const back = await api('POST', '/rentals/return', { barcode: a.barcode });
  assert.equal(back.late_fee, expected);
  assert.equal(back.rental.late_fee, expected);
  assert.equal(back.rental_status, 'closed');

  const b = await freeArticle('Ski Standard');
  const r2 = await rentalWith(c, b, -3, -2);
  const back2 = await api('POST', '/rentals/return', { barcode: b.barcode, waive_late_fee: true });
  assert.equal(back2.late_fee, 0);
  assert.equal(back2.rental.late_fee, 0);
  assert.equal(back2.rental.id, r2.id);
});

test('(4) POST /rentals/:id/pay mit negativem Betrag → balance steigt', async () => {
  const c = await newCustomer('Erstattung');
  const a = await freeArticle('Helm');
  const r = await rentalWith(c, a, 0, 1, { payment: { amount: 5, method: 'bar' } });
  const before = (await api('GET', `/rentals/${r.id}`)).balance;
  const after = await api('POST', `/rentals/${r.id}/pay`, { amount: -3, method: 'bar' });
  assert.equal(Math.round((after.balance - before) * 100) / 100, 3);
  assert.equal(after.paid, r.paid - 3);
});

test('(5) POST /rentals/:id/deposit-return zweimal → 409', async () => {
  const c = await newCustomer('Kaution');
  const a = await freeArticle('Helm');
  const r = await rentalWith(c, a, 0, 1, { deposit: 100, deposit_type: 'bar' });
  const first = await api('POST', `/rentals/${r.id}/deposit-return`, {});
  assert.equal(first.deposit_returned, 1);
  await assert.rejects(api('POST', `/rentals/${r.id}/deposit-return`, {}), { status: 409 });
});

test('(6) GET /reservations?q=R-…&all=1 liefert auch abgeholte (picked_up) Reservierungen', async () => {
  const c = await newCustomer('Reservierung');
  const cat = cats.find((x) => x.name === 'Helm');
  const res = await api('POST', '/reservations', {
    customer_id: c.id, start_at: new Date(Date.now() + DAY).toISOString(), end_at: new Date(Date.now() + 2 * DAY).toISOString(),
    lines: [{ category_id: cat.id, quantity: 1 }], force: true
  });
  await api('PUT', `/reservations/${res.id}`, { status: 'picked_up' });
  const all = await api('GET', `/reservations?q=${encodeURIComponent(res.reservation_no)}&all=1`);
  assert.equal(all.length, 1);
  assert.equal(all[0].status, 'picked_up');
  const open = await api('GET', `/reservations?q=${encodeURIComponent(res.reservation_no)}`);
  assert.equal(open.length, 0, 'ohne all=1 nur offene/bestätigte');
});

test('(7) GET /articles/barcode/:code – frei ohne current, verliehen mit current.rental_id', async () => {
  const c = await newCustomer('Barcode');
  const a = await freeArticle('Helm');
  const free = await api('GET', `/articles/barcode/${encodeURIComponent(a.barcode)}`);
  assert.equal(free.status, 'available');
  assert.ok(!free.current);
  const r = await rentalWith(c, a, 0, 1);
  const rented = await api('GET', `/articles/barcode/${encodeURIComponent(a.barcode)}`);
  assert.equal(rented.current?.rental_id, r.id);
  assert.equal(rented.current?.contract_no, r.contract_no);
});
