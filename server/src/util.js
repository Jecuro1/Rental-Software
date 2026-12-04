const pad = (n) => String(n).padStart(2, '0');

/** Lokale Zeit im SQLite-Format 'YYYY-MM-DD HH:MM:SS' */
export function toLocal(d = new Date()) {
  const x = d instanceof Date ? d : new Date(String(d).replace(' ', 'T'));
  if (Number.isNaN(x.getTime())) throw httpError(400, `Ungültiges Datum: ${d}`);
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())} ${pad(x.getHours())}:${pad(x.getMinutes())}:${pad(x.getSeconds())}`;
}

export const localDate = (d = new Date()) => toLocal(d).slice(0, 10);

export function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

/** Nur erlaubte Felder übernehmen */
export function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj && obj[k] !== undefined) out[k] = obj[k] === '' ? null : obj[k];
  return out;
}

/** Einfaches UPDATE aus Objekt */
export function updateRow(db, table, id, data) {
  const keys = Object.keys(data);
  if (!keys.length) return;
  db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = @${k}`).join(', ')} WHERE id = @__id`).run({ ...data, __id: id });
}

export function insertRow(db, table, data) {
  const keys = Object.keys(data);
  return db
    .prepare(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((k) => '@' + k).join(', ')})`)
    .run(data).lastInsertRowid;
}

export function toCsv(rows) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const esc = (v) => (v == null ? '' : /[";\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return '﻿' + [cols.join(';'), ...rows.map((r) => cols.map((c) => esc(r[c])).join(';'))].join('\r\n');
}
