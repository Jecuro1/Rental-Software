import { createContext, Fragment, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, forwardRef } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { X, Loader2, CheckCircle2, AlertTriangle, Info, MoreHorizontal, ChevronDown, CreditCard, Banknote, FileText, Clock } from 'lucide-react';
import JsBarcode from 'jsbarcode';
import { STATUS, moneyBlurText, numText } from '../lib/format.js';
import CatIcon from './CatIcon.jsx';
import { getProfile, beepKind, SOUND_TONES } from '../lib/station.js';

/**
 * Knopf; loading: Drehsymbol und gesperrt. disabled steht bewusst NACH den übrigen Angaben – ein disabled={false} des
 * Aufrufers darf die Ladesperre nie aufheben (sonst bucht ein Doppelklick zweimal).
 */
export function Button({ variant = 'default', size, icon: Icon, children, loading, disabled, className = '', ...p }) {
  return (
    <button className={`btn btn-${variant} ${size ? 'btn-' + size : ''} ${className}`} {...p} disabled={!!loading || !!disabled} aria-busy={loading || undefined}>
      {loading ? <Loader2 size={16} className="spin" /> : Icon ? <Icon size={size === 'lg' ? 20 : 16} /> : null}
      {children}
    </button>
  );
}

export const Input = forwardRef(function Input({ className = '', ...p }, ref) {
  // leeres Datumsfeld: nur optisch als ruhiger Platzhalter (statt Eingabemaske) – siehe .input.is-empty
  const empty = /^(date|datetime-local|time)$/.test(p.type || '') && !p.value ? 'is-empty' : '';
  return <input ref={ref} className={`input ${empty} ${className}`} {...p} />;
});

export function Select({ options = [], placeholder, className = '', ...p }) {
  // leer mit Platzhalter („wählen“): gedämpft wie ein leeres Textfeld
  const empty = placeholder !== undefined && (p.value === '' || p.value == null) ? 'is-empty' : '';
  return (
    <select className={`input ${empty} ${className}`} {...p}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => {
        const [v, l] = Array.isArray(o) ? o : [o.value, o.label];
        return (
          <option key={v} value={v}>
            {l}
          </option>
        );
      })}
    </select>
  );
}

