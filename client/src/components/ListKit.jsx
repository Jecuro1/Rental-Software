import { useEffect, useRef, useState } from 'react';
import { CalendarDays, ChevronDown, X, Check } from 'lucide-react';
import { addDays, toDateInput, DATE_HINT } from '../lib/format.js';
import { toDate, shortDay } from '../lib/when.js';
import { Avatar, Popover, Button } from './ui.jsx';

/*
 * Bausteine der Listenmasken (Verträge, Kunden, Reservierungen):
 * deutsches Datumsfeld, Zeitraum-Chip mit Schnellwahl, Kunde mit Avatar, Zeitraum als Text.
 */

const pad = (n) => String(n).padStart(2, '0');

/** 'YYYY-MM-DD' → 'TT.MM.JJJJ' */
export const isoToDe = (iso) => {
  const [y, m, d] = String(iso || '').slice(0, 10).split('-');
  return y && m && d ? `${d}.${m}.${y}` : '';
};

/**
 * Deutsche Eingabe → 'YYYY-MM-DD'. Versteht „6.12.“, „06.12.26“, „6.12.2026“, „061226“.
 * Leer → '', unlesbar → null. Zweistellige Jahre: bis nächstes Jahr 20xx, sonst 19xx.
 */
export function parseDe(text, now = new Date()) {
  const t = String(text || '').trim();
  if (!t) return '';
  const m = t.match(/^(\d{1,2})[.\-/](\d{1,2})(?:[.\-/](\d{2}|\d{4})?)?$/) || t.match(/^(\d{2})(\d{2})(\d{2}|\d{4})?$/);
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  let y = m[3] == null ? now.getFullYear() : Number(m[3]);
  if (m[3] && m[3].length === 2) y += y > (now.getFullYear() % 100) + 1 ? 1900 : 2000;
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}

// einheitlicher Hinweis bei unlesbarem Datum – steht in lib/format.js (auch für die reinen Verleih-Module), hier weitergereicht
export { DATE_HINT };

/**
 * Datumsfeld TT.MM.JJJJ statt nativem Kalenderfeld (zeigt je nach Browser „mm/dd/yyyy“).
 * value/onChange in ISO ('YYYY-MM-DD'); Unlesbares bleibt stehen und wird beim Verlassen markiert.
 * onBad(true|false): meldet sofort beim Tippen, ob das Feld gerade NICHT gespeichert werden kann – die Maske sperrt dann
 * Speichern, statt still den letzten gültigen Wert zu nehmen. required: leer zählt ebenfalls als ungültig.
 */
