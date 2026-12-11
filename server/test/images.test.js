import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/*
 * Artikel- und Modellbilder: Hochladen, Ausliefern (nur angemeldet), Ersetzen, Löschen, Typ-/Größenprüfung, Sicherung.
 */
const port = 21000 + Math.floor(Math.random() * 1000);
const base = `http://127.0.0.1:${port}/api`;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alpinrent-img-'));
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

// kleinstes gültiges PNG (1×1) und ein JPEG-Kopf
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
const dataUrl = (buf, type = 'image/png') => `data:${type};base64,${buf.toString('base64')}`;

before(async () => {
  proc = spawn(process.execPath, ['src/index.js'], { env: { ...process.env, PORT: port, ALPINRENT_DATA: dataDir }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try {
      token = (await api('POST', '/auth/login', { username: 'admin', password: 'admin' })).token;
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

test('Artikelbild: hochladen, ausliefern mit Anmeldung, ersetzen, löschen', async () => {
  const cats = await api('GET', '/categories');
  const { id } = await api('POST', '/articles', { barcode: 'IMG-1', category_id: cats[0].id });
  const { image } = await api('PUT', `/articles/${id}/image`, { data: dataUrl(PNG) });
  assert.match(image, /^article-\d+-[0-9a-z]+\.png$/);
  assert.ok(fs.existsSync(path.join(dataDir, 'bilder', image)), 'Datei liegt im Datenverzeichnis');
  assert.equal((await api('GET', `/articles/${id}`)).image, image);
  assert.equal((await api('GET', '/articles?q=IMG-1'))[0].image, image);

  // ohne Anmeldung kein Bild
  assert.equal((await fetch(`${base}/images/${image}`)).status, 401);
  const res = await fetch(`${base}/images/${image}?token=${encodeURIComponent(token)}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), PNG);
  assert.equal((await fetch(`${base}/images/..%2Falpinrent.db?token=${token}`)).status, 404);

  // ersetzen: neuer Name, alte Datei weg
  const r2 = await api('PUT', `/articles/${id}/image`, { data: dataUrl(JPG, 'image/jpeg') });
  assert.match(r2.image, /\.jpg$/);
  assert.ok(!fs.existsSync(path.join(dataDir, 'bilder', image)));
  // Speichern der Stammdaten überschreibt das Bild nicht
  await api('PUT', `/articles/${id}`, { notes: 'x', image: null });
  assert.equal((await api('GET', `/articles/${id}`)).image, r2.image);

  await api('DELETE', `/articles/${id}/image`);
  assert.equal((await api('GET', `/articles/${id}`)).image, null);
  assert.ok(!fs.existsSync(path.join(dataDir, 'bilder', r2.image)));
});

test('Bildprüfung: falscher Typ, zu groß, kein Bild', async () => {
  const cats = await api('GET', '/categories');
  const { id } = await api('POST', '/articles', { barcode: 'IMG-2', category_id: cats[0].id });
  await assert.rejects(api('PUT', `/articles/${id}/image`, { data: dataUrl(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/svg+xml') }), { status: 415 });
  await assert.rejects(api('PUT', `/articles/${id}/image`, { data: dataUrl(Buffer.from('GIF89a........'), 'image/gif') }), { status: 415 });
  await assert.rejects(api('PUT', `/articles/${id}/image`, { data: dataUrl(Buffer.concat([JPG, Buffer.alloc(3.2 * 1024 * 1024)]), 'image/jpeg') }), { status: 413 });
  await assert.rejects(api('PUT', `/articles/${id}/image`, {}), { status: 400 });
  await assert.rejects(api('PUT', '/articles/999999/image', { data: dataUrl(PNG) }), { status: 404 });
});

test('Modellbild: Artikel ohne eigenes Bild bekommt model_image; Sicherung nimmt Bilder mit', async () => {
  const cats = await api('GET', '/categories');
  const { id: mid } = await api('POST', '/models', { name: 'Bildmodell' });
  const { image } = await api('PUT', `/models/${mid}/image`, { data: dataUrl(PNG) });
  assert.match(image, /^model-/);
  assert.equal((await api('GET', '/models')).find((m) => m.id === mid).image, image);
  const { id } = await api('POST', '/articles', { barcode: 'IMG-3', category_id: cats[0].id, model_id: mid });
  const a = await api('GET', `/articles/${id}`);
  assert.equal(a.image, null);
  assert.equal(a.model_image, image);
  assert.equal((await api('GET', '/articles/barcode/IMG-3')).model_image, image);
  assert.equal((await api('GET', '/articles?q=IMG-3'))[0].model_image, image);

  await api('POST', '/backups');
  assert.ok(fs.existsSync(path.join(dataDir, 'backups', 'bilder', image)), 'Bild in der Sicherung');

  await api('DELETE', `/models/${mid}/image`);
  assert.equal((await api('GET', `/articles/${id}`)).model_image, null);
});
