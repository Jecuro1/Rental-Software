import { useEffect, useState } from 'react';

/**
 * Zähler, der bei jeder Änderung der lokalen Einstellungen dieses PCs steigt (Arbeitsplatz, Ansicht, Verlauf – Ereignis
 * 'alpinrent:local' aus lib/station.js, andere Fenster über 'storage'). Als Abhängigkeit für useMemo gedacht.
 */
export function useLocalVersion() {
  const [v, setV] = useState(0);
  useEffect(() => {
    const h = () => setV((x) => x + 1);
    window.addEventListener('alpinrent:local', h);
    window.addEventListener('storage', h);
    return () => {
      window.removeEventListener('alpinrent:local', h);
      window.removeEventListener('storage', h);
    };
  }, []);
  return v;
}
