import fs from 'node:fs';
import path from 'node:path';
import { db } from './db.js';
import { config } from './config.js';

fs.mkdirSync(config.backupDir, { recursive: true });

/** Konsistente Online-Sicherung der SQLite-Datenbank (läuft auch während des Betriebs) */
export async function runBackup(tag = 'auto') {
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const file = path.join(config.backupDir, `alpinrent-${stamp}-${tag}.db`);
  await db.backup(file);
  prune();
  console.log(`[backup] ${file}`);
  return file;
}

export function listBackups() {
  return fs
    .readdirSync(config.backupDir)
    .filter((f) => f.endsWith('.db'))
    .map((f) => {
      const st = fs.statSync(path.join(config.backupDir, f));
      return { name: f, size: st.size, created_at: st.mtime };
    })
    .sort((a, b) => b.created_at - a.created_at);
}

function prune() {
  const auto = listBackups().filter((b) => b.name.includes('-auto'));
  for (const b of auto.slice(config.backupKeep)) fs.unlinkSync(path.join(config.backupDir, b.name));
}

/** Tägliche automatische Sicherung + Sicherung beim Start */
export function scheduleBackups() {
  const last = listBackups()[0];
  if (!last || Date.now() - new Date(last.created_at).getTime() > 20 * 3600 * 1000) runBackup('auto').catch(console.error);
  setInterval(() => {
    const l = listBackups().find((b) => b.name.includes('-auto'));
    if (!l || Date.now() - new Date(l.created_at).getTime() > 24 * 3600 * 1000) runBackup('auto').catch(console.error);
  }, 3600 * 1000).unref();
}