export function Field({ label, hint, children, className = '', span }) {
  return (
    <label className={`field ${className}`} style={span ? { gridColumn: `span ${span}` } : undefined}>
      {label && <span className="field-label">{label}</span>}
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Card({ title, actions, children, className = '', pad = true }) {
  // Kartenköpfe ohne Symbol – ruhige Überschrift, Aktionen rechts
  return (
    <section className={`card ${className}`}>
      {(title || actions) && (
        <header className="card-head">
          <h3>
            <span className="card-title">{title}</span>
          </h3>
          <div className="row gap-s card-acts">{actions}</div>
        </header>
      )}
      <div className={pad ? 'card-body' : 'card-flush'}>{children}</div>
    </section>
  );
}

/**
 * Schwebendes Feld an einem Auslöser (Zeitraum, Maße, Kategorien …).
 * Schließt bei Klick daneben und mit Esc. align: 'left' | 'right'
 */
export function Popover({ open, onClose, children, align = 'left', className = '', width }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const down = (e) => {
      if (ref.current && !ref.current.parentElement?.contains(e.target) && !e.target.closest?.('.modal-backdrop')) onClose?.();
    };
    const key = (e) => {
      if (e.key === 'Escape' && !document.querySelector('.modal-backdrop')) {
        e.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener('mousedown', down);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key, true);
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div ref={ref} className={`popover pop-${align} ${className}`} style={width ? { width } : undefined} role="dialog">
      {children}
    </div>
  );
}

export function Badge({ color = 'gray', children, dot }) {
  return (
    <span className={`badge badge-${color}`}>
      {dot && <i className="dot" />}
      {children}
    </span>
  );
}

export function StatusBadge({ status }) {
  const [label, color] = STATUS[status] || [status, 'gray'];
  return (
    <Badge color={color} dot>
      {label}
    </Badge>
  );
}

/**
 * Kategorie in Arbeitsmasken: graues Kategorie-Symbol wie in Verleih und Rückgabe – keine bunten Punkte neben den
 * Statusfarben (rot „ausgebucht“, bernstein „knapp“). dot: farbiger Punkt statt Symbol, nur passend zu farbigen
 * Diagrammbalken (Statistik); ist die Farbe unbekannt, ohne Punkt (nie eine „falsche“ Farbe zeigen).
 */
export function CategoryChip({ name, color, dot }) {
  if (!dot) {
    return (
      <span className="cat-chip with-ico">
        <CatIcon name={name} size={16} />
        {name}
      </span>
    );
  }
  return (
    <span className={`cat-chip ${color ? '' : 'no-dot'}`} style={color ? { '--c': color } : undefined}>
      {name}
    </span>
  );
}

export function Spinner({ label }) {
  return (
    <div className="spinner-wrap">
      <Loader2 className="spin" size={22} /> {label}
    </div>
  );
}

/**
 * Leerzustand: Symbol im weichen Kreis, kurze Überschrift, gedämpfter Hinweis.
 * compact: kleine Variante für schmale Karten (z.B. rechte Spalte der Kasse).
 */
export function EmptyState({ icon: Icon = Info, title, children, compact }) {
  return (
    <div className={`empty-state ${compact ? 'compact' : ''}`}>
      <span className="es-ico"><Icon size={compact ? 16 : 20} strokeWidth={1.9} /></span>
      <span className="es-txt">
        <b>{title}</b>
        {children && <span>{children}</span>}
      </span>
    </div>
  );
}

export function Empty({ icon: Icon = Info, title, children }) {
  return (
    <div className="empty">
      <Icon size={34} strokeWidth={1.5} />
      <strong>{title}</strong>
      {children && <div className="muted">{children}</div>}
    </div>
  );
}

/** offene Dialoge in Öffnungsreihenfolge – Esc schließt nur den obersten (z. B. „Neuer Kunde“ über „Neue Reservierung“) */
const modalStack = [];
/** Suche Strg+K offen (liegt über Dialogen, gehört aber zur Seite): Sperre der Seite und Tab-Schleife ruhen solange */
let lockPaused = 0;

/**
 * Alles hinter dem obersten Dialog sperren (inert): Tab, Enter und Klicks erreichen die Seite dahinter nicht mehr – auch
 * nicht einen darunterliegenden Dialog. Nach jedem Öffnen/Schließen neu gesetzt; angefasst werden nur selbst gesperrte
 * Elemente (data-modal-inert), so bleibt die Sperre auch richtig, wenn Dialoge in anderer Reihenfolge schließen.
 */
function syncInert() {
  const top = lockPaused ? null : modalStack.at(-1)?.el;
  for (const el of document.body.children) {
    const lock = !!top && el !== top && !el.contains(top);
    if (lock && !el.inert) {
      el.inert = true;
      el.dataset.modalInert = '1';
    } else if (!lock && el.dataset.modalInert) {
      el.inert = false;
      delete el.dataset.modalInert;
    }
  }
}

/** bedienbare Elemente eines Dialogs in Tab-Reihenfolge (sichtbar, nicht gesperrt) */
const focusables = (root) =>
  [...root.querySelectorAll('button, input, select, textarea, [href], [tabindex]:not([tabindex="-1"])')].filter(
    (el) => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length > 0 && !el.closest('[inert]')
  );

/**
 * Dialog. Fokusführung: beim Öffnen bleibt ein Feld mit autoFocus vorn – sonst bekommt der Dialograhmen selbst den Fokus
 * (bewusst NICHT das erste Feld: ein Scan oder Enter löst dort sonst etwas aus, z. B. Verlängern oder einen geänderten
 * Barcode). Tab bleibt im Dialog, die Seite dahinter ist gesperrt; beim Schließen geht der Fokus an den Auslöser zurück,
 * falls er sonst ins Leere fiele (gezielte Fokussierungen der Masken, z. B. ins Scanfeld, gehen vor).
 */
/**
 * className / backClassName: Zusatzklassen für Dialog und Hintergrund (z. B. Kassieren als rechtes Seitenpanel
 * .dk-sheet / .dk-sheet-back) – Verhalten (Fokus, Esc, Tab-Schleife, inert) bleibt gleich.
 */
/**
 * Dialog. tone="danger": rundes Gefahr-Symbol vor dem Titel (Rückfragen zu Verwerfen, Storno, fremdem Artikel) – der Titel
 * bleibt Text, damit der Dialog weiter seinen Namen (aria-label) hat.
 */
export function Modal({ open, onClose, title, children, footer, width = 560, className = '', backClassName = '', tone, icon }) {
  const close = useRef(onClose);
  close.current = onClose;
  const backRef = useRef(null);
  const boxRef = useRef(null);
  // Auslöser merken, bevor Felder im Dialog (autoFocus) den Fokus nehmen – Effekte liefen erst danach
  const prevFocus = useRef(null);
  const wasOpen = useRef(false);
  if (open !== wasOpen.current) {
    if (open) prevFocus.current = document.activeElement;
    wasOpen.current = open;
  }
  // Klick daneben schließt erst, wenn der Dialog kurz offen ist: sonst trifft der zweite Klick eines Doppelklicks
  // (der den Dialog geöffnet hat) den Hintergrund und gilt als „Abbrechen“
  const openedAt = useRef(0);
  useLayoutEffect(() => {
    if (open) openedAt.current = performance.now();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const me = { el: backRef.current };
    const prev = prevFocus.current;
    modalStack.push(me);
    syncInert();
    // Fokus in den Dialog – erst nach Feldern, die ihn selbst (auch etwas später) nehmen
    const t = setTimeout(() => {
      const box = boxRef.current;
      if (box && modalStack.at(-1) === me && !box.contains(document.activeElement)) box.focus({ preventScroll: true });
    }, 0);
    const h = (e) => {
      if (modalStack.at(-1) !== me) return;
      if (e.key === 'Tab') {
        if (e.defaultPrevented || lockPaused) return;
        // Tab und Umschalt+Tab bleiben im Dialog (vom letzten zum ersten Element und zurück)
        const box = boxRef.current;
        if (!box) return;
        const els = focusables(box);
        const a = document.activeElement;
        const i = els.indexOf(a);
        if (!els.length) {
          e.preventDefault();
          box.focus({ preventScroll: true });
        } else if (!box.contains(a) || a === box || i < 0) {
          e.preventDefault();
          (e.shiftKey ? els.at(-1) : els[0]).focus();
        } else if (!e.shiftKey && i === els.length - 1) {
          e.preventDefault();
          els[0].focus();
        } else if (e.shiftKey && i === 0) {
          e.preventDefault();
          els.at(-1).focus();
        }
        return;
      }
      // schon behandelt (Feld im Dialog, Suche) → nichts tun
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      close.current?.();
    };
    window.addEventListener('keydown', h);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', h);
      const i = modalStack.indexOf(me);
      if (i >= 0) modalStack.splice(i, 1);
      syncInert();
      // Fokus zurück an den Auslöser – nur wenn er sonst auf <body> fiele und der Auslöser noch bedienbar ist
      setTimeout(() => {
        const a = document.activeElement;
        if (a && a !== document.body) return;
        if (!prev?.isConnected || prev === document.body || prev.closest('[inert]')) return;
        const top = modalStack.at(-1)?.el;
        if (top && !top.contains(prev)) return;
        prev.focus?.({ preventScroll: true });
      }, 0);
    };
  }, [open]);
  if (!open) return null;
  // direkt in <body>: Scrollbereiche mit Fade (Maske) würden den Dialog sonst mit abschneiden
  return createPortal(
    <div ref={backRef} className={`modal-backdrop ${backClassName}`} onMouseDown={(e) => e.target === e.currentTarget && performance.now() - openedAt.current > 450 && onClose?.()}>
      <div ref={boxRef} className={`modal ${className}`} style={{ maxWidth: width }} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} tabIndex={-1}>
        <header className="modal-head">
          {tone === 'danger' && (
            <span className="modal-ico modal-ico-danger" aria-hidden="true">
              <AlertTriangle size={18} />
            </span>
          )}
          {icon && tone !== 'danger' ? <span className="modal-ico modal-ico-own" aria-hidden="true">{icon}</span> : null}
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Schließen">
            <X size={18} />
          </button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>,
    document.body
  );
}

