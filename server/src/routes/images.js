import { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { db, audit } from '../db.js';
import { config } from '../config.js';
import { httpError } from '../util.js';
import { emitChange } from '../realtime.js';
import { requireRole } from '../auth.js';

/*
 * Bilder für Artikel und Modelle: liegen lokal im Datenverzeichnis (Ordner „bilder“ neben der Datenbank).
 * Der Browser verkleinert vorher (max. ~1200 px) und schickt das Bild als data-URL (JSON). Der Server prüft Typ
 * anhand der Dateikennung (JPEG, PNG, WebP) und Größe; in der Tabelle steht nur der Dateiname.
 */
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const NAME_RE = /^(article|model)-\d+-[0-9a-z]+\.(jpg|png|webp)$/;
const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const TABLES = { articles: ['articles', 'article'], models: ['models', 'model'] };

fs.mkdirSync(config.imageDir, { recursive: true });

/** Dateiart an den ersten Bytes erkennen (nicht am angegebenen Typ) */
export function sniffImage(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

function removeFile(name) {
  if (name && NAME_RE.test(name)) fs.rmSync(path.join(config.imageDir, name), { force: true });
}

const r = Router();

function upload(kind) {
  return (req, res) => {
  const [table, entity] = TABLES[kind];
  const id = Number(req.params.id);
  const row = db.prepare(`SELECT id, image FROM ${table} WHERE id = ?`).get(id);
  if (!row) throw httpError(404, entity === 'article' ? 'Artikel nicht gefunden' : 'Modell nicht gefunden');
  const m = /^data:image\/[a-z+.-]+;base64,(.+)$/s.exec(String(req.body?.data || ''));
  if (!m) throw httpError(400, 'Kein Bild übermittelt');
  const buf = Buffer.from(m[1], 'base64');
  if (!buf.length) throw httpError(400, 'Bild ist leer');
  if (buf.length > MAX_IMAGE_BYTES) throw httpError(413, 'Bild ist zu groß (höchstens 3 MB)');
  const ext = sniffImage(buf);
  if (!ext) throw httpError(415, 'Nur Bilder im Format JPG, PNG oder WebP');
  const name = `${entity}-${id}-${Date.now().toString(36)}.${ext}`;
  fs.writeFileSync(path.join(config.imageDir, name), buf);
  db.prepare(`UPDATE ${table} SET image = ? WHERE id = ?`).run(name, id);
  removeFile(row.image);
  if (entity === 'article') audit(req.user.id, 'image', 'article', id, { image: name });
  emitChange(entity === 'article' ? 'articles' : 'masterdata');
  res.json({ image: name });
  };
}

function remove(kind) {
  return (req, res) => {
  const [table, entity] = TABLES[kind];
  const id = Number(req.params.id);
  const row = db.prepare(`SELECT id, image FROM ${table} WHERE id = ?`).get(id);
  if (!row) throw httpError(404, 'Nicht gefunden');
  db.prepare(`UPDATE ${table} SET image = NULL WHERE id = ?`).run(id);
  removeFile(row.image);
  if (entity === 'article') audit(req.user.id, 'image_delete', 'article', id);
  emitChange(entity === 'article' ? 'articles' : 'masterdata');
  res.json({ ok: true });
  };
}

for (const kind of Object.keys(TABLES)) {
  r.put(`/${kind}/:id/image`, requireRole('manager'), upload(kind));
  r.delete(`/${kind}/:id/image`, requireRole('manager'), remove(kind));
}

/** Ausliefern (Anmeldung wie alle Routen; im <img> per ?token=) */
r.get('/images/:name', (req, res) => {
  const name = req.params.name;
  if (!NAME_RE.test(name)) throw httpError(404, 'Bild nicht gefunden');
  const file = path.join(config.imageDir, name);
  if (!fs.existsSync(file)) throw httpError(404, 'Bild nicht gefunden');
  res.setHeader('Content-Type', TYPES[name.split('.').pop()]);
  res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  fs.createReadStream(file).pipe(res);
});

export default r;
