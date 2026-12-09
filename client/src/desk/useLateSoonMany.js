/**
 * Verspätung, die beim Zurückbuchen JETZT noch dazukäme – für alle offenen Verträge eines Kunden (SPEC §6.1).
 * Verallgemeinert useLateSoon (components/RentalMoney.jsx, ein Vertrag) auf beliebig viele Verträge: je Vertrag mit offenen
 * Positionen und kommender Verspätung (lateFeeComing, Regel des Servers) zwei /quote-Aufrufe (Preis bis heute / Preis der
 * geplanten Tage), Schlüssel id|start_at|end_at|Kalendertag|Kategorien; gleiche Rundung (je Position round2(jetzt − plan)).
 * Nach jedem Scan wird nur neu summiert (kein neuer Aufruf, solange Tag und Kategorien gleich bleiben).
 * Ergebnis: Map id → rest (Zahl) bzw. null (Preise laden noch). Verträge ohne kommende Verspätung oder mit erlassener
 * Verspätung (waived) fehlen in der Map.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { toInput, round2 } from '../lib/format.js';
import { isoDay } from '../lib/when.js';
import { lateFeeComing } from '../components/RentalMoney.jsx';
import { listOf, openItems } from './contracts.js';

export function useLateSoonMany(contracts, now, settings, waived) {
  const day = isoDay(now);
  const wanted = [];
  for (const r of listOf(contracts)) {
    if (waived?.has?.(r.id) || !lateFeeComing(r, now, settings)) continue;
    const open = openItems(r);
    if (!open.length) continue;
    const cats = [...new Set(open.map((i) => i.category_id))].sort((a, b) => a - b);
    wanted.push({ r, open, cats, key: `${r.id}|${r.start_at}|${r.end_at}|${day}|${cats.join(',')}` });
  }
  const keys = wanted.map((w) => w.key).join(';');
  const sums = wanted.map((w) => `${w.key}:${w.open.map((i) => i.id).join(',')}`).join(';');

  const [cache, setCache] = useState({}); // Schlüssel → { now: { Kategorie: Preis }, plan: { Kategorie: Preis } }
  const asked = useRef(new Set());
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const wantedRef = useRef(wanted);
  wantedRef.current = wanted;

  useEffect(() => {
    const need = wantedRef.current;
    const keep = new Set(need.map((w) => w.key));
    // nicht mehr gebrauchte Schlüssel (anderer Tag, Vertrag zurück, anderer Kunde) vergessen
    setCache((c) => (Object.keys(c).every((k) => keep.has(k)) ? c : Object.fromEntries(Object.entries(c).filter(([k]) => keep.has(k)))));
    for (const k of [...asked.current]) if (!keep.has(k)) asked.current.delete(k);
    for (const w of need) {
      if (asked.current.has(w.key)) continue;
      asked.current.add(w.key);
      const body = { category_ids: w.cats, start_at: w.r.start_at };
      Promise.all([api.post('/quote', { ...body, end_at: toInput(new Date()) }), api.post('/quote', { ...body, end_at: w.r.end_at })]).then(
        ([a, b]) => alive.current && setCache((c) => ({ ...c, [w.key]: { now: a.prices, plan: b.prices } })),
        () => asked.current.delete(w.key) // ohne Preise bleibt es bei „Preise laden“; der nächste Anlass fragt erneut
      );
    }
  }, [keys]);

  return useMemo(() => {
    const out = new Map();
    for (const w of wanted) {
      const q = cache[w.key];
      const known = !!q && w.cats.every((c) => q.now?.[c] != null && q.plan?.[c] != null);
      out.set(w.r.id, known ? round2(w.open.reduce((s, i) => s + round2(q.now[i.category_id] - q.plan[i.category_id]), 0)) : null);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sums, cache]);
}
