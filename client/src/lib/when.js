import { useEffect, useState } from 'react';

/**
 * Einheitliche Zeitsprache (Theke, Rückgabe, Vertrag):
 * absolut mit Tag und Uhrzeit („heute 17:00“, „Di 08.12. 17:00“), im Fließtext relativ („seit 2 Std.“, „in 3 Tagen“).
 */
export const toDate = (s) => (s instanceof Date ? s : new Date(String(s).replace(' ', 'T')));
export const isoDay = (d) => d.toLocaleDateString('sv-SE');

const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const pad = (n) => String(n).padStart(2, '0');
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** „Fr 04.12.“ */
export const shortDay = (d) => `${WD[d.getDay()]} ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.`;
/** Kalendertage von a nach b */
export const dayDiff = (a, b) => Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);

/** „heute“, „morgen“, „gestern“ oder „Di 08.12.“ */
export function dayWord(at, now = new Date()) {
  const d = dayDiff(now, toDate(at));
  return d === 0 ? 'heute' : d === 1 ? 'morgen' : d === -1 ? 'gestern' : shortDay(toDate(at));
}
/** „heute 17:00“, „Di 08.12. 17:00“ */
export const dayTime = (at, now = new Date()) => `${dayWord(at, now)} ${hm(toDate(at))}`;
/** Zeitpunkt knapp: heute nur die Uhrzeit, sonst mit Tag („20:09“, „gestern 17:20“) */
export const stamp = (at, now = new Date()) => (dayDiff(toDate(at), now) === 0 ? hm(toDate(at)) : dayTime(at, now));

export function since(at, now) {
  const days = dayDiff(at, now);
  if (days === 1) return 'seit gestern';
  if (days > 1) return `seit ${days} Tagen`;
  const min = Math.max(1, Math.round((now - at) / 60000));
  return min < 60 ? `seit ${min} Min.` : `seit ${Math.floor(min / 60)} Std.`;
}
export function until(at, now) {
  const days = dayDiff(now, at);
  if (days === 1) return 'morgen';
  if (days > 1) return `in ${days} Tagen`;
  const min = Math.max(1, Math.round((at - now) / 60000));
  return min < 60 ? `in ${min} Min.` : `in ${Math.floor(min / 60)} Std.`;
}

/** Rückgabezeit eines Vertrags: „überfällig seit 17:00“ (heute) / „überfällig seit Fr 04.12. 17:00“ / „Rückgabe bis Di 08.12. 17:00“ */
export function dueText(end, now = new Date()) {
  const at = toDate(end);
  if (at < now) return `überfällig seit ${stamp(at, now)}`;
  return `Rückgabe bis ${dayTime(at, now)}`;
}

/** aktuelle Zeit, alle 30 s neu – für „seit …“ und „überfällig“ */
export function useNow(ms = 30000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}
