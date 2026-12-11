import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { useLive } from './live.jsx';

/** Daten laden + bei Live-Änderungen automatisch neu laden */
export function useApi(url, params, liveEntities = []) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const key = url + JSON.stringify(params || {});
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!url) return;
    const n = ++seq.current;
    setLoading(true);
    try {
      const d = await api.get(url, params);
      if (n === seq.current) {
        setData(d);
        setError(null);
      }
    } catch (e) {
      if (n === seq.current) setError(e);
    } finally {
      if (n === seq.current) setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    load();
  }, [load]);
  useLive(liveEntities, load);
  return { data, error, loading, reload: load, setData };
}

export function useDebounced(value, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Tastenkürzel registrieren */
export function useHotkey(combo, fn, deps = []) {
  useEffect(() => {
    const h = (e) => {
      const parts = combo.toLowerCase().split('+');
      const key = parts.pop();
      const ctrl = parts.includes('ctrl');
      const alt = parts.includes('alt');
      // Umschalt muss genau passen: Strg+Umschalt+B (Lesezeichenleiste) darf nicht Strg+B auslösen
      const shift = parts.includes('shift');
      if ((e.ctrlKey || e.metaKey) === ctrl && e.altKey === alt && e.shiftKey === shift && e.key.toLowerCase() === key) {
        e.preventDefault();
        fn(e);
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** CSS-Medienabfrage als Zustand (z. B. breite Ansicht mit Verlauf neben dem Formular) */
export function useMedia(query) {
  const [hit, setHit] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const h = () => setHit(mq.matches);
    h();
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, [query]);
  return hit;
}
