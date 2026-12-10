import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

/**
 * Funktionstasten F1–F12 wie in klassischer Kassensoftware.
 * Globale Tasten (Navigation) kommen vom Programmfenster, jede Maske kann
 * eigene Aktionen registrieren (meist F9–F12), die Vorrang haben.
 */
const Ctx = createContext(null); // stabil: register / run / globals-Ref
const ViewCtx = createContext({}); // aktuelle Belegung für die Leiste
export const FKEYS = ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12'];

const viewOf = (actions) => {
  const v = {};
  for (const [k, a] of Object.entries(actions || {})) if (a) v[k] = { label: a.label, disabled: !!a.disabled, go: !!a.go };
  return v;
};

export function FKeyProvider({ globals, children }) {
  const page = useRef({});
  const glob = useRef(globals);
  glob.current = globals;
  const [view, setView] = useState({});

  const run = useCallback((key) => {
    const a = page.current[key] || glob.current[key];
    if (a && !a.disabled) a.fn();
  }, []);

  useEffect(() => {
    const h = (e) => {
      if (!FKEYS.includes(e.key) || e.ctrlKey || e.altKey || e.metaKey) return;
      e.preventDefault();
      // gehaltene Taste (Tastenwiederholung) löst nur einmal aus – sonst schaltet z. B. F12 mehrfach hin und her
      if (e.repeat) return;
      if (document.querySelector('.modal-backdrop, .palette')) return;
      run(e.key);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [run]);

  const register = useCallback((actions) => {
    page.current = actions || {};
    const v = viewOf(actions);
    setView((prev) => (JSON.stringify(prev) === JSON.stringify(v) ? prev : v));
  }, []);

  const api = useMemo(() => ({ register, run, glob }), [register, run]);
  return (
    <Ctx.Provider value={api}>
      <ViewCtx.Provider value={view}>{children}</ViewCtx.Provider>
    </Ctx.Provider>
  );
}

/** Maske registriert ihre Funktionstasten: { F9: { label, fn, disabled, go } } */
export function useFKeys(actions) {
  const ctx = useContext(Ctx);
  useEffect(() => {
    ctx?.register(actions);
  });
  // beim Verlassen der Maske Tasten wieder freigeben (ctx ist stabil → nur beim Unmount)
  useEffect(() => () => ctx?.register({}), [ctx]);
}

/** Strg+S bzw. Cmd+S ohne Alt/Umschalt? (AltGr = Strg+Alt zählt nicht) */
export const isSaveKey = (e) => (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === 's' || e.key === 'S');

/**
 * Strg+S speichert in der Maske (Theke: Kunde; Kundenmaske: Kunde). Der Browser-Dialog „Seite speichern unter“ kommt
 * nie; gehaltene Taste und offene Dialoge (die fangen Strg+S bei Bedarf selbst) lösen nichts aus.
 * fn entscheidet selbst, ob gerade etwas zu speichern ist – immer der neueste Stand (Ref).
 */
export function useSaveKey(fn) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    const h = (e) => {
      if (!isSaveKey(e)) return;
      e.preventDefault();
      if (e.repeat || document.querySelector('.modal-backdrop, .palette')) return;
      ref.current?.();
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, []);
}

/**
 * Tastenbelegung als ruhige Liste (z.B. in der F1-Hilfe): zeigt die aktuell belegten Tasten der Maske
 * mit Beschriftung. Unbelegte Tasten erscheinen nicht; gerade nicht verfügbare sind gedämpft.
 */
export function FKeyBar({ keys = FKEYS }) {
  const { run, glob } = useContext(Ctx);
  const view = useContext(ViewCtx);
  const globals = glob.current;
  const rows = keys
    .map((k) => [k, view[k] || (globals[k] && viewOf({ [k]: globals[k] })[k])])
    .filter(([, a]) => a);
  if (!rows.length) return <div className="fk-list is-empty">In dieser Maske sind keine Aktionstasten belegt.</div>;
  return (
    <div className="fk-list no-print">
      {rows.map(([k, a]) => (
        <button key={k} type="button" className={`fk-row ${a.disabled ? 'off' : ''}`} disabled={a.disabled} onClick={() => run(k)} title={a.disabled ? 'gerade nicht verfügbar' : undefined}>
          <kbd className="kbd">{k}</kbd>
          <span>{a.label}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * Pfeiltasten-Navigation in einer Liste (Grid): ↑/↓ wählt, Enter öffnet.
 * Greift nicht, wenn ein Dialog offen ist oder in Textfeldern außer Suchfeldern getippt wird.
 */
export function useRowNav(rows, selId, setSelId, onEnter) {
  const st = useRef({});
  st.current = { rows, selId, setSelId, onEnter };
  useEffect(() => {
    const h = (e) => {
      if (!['ArrowDown', 'ArrowUp', 'Enter', 'PageDown', 'PageUp'].includes(e.key)) return;
      if (e.defaultPrevented) return; // Taste schon von einem Bedienelement verbraucht (z. B. Fahrkönnen ↑/↓ in der Kundenmaske)
      if (document.querySelector('.modal-backdrop, .palette')) return;
      const el = document.activeElement;
      const inSearch = el?.closest?.('.searchbox');
      if (el && ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName) && !inSearch) return;
      if (el?.tagName === 'BUTTON' && e.key === 'Enter') return; // Enter löst den Knopf selbst aus
      const { rows: list, selId: cur, setSelId: set, onEnter: enter } = st.current;
      if (!list?.length) return;
      const idx = list.findIndex((r) => r.id === cur);
      if (e.key === 'Enter') {
        if (idx >= 0 && enter) {
          e.preventDefault();
          enter(list[idx]);
        }
        return;
      }
      e.preventDefault();
      if (el?.tagName === 'BUTTON') el.blur(); // danach öffnet Enter die gewählte Zeile
      const step = e.key === 'PageDown' ? 15 : e.key === 'PageUp' ? -15 : e.key === 'ArrowDown' ? 1 : -1;
      const next = Math.max(0, Math.min(list.length - 1, (idx < 0 ? -1 : idx) + step));
      set(list[next].id);
      setTimeout(() => document.querySelector('tr.sel')?.scrollIntoView({ block: 'nearest' }), 0);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
}