export function DateField({ value, onChange, className = '', onBlur, onBad, required, ...p }) {
  const [text, setText] = useState(isoToDe(value));
  const [bad, setBad] = useState(false);
  const report = useRef(onBad);
  report.current = onBad;
  const invalid = (t) => (String(t).trim() === '' ? !!required : parseDe(t) === null);
  useEffect(() => {
    // von außen geändert (anderer Kunde, Schnellwahl) → Anzeige nachziehen
    if ((parseDe(text) ?? '') !== (value || '')) {
      setText(isoToDe(value));
      setBad(false);
      report.current?.(invalid(isoToDe(value)));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  // Feld verschwindet (Dialog/Popover zu) → es sperrt nichts mehr
  useEffect(() => () => report.current?.(false), []);
  return (
    <input
      className={`input date-de ${bad ? 'bad' : ''} ${className}`}
      inputMode="numeric"
      autoComplete="off"
      placeholder="TT.MM.JJJJ"
      value={text}
      aria-invalid={bad || undefined}
      title={bad ? DATE_HINT : undefined}
      onChange={(e) => {
        const t = e.target.value;
        setText(t);
        report.current?.(invalid(t));
        const iso = parseDe(t);
        if (iso === null) return;
        setBad(false);
        if (iso !== (value || '')) onChange(iso);
      }}
      onBlur={(e) => {
        const iso = parseDe(text);
        if (iso === null || (required && iso === '')) setBad(true);
        else setText(isoToDe(iso));
        onBlur?.(e);
      }}
      {...p}
    />
  );
}

/** „9“, „930“, „9:30“, „17.00“ → 'HH:MM' (oder null) */
const parseTime = (s) => {
  const m = String(s || '').trim().match(/^(\d{1,2})(?:[:.]?(\d{2}))?$/);
  if (!m || Number(m[1]) > 23 || Number(m[2] || 0) > 59) return null;
  return `${pad(Number(m[1]))}:${pad(Number(m[2] || 0))}`;
};

/**
 * Datum + Uhrzeit deutsch (TT.MM.JJJJ  HH:MM); value/onChange wie datetime-local ('YYYY-MM-DDTHH:mm').
 * onBad wie DateField – gilt für Datum (Pflicht) und Uhrzeit zusammen.
 */
export function DateTimeField({ value, onChange, label, onBad }) {
  const [day, time = ''] = String(value || '').split('T');
  const [t, setT] = useState(time);
  const [badD, setBadD] = useState(false);
  const [badT, setBadT] = useState(false);
  const report = useRef(onBad);
  report.current = onBad;
  // von außen geändert → Uhrzeit nachziehen; was gerade getippt wird („9“ = 09:00) bleibt stehen
  useEffect(() => {
    setT((cur) => (parseTime(cur) === time ? cur : time));
    setBadT(false);
  }, [time]);
  useEffect(() => {
    report.current?.(badD || badT);
  }, [badD, badT]);
  useEffect(() => () => report.current?.(false), []);
  return (
    <div className="dt-de">
      <DateField value={day} required aria-label={`${label} Datum`} onBad={setBadD} onChange={(d) => d && onChange(`${d}T${time || '09:00'}`)} />
      <input
        className="input dt-time"
        inputMode="numeric"
        autoComplete="off"
        aria-label={`${label} Uhrzeit`}
        placeholder="HH:MM"
        value={t}
        onChange={(e) => {
          setT(e.target.value);
          const x = parseTime(e.target.value);
          setBadT(!x);
          if (x && day && x !== time) onChange(`${day}T${x}`);
        }}
        onBlur={() => {
          setT(parseTime(t) || time);
          setBadT(false);
        }}
      />
    </div>
  );
}

/* ---------- Zeitraum: Chip mit Schnellwahl und Von–Bis ---------- */

const PRESETS = [
  ['today', 'Heute'],
  ['yesterday', 'Gestern'],
  ['week', 'Diese Woche'],
  ['month', 'Dieser Monat'],
  ['lastmonth', 'Letzter Monat']
];

export function presetRange(key, now = new Date()) {
  const d = (x) => toDateInput(x);
  const y = now.getFullYear();
  const m = now.getMonth();
  if (key === 'today') return [d(now), d(now)];
  if (key === 'yesterday') return [d(addDays(now, -1)), d(addDays(now, -1))];
  if (key === 'week') {
    const mon = addDays(now, -((now.getDay() + 6) % 7));
    return [d(mon), d(addDays(mon, 6))];
  }
  if (key === 'month') return [d(new Date(y, m, 1)), d(new Date(y, m + 1, 0))];
  if (key === 'lastmonth') return [d(new Date(y, m - 1, 1)), d(new Date(y, m, 0))];
  return ['', ''];
}

/** „06.12.“ (laufendes Jahr) bzw. „06.12.25“ */
const deShort = (iso, now = new Date()) => {
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${Number(y) === now.getFullYear() ? '' : y.slice(2)}`;
};

/** Beschriftung des Chips: Name der Schnellwahl oder „01.12. – 06.12.“ */
export function rangeLabel(from, to) {
  if (!from && !to) return '';
  const p = PRESETS.find(([k]) => {
    const [a, b] = presetRange(k);
    return a === from && b === to;
  });
  if (p) return p[1];
  if (from && to) return from === to ? deShort(from) : `${deShort(from)} – ${deShort(to)}`;
  return from ? `ab ${deShort(from)}` : `bis ${deShort(to)}`;
}

/**
 * Zeitraum-Chip: Klick (oder F12 der Maske über open/setOpen) öffnet Schnellwahl und Von–Bis.
 * title: wofür der Zeitraum gilt, z. B. „Ausgabe im Zeitraum“.
 * fixed: es gibt immer einen Zeitraum (Kasse, Statistik) – ohne „Alle Tage“ und ohne X.
 * label: eigene Beschriftung ('' = ruhig „Zeitraum“, z. B. wenn ein Segment der Maske den Zeitraum schon zeigt).
 */
export function RangeChip({ from, to, onChange, open, setOpen, title = 'Zeitraum', fixed, label: shown }) {
  const [a, setA] = useState(from);
  const [b, setB] = useState(to);
  useEffect(() => {
    if (open) {
      setA(from);
      setB(to);
    }
  }, [open, from, to]);
  const label = shown ?? rangeLabel(from, to);
  const apply = (x, y) => {
    // vertauschte Eingabe still richtigstellen
    const [f, t] = x && y && x > y ? [y, x] : [x, y];
    onChange(f || '', t || '');
    setOpen(false);
  };
  // Von–Bis übernehmen: nur, wenn beide Felder lesbar sind (sonst markiert das Feld sich selbst)
  const formRef = useRef(null);
  const applyOwn = () => {
    const el = formRef.current.elements;
    const x = parseDe(el.von.value);
    const y = parseDe(el.bis.value);
    if (x === null) return el.von.focus();
    if (y === null) return el.bis.focus();
    // fester Zeitraum: ein leeres Feld übernimmt das andere (ein einzelner Tag)
    if (fixed && !(x || y)) return el.von.focus();
    apply(fixed ? x || y : x, fixed ? y || x : y);
  };
  const onKey = (e) => {
    if (e.key !== 'Enter') return;
    // nicht an die Zeilen-Tastatur weiterreichen (sonst öffnet Enter danach die gewählte Zeile)
    e.preventDefault();
    e.stopPropagation();
    applyOwn();
  };
  return (
    <div className="pop-anchor range">
      <button type="button" className={`chip-btn ${label ? 'on' : ''} ${fixed ? 'fixed' : ''}`} aria-haspopup="dialog" aria-expanded={open} aria-label={label ? `Zeitraum: ${label}` : 'Zeitraum'} onClick={() => setOpen(!open)}>
        <CalendarDays size={17} strokeWidth={2} />
        <span>{label || 'Zeitraum'}</span>
        <ChevronDown size={15} strokeWidth={2.2} className="chip-caret" />
      </button>
      {label && !fixed && (
        <button type="button" className="chip-x" title="Zeitraum aufheben" aria-label="Zeitraum aufheben" onClick={() => onChange('', '')}>
          <X size={15} strokeWidth={2.2} />
        </button>
      )}
      <Popover open={open} onClose={() => setOpen(false)} className="range-pop" width={360}>
        <div className="pop-title">{title}</div>
        <div className="range-presets">
          {PRESETS.map(([k, l]) => {
            const [x, y] = presetRange(k);
            const on = x === from && y === to;
            return (
              <button key={k} type="button" className={`menu-row ${on ? 'on' : ''}`} onClick={() => apply(x, y)}>
                <span>{l}</span>
                <em>{x === y ? deShort(x) : `${deShort(x)} – ${deShort(y)}`}</em>
                {on && <Check size={16} />}
              </button>
            );
          })}
        </div>
        <form ref={formRef} className="range-own" onSubmit={(e) => e.preventDefault()}>
          <label className="pf"><span>Von</span><DateField name="von" value={a} onChange={setA} onKeyDown={onKey} /></label>
          <label className="pf"><span>Bis</span><DateField name="bis" value={b} onChange={setB} onKeyDown={onKey} /></label>
        </form>
        <div className="pop-foot">
          {fixed ? <span /> : <button type="button" className="link-btn" disabled={!from && !to} onClick={() => apply('', '')}>Alle Tage</button>}
          <Button variant="primary" size="sm" onClick={applyOwn}>Übernehmen</Button>
        </div>
      </Popover>
    </div>
  );
}

/* ---------- Zellen ---------- */

/** Kunde mit Avatar: Name + leise Zusatzzeile */
export function Who({ name, sub, size = 36, children }) {
  return (
    <div className="who">
      <Avatar name={name} size={size} />
      <div className="who-t">
        <b className="c2-main">{name || '–'}{children}</b>
        {sub && <span className="c2-sub">{sub}</span>}
      </div>
    </div>
  );
}

/** Zeitpunkt knapp für Listen: „Fr 04.12. 21:06“ (laufendes Jahr) bzw. „04.12.25 21:06“ */
export function listStamp(at, now = new Date(), withTime = true) {
  const d = toDate(at);
  const day = d.getFullYear() === now.getFullYear() ? shortDay(d) : `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${String(d.getFullYear()).slice(2)}`;
  return withTime ? `${day} ${pad(d.getHours())}:${pad(d.getMinutes())}` : day;
}
