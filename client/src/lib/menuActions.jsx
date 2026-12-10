import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useToast } from '../components/ui.jsx';
import { THEKE_REASON, textOf } from './menu.js';

/**
 * Aktions-Register (MENUE-SPEC §5): Die aktuelle Seite meldet bei jedem Rendern ihre vorhandenen Aktionen
 * ({ 'verleih.tauschen': { on, reason, fn, sub?, keys? }, … }) – Menüleiste und Befehlssuche lösen sie aus, ohne die
 * Abläufe doppelt zu kennen (Muster wie lib/fkeys.jsx). Meldet die Seite eine Kennung nicht, gilt der Rückfall des Eintrags
 * (else: { cmd } | { to, then }); „then“ wird nach dem Seitenwechsel einmal ausgeführt, sobald die neue Seite die Kennung meldet.
 */
const Ctx = createContext(null);
const ViewCtx = createContext({});

/** sichtbarer Stand einer Meldung (nur einfache Werte – Vergleich per JSON wie FKeyProvider) */
const viewOf = (actions) => {
  const v = {};
  for (const [k, a] of Object.entries(actions || {})) {
    if (!a) continue;
    v[k] = {
      // „clickable“: gesperrtes Werkzeug mit Auswahlliste (Drucken bei mehreren Verleihen) – bedienbar
      on: !!a.on || !!(a.clickable && a.fn),
      reason: typeof a.reason === 'string' ? a.reason : '',
      sub: typeof a.sub === 'string' ? a.sub : undefined,
      keys: a.keys,
      // „danger“ der Seite überstimmt das Modell (Theke: Storno entfernt nur eine Position – kein Gefahr-Rot)
      danger: typeof a.danger === 'boolean' ? a.danger : undefined,
      // „hide“: gesperrt UND ohne Bezug zum aktuellen Stand (leere Theke ohne Kunde/Vorgang) – das Menü blendet den Eintrag aus
      hide: !!a.hide
    };
  }
  return v;
};

export function MenuActionProvider({ commands, go, children }) {
  const toast = useToast();
  const page = useRef({});
  const cmds = useRef(commands);
  cmds.current = commands;
  const goRef = useRef(go);
  goRef.current = go;
  const pending = useRef(null); // { id, label } – vorgemerkte Aktion nach Seitenwechsel
  const [view, setView] = useState({});

  /** gemeldete Aktion ausführen bzw. Grund zeigen; false = nicht gemeldet */
  const fire = useCallback((id) => {
    const a = page.current[id];
    if (!a) return false;
    if ((a.on || (a.clickable && a.fn)) && a.fn) a.fn();
    else toast.info(a.reason || 'Gerade nicht möglich');
    return true;
  }, [toast]);

  const register = useCallback((actions) => {
    page.current = actions || {};
    const v = viewOf(actions);
    setView((prev) => (JSON.stringify(prev) === JSON.stringify(v) ? prev : v));
    const p = pending.current;
    if (p && page.current[p.id]) {
      pending.current = null;
      // nie während des Renderns: nach dem Einhängen der neuen Seite
      setTimeout(() => fire(p.id), 0);
    }
  }, [fire]);

  const cmd = useCallback((name, item) => {
    const f = cmds.current?.[name];
    // dritter Wert: Meldungen der Seite lesen (Z-Wert-Rechner holt so die Maße der gewählten Person der Theke)
    if (f) f(item?.arg, item, { peek: (id) => page.current[id] || null });
  }, []);

  /** Eintrag ausführen (§5.2); gesperrte Einträge zeigen nur den Grund */
  const run = useCallback(async (item, ctx) => {
    pending.current = null;
    if (!item) return;
    if (item.cmd) return cmd(item.cmd, item);
    if (item.to) return goRef.current(item.to, item.home ? { state: { home: true } } : undefined);
    if (!item.run) return;
    if (fire(item.run)) return;
    const e = item.else;
    if (e?.cmd) return cmd(e.cmd, item);
    if (e?.to) {
      const ok = await goRef.current(e.to);
      if (ok === false || !e.then) return;
      // schon gemeldet (Seite war schon da bzw. hat sofort gemeldet)?
      if (fire(e.then)) return;
      const mark = { id: e.then };
      pending.current = mark;
      setTimeout(() => {
        if (pending.current === mark) {
          pending.current = null;
          toast.info(`${textOf(item.label, ctx)} – hier nicht verfügbar`);
        }
      }, 3000);
      return;
    }
    toast.info(item.offReason || THEKE_REASON);
  }, [cmd, fire, toast]);

  /** gemeldete Aktion selbst lesen (z. B. Maße der gewählten Person für den Z-Wert-Rechner) – null, wenn nicht gemeldet */
  const peek = useCallback((id) => page.current[id] || null, []);

  const api = useMemo(() => ({ register, run, fire, peek }), [register, run, fire, peek]);
  return (
    <Ctx.Provider value={api}>
      <ViewCtx.Provider value={view}>{children}</ViewCtx.Provider>
    </Ctx.Provider>
  );
}

/** Seite meldet ihre Aktionen (bei jedem Rendern, wie useFKeys); beim Verlassen wieder frei */
export function useMenuActions(actions) {
  const ctx = useContext(Ctx);
  useEffect(() => {
    ctx?.register(actions);
  });
  useEffect(() => () => ctx?.register({}), [ctx]);
}

/**
 * Für Menüleiste und Befehlssuche: state(item, path) → { on, reason, sub, keys, danger, here, hide }, run(item, ctx), fire(id).
 * here = die aktuelle Seite meldet die Aktion selbst (dann zeigt das Menü auch Seiten-Tasten wie F9–F12).
 * hide = die Menüleiste zeigt den Eintrag nicht (statt grau, Kritik „viel Ausgegrautes“): die Aktion geht auf dieser Maske
 * grundsätzlich nicht (nicht gemeldet, ohne Rückfall „else“) oder die Seite meldet sie gesperrt mit hide (leere Theke).
 * Grau mit Grund bleiben nur kurzfristige Zustände (Zeile wählen, Keine Änderungen, fehlendes Recht). Die Suche (Strg+K)
 * zeigt weiterhin alles – dort erklärt der Grund, wo es geht.
 */
export function useMenuRunner() {
  const ctx = useContext(Ctx);
  const view = useContext(ViewCtx);
  const state = useCallback((item, path) => {
    const globalKeys = item.scope === 'global' ? item.keys : undefined;
    if (!item.run) return { on: true, keys: globalKeys };
    const a = view[item.run];
    if (a) return { on: a.on, reason: a.on ? '' : a.reason || 'Gerade nicht möglich', sub: a.sub, keys: a.keys !== undefined ? a.keys : item.keys, danger: a.danger, here: true, hide: !a.on && a.hide };
    if (item.else) return { on: true, keys: globalKeys };
    return { on: false, reason: item.offReason || (path === '/' ? 'Hier nicht verfügbar' : THEKE_REASON), keys: globalKeys, hide: true };
  }, [view]);
  return { state, run: ctx?.run || (() => {}), fire: ctx?.fire || (() => false), peek: ctx?.peek || (() => null), view };
}
