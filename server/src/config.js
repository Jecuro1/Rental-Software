import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.resolve(process.env.ALPINRENT_DATA || path.join(root, 'data'));
fs.mkdirSync(dataDir, { recursive: true });

// JWT-Geheimnis wird einmalig lokal erzeugt und bleibt auf dem Server.
const secretFile = path.join(dataDir, '.jwt-secret');
if (!process.env.ALPINRENT_SECRET && !fs.existsSync(secretFile)) {
  fs.writeFileSync(secretFile, crypto.randomBytes(48).toString('hex'), { mode: 0o600 });
}

export const config = {
  port: Number(process.env.PORT || 8080),
  host: process.env.HOST || '0.0.0.0',
  dataDir,
  dbFile: path.join(dataDir, 'alpinrent.db'),
  imageDir: path.join(dataDir, 'bilder'),
  backupDir: path.resolve(process.env.ALPINRENT_BACKUPS || path.join(dataDir, 'backups')),
  backupKeep: Number(process.env.ALPINRENT_BACKUP_KEEP || 30),
  publicDir: path.resolve(root, 'public'),
  jwtSecret: process.env.ALPINRENT_SECRET || fs.readFileSync(secretFile, 'utf8').trim(),
  tokenHours: Number(process.env.ALPINRENT_TOKEN_HOURS || 14)
};
