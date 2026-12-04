import { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { getToken } from './api.js';

const LiveCtx = createContext({ connected: false, online: [], subscribe: () => () => {} });

/** WebSocket-Verbindung zum lokalen Server: Änderungen anderer Kassen erscheinen sofort */
export function LiveProvider({ children }) {
  const [connected, setConnected] = useState(false);
  const [online, setOnline] = useState([]);
  const subs = useRef(new Set());

  useEffect(() => {
    let ws;
    let timer;
    let stopped = false;
    const connect = () => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const client = localStorage.getItem('alpinrent.station') || '';
      ws = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(getToken() || '')}&client=${encodeURIComponent(client)}`);
      ws.onopen = () => setConnected(true);
      ws.onclose = () => {
        setConnected(false);
        if (!stopped) timer = setTimeout(connect, 2000);
      };
      ws.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.type === 'presence') setOnline(msg.users);
        if (msg.type === 'change') for (const fn of subs.current) fn(msg.entities);
      };
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      ws?.close();
    };
  }, []);

  const subscribe = useCallback((fn) => {
    subs.current.add(fn);
    return () => subs.current.delete(fn);
  }, []);

  return <LiveCtx.Provider value={{ connected, online, subscribe }}>{children}</LiveCtx.Provider>;
}

export const useLiveStatus = () => useContext(LiveCtx);

/** Callback ausführen, wenn sich eine der Entitäten auf dem Server ändert */
export function useLive(entities, fn) {
  const { subscribe } = useContext(LiveCtx);
  const ref = useRef(fn);
  ref.current = fn;
  const key = entities.join(',');
  useEffect(
    () =>
      subscribe((changed) => {
        if (changed.some((c) => key.split(',').includes(c))) ref.current();
      }),
    [subscribe, key]
  );
}
