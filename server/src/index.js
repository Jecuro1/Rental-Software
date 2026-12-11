import express from 'express';
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import './db.js';
import { requireAuth } from './auth.js';
import { attachRealtime } from './realtime.js';
import { scheduleBackups } from './backup.js';
import authRoutes from './routes/auth.js';
import customerRoutes from './routes/customers.js';
import inventoryRoutes from './routes/inventory.js';
import rentalRoutes from './routes/rentals.js';
import reservationRoutes from './routes/reservations.js';
import workshopRoutes from './routes/workshop.js';
import adminRoutes from './routes/admin.js';
import masterRoutes from './routes/masterdata.js';
import imageRoutes from './routes/images.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback');
app.use(express.json({ limit: '5mb' }));

app.get('/api/health', (req, res) => res.json({ ok: true, name: 'AlpinRent', time: new Date().toISOString() }));
app.use('/api/auth', authRoutes);
app.use('/api/customers', requireAuth, customerRoutes);
app.use('/api/rentals', requireAuth, rentalRoutes);
app.use('/api/reservations', requireAuth, reservationRoutes);
app.use('/api', requireAuth, inventoryRoutes);
app.use('/api', requireAuth, workshopRoutes);
app.use('/api', requireAuth, adminRoutes);
app.use('/api', requireAuth, masterRoutes);
app.use('/api', requireAuth, imageRoutes);
app.use('/api', (req, res) => res.status(404).json({ error: 'Unbekannter API-Pfad' }));

// Web-Oberfläche für die Client-PCs
if (fs.existsSync(config.publicDir)) {
  app.use(express.static(config.publicDir, { index: false, maxAge: '1h' }));
  app.get(/^\/(?!api|ws).*/, (req, res) => res.sendFile(path.join(config.publicDir, 'index.html')));
} else {
  app.get('/', (req, res) =>
    res.type('text').send('AlpinRent-Server läuft. Oberfläche noch nicht gebaut: im Hauptordner "npm run build" ausführen.')
  );
}

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || (err.code === 'SQLITE_CONSTRAINT_UNIQUE' ? 409 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 && !err.status ? 'Interner Serverfehler: ' + err.message : err.message });
});

const server = http.createServer(app);
attachRealtime(server);
scheduleBackups();

server.listen(config.port, config.host, () => {
  const ips = Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);
  console.log('');
  console.log('  ⛷  AlpinRent-Server gestartet');
  console.log(`     Lokal:     http://localhost:${config.port}`);
  for (const ip of ips) console.log(`     Im Netzwerk: http://${ip}:${config.port}   ← diese Adresse an den Kassen-PCs öffnen`);
  console.log(`     Daten:     ${config.dataDir}`);
  console.log('');
});

const shutdown = () => server.close(() => process.exit(0));
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
