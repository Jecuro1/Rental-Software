import { WebSocketServer } from 'ws';
import { verifyToken } from './auth.js';

let wss;
const online = new Map(); // ws -> user

export function attachRealtime(server) {
  wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (ws, req) => {
    const url = new URL(req.url, 'http://x');
    const user = verifyToken(url.searchParams.get('token'));
    if (!user) return ws.close(4001, 'unauthorized');
    online.set(ws, { id: user.id, name: user.display_name, client: url.searchParams.get('client') || '' });
    broadcastPresence();
    ws.isAlive = true;
    ws.on('pong', () => (ws.isAlive = true));
    ws.on('close', () => {
      online.delete(ws);
      broadcastPresence();
    });
  });
  setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) ws.terminate();
      ws.isAlive = false;
      ws.ping();
    }
  }, 30000).unref();
}

function send(msg) {
  if (!wss) return;
  const data = JSON.stringify(msg);
  for (const ws of wss.clients) if (ws.readyState === 1) ws.send(data);
}

/** Alle Clients informieren, dass sich Daten geändert haben */
export function emitChange(...entities) {
  send({ type: 'change', entities, at: Date.now() });
}

function broadcastPresence() {
  send({ type: 'presence', users: [...online.values()] });
}

export const onlineUsers = () => [...online.values()];