/**
 * Für die Suche Strg+K: sie liegt über einem offenen Dialog, gehört aber zur Seite (die hinter dem Dialog gesperrt ist).
 * active: solange die Suche selbst zu sehen ist, ruhen Sperre und Tab-Schleife des Dialogs.
 */
export function usePauseModalLock(active = true) {
  useEffect(() => {
    if (!active) return;
    lockPaused++;
    syncInert();
    return () => {
      lockPaused--;
      syncInert();
      // Suche zu, Dialog noch offen: Fokus zurück in den Dialog (das Suchfeld ist weg)
      setTimeout(() => {
        const box = modalStack.at(-1)?.el?.querySelector('.modal');
        const a = document.activeElement;
        if (box && (!a || a === document.body || a.closest('[inert]'))) box.focus({ preventScroll: true });
      }, 0);
    };
  }, [active]);
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map(([v, label, count]) => (
        <button key={v} type="button" role="tab" aria-selected={value === v} className={`tab ${value === v ? 'active' : ''}`} onClick={() => onChange(v)}>
          {label}
          {count != null && <span className="tab-count">{count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Kbd({ children }) {
  return <kbd className="kbd">{children}</kbd>;
}

/**
 * Tastenkürzel als Kappen – überall gleich (Menü, Suche, Kopf, F1-Hilfe): „Strg+K“ → [Strg] + [K], „F2“ → [F2].
 * hidden: nur Anzeige (die Taste steht dann z. B. in aria-keyshortcuts)
 */
export function Keys({ keys, className = '', hidden = false }) {
  const parts = String(keys || '').split('+').filter(Boolean);
  if (!parts.length) return null;
  return (
    <span className={`keys ${className}`.trim()} aria-hidden={hidden || undefined}>
      {parts.map((k, i) => (
        <Fragment key={i}>
          {i > 0 && <i>+</i>}
          <kbd className="kbd">{k}</kbd>
        </Fragment>
      ))}
    </span>
  );
}

export function Barcode({ value, height = 40, width = 1.6, fontSize = 12, displayValue = true }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current || !value) return;
    try {
      JsBarcode(ref.current, String(value), { format: 'CODE128', height, width, fontSize, margin: 0, displayValue, background: 'transparent' });
    } catch {
      /* ungültiger Code */
    }
  }, [value, height, width, fontSize, displayValue]);
  return <svg ref={ref} className="barcode" />;
}

/** Markenzeichen: Berggipfel als Inline-SVG (offline, keine Bilder) */
export function BrandMark({ size = 30 }) {
  return (
    <span className="brand-mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 24 24" width={size * 0.62} height={size * 0.62} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m3 19 6.2-10.5a1 1 0 0 1 1.7 0L17 19" />
        <path d="m13.6 13.2 1.9-3a1 1 0 0 1 1.7 0L21 19" />
        <path d="m7.4 11.6 1.6 1.4 1.6-1.2 1.4 1.2" />
      </svg>
    </span>
  );
}

/* ---------------- Toasts ---------------- */

const ToastCtx = createContext(() => {});

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const push = useCallback((msg, type = 'success', ms = 3500) => {
    const id = Math.random();
    // höchstens zwei Meldungen übereinander – die ältere geht früher
    setToasts((t) => [...t, { id, msg, type, at: Date.now() }].slice(-2));
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), ms);
  }, []);
  // Maskenwechsel: alte Erfolgs- und Info-Meldungen verschwinden (Fehler und Warnungen bleiben stehen);
  // was gerade eben zur Aktion gehörte (z. B. „Kunde angelegt“, dann Wechsel in den Verleih), bleibt sichtbar
  const { pathname } = useLocation();
  useEffect(() => {
    setToasts((t) => (t.some((x) => (x.type === 'success' || x.type === 'info') && Date.now() - x.at > 1000) ? t.filter((x) => x.type === 'error' || x.type === 'warn' || Date.now() - x.at <= 1000) : t));
  }, [pathname]);
  const toast = useCallback(
    Object.assign((m, ms) => push(m, 'success', ms), {
      error: (m) => {
        push(m?.message || String(m), 'error', 6000);
        beep(220);
      },
      info: (m) => push(m, 'info'),
      warn: (m) => push(m, 'warn', 5000)
    }),
    [push]
  );
  const Icon = { success: CheckCircle2, error: AlertTriangle, warn: AlertTriangle, info: Info };
  return (
    <ToastCtx.Provider value={toast}>
      {children}
      <div className="toasts">
        {toasts.map((t) => {
          const I = Icon[t.type];
          return (
            <div key={t.id} className={`toast toast-${t.type}`}>
              <I size={18} /> <span>{t.msg}</span>
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

/* ---------------- Betragsfeld ---------------- */

/* ---------------- Scanner in Eingabefeldern erkennen ---------------- */

/**
 * Barcode-Scanner in Eingabefeldern erkennen (Namen, Maße, Beträge, Schadensvermerk): ein Scanner „tippt“ seine Zeichen in
 * wenigen Millisekunden und schickt gleich danach Enter – ohne diese Prüfung landete z. B. ein Scan nach „30“ im Feld
 * Schadensgebühr als „301008“. Mindestens 4 Zeichen mit je < 40 ms Abstand, Enter < 80 ms danach; von Hand schafft das
 * niemand, gehaltene Tasten (Wiederholung) zählen nicht. Aufruf in onKeyDown; bei Enter → { code, before } oder null
 * (before = Feldwert vor dem ersten gescannten Zeichen).
 */
export function useScanGuard() {
  const seq = useRef([]);
  return (e) => {
    const now = performance.now();
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) {
      const last = seq.current.at(-1);
      if (!last || now - last.t > 40 || last.el !== e.target) seq.current = [];
      seq.current.push({ t: now, ch: e.key, before: e.target.value, el: e.target });
      return null;
    }
    if (e.key !== 'Enter') {
      seq.current = [];
      return null;
    }
    const q = seq.current;
    seq.current = [];
    return q.length >= 4 && q.at(-1).el === e.target && now - q.at(-1).t < 80 ? { code: q.map((x) => x.ch).join(''), before: q[0].before } : null;
  };
}

/**
 * onKeyDown für Zahlenfelder (Betrag, Prozent): Scan erkannt → Feld zurück auf den Wert davor; mit onScan(code, before)
 * geht der Code an das Scanziel der Maske, sonst nur ein tiefer Ton (nichts landet unbemerkt als Betrag im Feld).
 */
function useNumberScanKey(onChange, onScan, onKeyDown) {
  const guard = useScanGuard();
  return (e) => {
    const hit = guard(e);
    if (hit) {
      e.preventDefault();
      onChange(hit.before);
      if (onScan) onScan(hit.code, hit.before);
      else beep(440, 160, 'error'); // Warnung: Scan im Betragsfeld verworfen
      return;
    }
    onKeyDown?.(e);
  };
}

/**
 * Betragsfeld mit Komma („361,00“) – Textfeld statt type="number" (sonst verschluckt der Browser je nach Sprache das Komma).
 * Beim Verlassen sauber formatiert; gelesen wird mit parseNum. className: Zusatzklasse des Rahmens (z. B. 'money-big', 'dmg-fee').
 * onScan(code, before): Scan ins Feld (Scanner-Folge + Enter) → Feld behält seinen Wert, der Code geht an die Maske.
 * read: strenger Leser (z. B. readPrice) – Unlesbares bleibt beim Verlassen stehen statt still „0,00“; invalid: Feld markieren.
 */
export function MoneyInput({ value, onChange, placeholder, ariaLabel, className = '', inputClassName = '', autoFocus, disabled, onScan, onKeyDown, read, invalid }) {
  const onKey = useNumberScanKey(onChange, onScan, onKeyDown);
  return (
    <span className={`money-in ${className}`}>
      <i>€</i>
      <Input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        className={`${inputClassName} ${invalid ? 'bad' : ''}`}
        value={value ?? ''}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        autoFocus={autoFocus}
        disabled={disabled}
        onFocus={(e) => e.target.select()}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKey}
        onBlur={(e) => {
          // nur echte Eingaben umformatieren – ein unverändert verlassenes Vorgabefeld folgt weiter dem Betrag
          const f = moneyBlurText(e.target.value, read);
          if (f != null) onChange(f);
        }}
      />
    </span>
  );
}

/**
 * Prozentfeld (Rabatt, Stammrabatt, USt., Bruchschutz) mit Komma („7,5“) – Textfeld statt type="number": dort verschluckt
 * der Browser je nach Sprache das Komma („7,5“ → 75 %), und Mausrad oder Pfeiltasten verstellen den Wert unbemerkt.
 * value: Zahl oder Getipptes (Zahl wird deutsch gezeigt), onChange liefert den Text; gelesen wird mit parsePct.
 * bare: nur das Feld ohne „%“ darin (z. B. Kasse des Verleihs, dort steht das „%“ daneben).
 * onScan(code, before): Scan ins Feld → Wert bleibt, der Code geht an die Maske (wie MoneyInput).
 */
export const PercentInput = forwardRef(function PercentInput({ value, onChange, bare, className = '', inputClassName = '', onScan, onKeyDown, ...p }, ref) {
  const onKey = useNumberScanKey(onChange, onScan, onKeyDown);
  const field = (
    <Input ref={ref} type="text" inputMode="decimal" autoComplete="off" className={inputClassName} value={numText(value)}
      onFocus={(e) => e.target.select()} onChange={(e) => onChange(e.target.value)} onKeyDown={onKey} {...p} />
  );
  return bare ? field : <span className={`unit-in ${className}`}>{field}<i>%</i></span>;
});

/* ---------------- Akustisches Feedback beim Scannen ---------------- */

let audioCtx;
/** einen Ton spielen; at = Versatz in Sekunden (Tonfolgen) */
function tone(freq, ms, vol, at = 0) {
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.frequency.value = freq;
    g.gain.value = 0.13 * Math.max(0, Math.min(100, vol)) / 100;
    o.connect(g).connect(audioCtx.destination);
    const t = audioCtx.currentTime + at;
    o.start(t);
    o.stop(t + ms / 1000);
  } catch {
    /* kein Audio */
  }
}
/**
 * Ton der Theke – je Arbeitsplatz ein/aus (System › Dieser Arbeitsplatz › Töne). kind = Art des Tons ('error' = Fehler und
 * Warnungen, Vorgabe an; 'scan' = Scan in Ordnung, Vorgabe aus). Ohne Angabe gilt die Frequenzregel (soundKind: tief = Fehler) –
 * Warnungen mit höherem Ton (z. B. 440/660 Hz) geben die Art ausdrücklich an, sonst blieben sie in der Vorgabe stumm.
 */
export function beep(freq = 880, ms = 90, kind) {
  const p = getProfile();
  if (!p.sounds[beepKind(freq, kind)]) return;
  tone(freq, ms, p.volume);
}
/** benannter Ton (done = Kunde fertig, open = offener Betrag, error, scan); force = auch wenn abgeschaltet (Knopf „Test“) */
export function sound(kind, force = false) {
  const p = getProfile();
  if (!force && !p.sounds[kind]) return;
  let at = 0;
  for (const [f, ms] of SOUND_TONES[kind] || []) {
    tone(f, ms, p.volume, at);
    at += ms / 1000 + 0.04;
  }
}

/* ---------------- Bestätigungsdialog ---------------- */

const ConfirmCtx = createContext(async () => false);

/**
 * confirm({ title, message, ok, cancel, danger, focusCancel, alt }) → Promise<boolean> (mit alt: true | false | 'alt').
 * alt: Beschriftung einer dritten Wahl zwischen „Abbrechen“ und OK; Esc bleibt „Abbrechen“ (false).
 * altDanger: die dritte Wahl ist die gefährliche (roter Knopf, z. B. „Verwerfen“) – Fokus dann auf „Abbrechen“.
 * danger: roter Knopf und Fokus auf „Abbrechen“ – ein Enter (auch vom Scanner) bestätigt nie etwas Zerstörerisches.
 * focusCancel: Fokus auf „Abbrechen“ bei normalem Knopf (nicht rückgängig zu machen, aber nicht „gefährlich“).
 * message: Text oder eigener Inhalt (z. B. Liste); mit eigenem Inhalt ist der Dialog breiter (600 statt 520 px).
 * danger zeigt zusätzlich das Gefahr-Symbol vor dem Titel; width: eigene Breite.
 * Nach dem Schließen bekommt das vorher fokussierte Feld (z. B. das Scanfeld) den Fokus zurück, falls er sonst ins Leere fiele.
 */
export function ConfirmProvider({ children }) {
  const [state, setState] = useState(null);
  const confirm = useCallback(
    (opts) =>
      new Promise((resolve) => {
        setState({ ...(typeof opts === 'string' ? { message: opts } : opts), resolve, prev: document.activeElement });
      }),
    []
  );
  const close = (v) => {
    const prev = state?.prev;
    state?.resolve(v);
    setState(null);
    setTimeout(() => {
      const a = document.activeElement;
      if (a && a !== document.body) return;
      if (!prev?.isConnected || prev === document.body) return;
      if (document.querySelector('.modal-backdrop') && !prev.closest('.modal-backdrop')) return;
      prev.focus?.();
    }, 0);
  };
  // Fokus auf „Abbrechen“/„Zurück“, sobald etwas Gefährliches oder Unumkehrbares bestätigt würde
  const cancelFirst = !!(state?.danger || state?.focusCancel || state?.altDanger);
  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      <Modal
        open={!!state}
        onClose={() => close(false)}
        title={state?.title || 'Bitte bestätigen'}
        tone={state?.danger ? 'danger' : undefined}
        width={state?.width || (state?.message && typeof state.message !== 'string' ? 600 : state?.alt ? 560 : 520)}
        footer={
          <>
            {/* data-default: der vorgewählte (sichere) Knopf trägt seine Markierung auch nach Mausbedienung (DESIGN 2.13) */}
            <Button variant="ghost" onClick={() => close(false)} autoFocus={cancelFirst} data-default={cancelFirst || undefined}>{state?.cancel || 'Abbrechen'}</Button>
            {/* alt: dritte Wahl zwischen Abbrechen und OK – Ergebnis 'alt' (z. B. „Ohne Reservierung abschließen“) */}
            {state?.alt && <Button variant={state?.altDanger ? 'danger' : 'default'} onClick={() => close('alt')}>{state.alt}</Button>}
            <Button variant={state?.danger ? 'danger' : 'primary'} onClick={() => close(true)} autoFocus={!cancelFirst} data-default={!cancelFirst || undefined}>
              {state?.ok || 'OK'}
            </Button>
          </>
        }
      >
        {state?.message && (typeof state.message === 'string' ? <p>{state.message}</p> : <div className="confirm-body">{state.message}</div>)}
      </Modal>
    </ConfirmCtx.Provider>
  );
}

export const useConfirm = () => useContext(ConfirmCtx);

/* ---------------- Scan-Eingabe ---------------- */

/**
 * Eingabefeld für Barcode-Scanner (Scanner arbeitet wie eine Tastatur + Enter).
 * children: Zusatz rechts im Feld (z. B. Scan-Ziel „für Lena“); kbd={false} blendet den Enter-Hinweis aus.
 */
export const ScanInput = forwardRef(function ScanInput({ onScan, placeholder = 'Barcode scannen oder eingeben …', autoFocus = true, big, children, kbd = true, onKeyDown }, ref) {
  const [v, setV] = useState('');
  return (
    <form
      className={`scan ${big ? 'scan-big' : ''}`}
      onSubmit={(e) => {
        e.preventDefault();
        const code = v.trim();
        if (code) onScan(code);
        setV('');
      }}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 8v8M11 8v8M15 8v8M18 8v8" />
      </svg>
      <input ref={ref} value={v} onChange={(e) => setV(e.target.value)} onKeyDown={onKeyDown} placeholder={placeholder} autoFocus={autoFocus} autoComplete="off" spellCheck={false} />
      {children}
      {kbd && <Kbd>Enter</Kbd>}
    </form>
  );
});

/* ---------------- Aktionsmenü ("Weitere …") ---------------- */

export function Menu({ label = 'Weitere Aktionen', icon: Icon, items }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const h = (e) => !ref.current?.contains(e.target) && setOpen(false);
    window.addEventListener('mousedown', h);
    return () => window.removeEventListener('mousedown', h);
  }, [open]);
  const visible = items.filter(Boolean);
  if (!visible.length) return null;
  return (
    <div className="menu-wrap" ref={ref}>
      <Button icon={Icon} onClick={() => setOpen(!open)}>{label} ▾</Button>
      {open && (
        <div className="menu">
          {visible.map(([text, ItemIcon, fn, danger], i) => (
            <button key={i} className={danger ? 'danger' : ''} onClick={() => { setOpen(false); fn(); }}>
              {ItemIcon && <ItemIcon size={17} />} {text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------- Einheitliche Seitenbausteine ---------------- */

export function PageHeader({ title, sub, children, back }) {
  return (
    <div className="page-head">
      <div>
        {back}
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children && <div className="row gap wrap" style={{ alignItems: 'flex-end' }}>{children}</div>}
    </div>
  );
}

export const SearchBox = forwardRef(function SearchBox({ value, onChange, placeholder, autoFocus, onKeyDown }, ref) {
  return (
    <div className="searchbox">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input ref={ref} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} autoFocus={autoFocus} onKeyDown={onKeyDown} spellCheck={false} />
      {value && <button className="icon-btn" onClick={() => onChange('')} title="Leeren"><X size={16} /></button>}
    </div>
  );
});

/** Filter als große Chips mit Anzahl */
export function FilterChips({ items, value, onChange }) {
  return (
    <div className="chips">
      {items.map(([v, label, count, tone]) => (
        <button key={v} className={`chip ${value === v ? 'active' : ''} ${tone ? 'tone-' + tone : ''}`} onClick={() => onChange(v)}>
          {label}
          {count != null && <span className="chip-count">{count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Farbtöne passend zur Palette (Blau, Indigo, Petrol, Schiefer) – keine Rosa-/Rottöne */
const AVATAR_HUES = [214, 199, 228, 186, 206, 222];

export function Avatar({ name = '', color, size = 40 }) {
  const parts = String(name).trim().split(/\s+/);
  const ini = ((parts[0]?.[0] || '') + (parts.length > 1 ? parts.at(-1)[0] : '')).toUpperCase();
  const hue = AVATAR_HUES[[...String(name)].reduce((s, c) => s + c.charCodeAt(0), 0) % AVATAR_HUES.length];
  return (
    <span className="avatar-c" style={{ width: size, height: size, fontSize: size * 0.38, '--av-h': hue, ...(color ? { background: color, color: 'white' } : null) }}>
      {ini || '?'}
    </span>
  );
}

const PAY_ICONS = { karte: CreditCard, bar: Banknote, rechnung: FileText, later: Clock };
function PayIcon({ v }) {
  const I = PAY_ICONS[v];
  return I ? <I size={18} aria-hidden="true" /> : null;
}

/**
 * Zahlart als ruhiger Segment-Umschalter (nur Text); disabled: { [wert]: Grund } sperrt einzelne Zahlarten (Grund als title).
 * icons: Symbol über dem Wort (Kachelknöpfe im Kassieren-Panel, DESIGN §2.12) – der Name bleibt das Wort.
 */
/** allowed: aktive Zahlungsarten in Reihenfolge (System › Zahlungsarten) – fehlende Arten erscheinen nicht, „Später“ bleibt */
export function PayMethodPicker({ value, onChange, withLater, disabled, icons = false, allowed }) {
  const base = [['karte', 'Karte'], ['bar', 'Bar'], ['rechnung', 'Rechnung']];
  const shown = allowed ? base.filter(([v]) => allowed.includes(v) || v === value).sort((a, b) => allowed.indexOf(a[0]) - allowed.indexOf(b[0])) : base;
  const opts = [...shown, ...(withLater ? [['later', 'Später']] : [])];
  return (
    <div className="pay-methods" role="radiogroup" aria-label="Zahlart">
      {opts.map(([v, l]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          className={`pay-method ${value === v ? 'active' : ''}`}
          disabled={!!disabled?.[v]}
          title={disabled?.[v] || undefined}
          onClick={() => onChange(v)}
        >
          {icons ? <><PayIcon v={v} /><span>{l}</span></> : l}
        </button>
      ))}
    </div>
  );
}

/* ---------------- Desktop-Bausteine ---------------- */

/**
 * Werkzeugleisten-Knopf: Symbol + Beschriftung nebeneinander, optional Funktionstaste als Chip.
 * tone: 'go' (einzige Vollton-Aktion), 'primary' (Tinte), 'danger'.
 * compact: Nebenaktion – auf kleinen Bildschirmen (≤ 1500 px) nur Symbol, Text als Tooltip.
 * short: kürzere Beschriftung für kleine Bildschirme (statt nur Symbol).
 */
export function TB({ icon: Icon, children, fk, tone, compact, short, className = '', title, ...p }) {
  const text = typeof children === 'string' ? children : '';
  // Funktionstasten stehen nur in der Aktionsleiste unten – hier nur im Tooltip.
  // Aktionen mit F9–F12 stehen unten beschriftet; kompakt (≤ 1500 px) zeigt die Leiste sie nur als Symbol (.dock-dup)
  const dup = /^F(9|1[0-2])$/.test(fk || '') ? 'dock-dup' : '';
  return (
    <button type="button" className={`tbtn ${tone || ''} ${compact ? 'compact' : ''} ${short ? 'has-short' : ''} ${dup} ${className}`} title={title ?? (text ? `${text}${fk ? ` (${fk})` : ''}` : undefined)} aria-label={text || undefined} {...p}>
      <Icon size={17} strokeWidth={2} />
      {short ? <><span className="tb-long">{children}</span><span className="tb-short">{short}</span></> : <span>{children}</span>}
    </button>
  );
}

/**
 * „Mehr“-Knopf: selten benutzte Aktionen als Liste. Schließt bei Klick daneben und mit Esc.
 * items = [[text, Icon, fn, disabled, danger]]; up: Liste öffnet nach oben (Knopf am unteren Rand).
 */
export function TBMenu({ label = 'Mehr', icon: Icon = MoreHorizontal, items, className = '', up }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const h = (e) => !ref.current?.contains(e.target) && setOpen(false);
    const k = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('mousedown', h);
    window.addEventListener('keydown', k, true);
    return () => {
      window.removeEventListener('mousedown', h);
      window.removeEventListener('keydown', k, true);
    };
  }, [open]);
  const visible = items.filter(Boolean);
  if (!visible.length) return null;
  return (
    <div className={`menu-wrap tb-menu ${className}`} ref={ref}>
      <button type="button" className={`tbtn ${open ? 'on' : ''}`} aria-haspopup="menu" aria-expanded={open} title={visible.map(([t]) => t).join(' · ')} onClick={() => setOpen(!open)}>
        <Icon size={17} strokeWidth={2} />
        <span>{label}</span>
        <ChevronDown size={14} strokeWidth={2.2} className="tb-caret" />
      </button>
      {open && (
        <div className={`menu ${up ? 'up' : ''}`} role="menu">
          {visible.map(([text, ItemIcon, fn, disabled, danger], i) => (
            <button key={i} type="button" role="menuitem" className={danger ? 'danger' : ''} disabled={disabled} onClick={() => { setOpen(false); fn(); }}>
              {ItemIcon && <ItemIcon size={16} />} {text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Segment-Umschalter: items = [[wert, text, anzahl, 'red']] */
export function Segmented({ items, value, onChange }) {
  return (
    <div className="segmented">
      {items.map(([v, label, n, tone, extra, title]) => (
        <button key={v} type="button" className={value === v ? 'active' : ''} onClick={() => onChange(v)} title={title}>
          {label}
          {n != null && <span className={`n ${tone && n ? tone : ''}`}>{n}</span>}
          {extra}
        </button>
      ))}
    </div>
  );
}
