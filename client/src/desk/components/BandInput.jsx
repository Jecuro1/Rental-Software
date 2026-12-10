/**
 * Eingabefelder des Kundenbands (SPEC §1.1–§1.3, §4.10, DESIGN §2.2):
 *   BandInput      Textfeld mit Zuständen „geändert“ (Akzentpunkt) und „an anderem Platz geändert“ (gelb), Scanner-Schutz
 *                  (erkannter Scan mit Ziffer → Feld behält den Wert davor, Code geht an den Scan-Router), Enter/Esc → Scanfeld.
 *   LastNameCombo  Nachname im Leerzustand als Combobox mit Kundensuche (ab 2 Zeichen, 150 ms, 8 Treffer) und der letzten
 *                  Option „„Eingabe“ als neuen Kunden erfassen“.
 * Die aria-Namen kommen vom Aufrufer (Markup-Vertrag SPEC §14.1).
 */
import { useEffect, useId, useRef, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useDebounced } from '../../lib/hooks.js';
import { customerName, openRentalsTag } from '../../lib/format.js';
import { overdueByCustomer } from '../../lib/overdue.js';
import { useScanGuard, useToast } from '../../components/ui.jsx';

/** Zustandsklassen und title eines Bandfelds: geändert / an anderem Platz geändert / Warnung */
export function bandState({ changed, remote, warn, title }) {
  const cls = [changed && 'is-changed', remote != null && 'is-remote', warn && 'is-warn'].filter(Boolean).join(' ');
  const t = remote != null ? `An anderem Platz geändert: ${remote || '(leer)'}` : warn ? warn : changed ? 'geändert – noch nicht gespeichert' : title;
  return { cls, title: t };
}

/**
 * onKeyDown-Hülle für Bandfelder: Scanner-Folge mit Ziffer → onScan(code, before); Enter → onEnter; Esc → onEsc.
 * Ein schnell getippter Name ohne Ziffer bleibt Text.
 */
export function useBandKeys({ onScan, onEnter, onEsc }) {
  const guard = useScanGuard();
  return (e) => {
    const raw = guard(e);
    const hit = raw && /\d/.test(raw.code) ? raw : null;
    if (hit) {
      e.preventDefault();
      onScan?.(hit.code, hit.before);
      return true;
    }
    if (e.key === 'Enter' && !e.shiftKey && onEnter) {
      e.preventDefault();
      onEnter();
      return true;
    }
    if (e.key === 'Escape' && onEsc) {
      e.preventDefault();
      e.stopPropagation();
      onEsc();
      return true;
    }
    return false;
  };
}

/** Textfeld (bzw. Textbereich mit multiline) des Kundenbands */
export function BandInput({ id, label, value, onChange, onScan, focusScan, changed, remote, warn, title, className = '', placeholder, multiline, readOnly, ...rest }) {
  const st = bandState({ changed, remote, warn, title: title ?? (value ? String(value) : label) });
  const keys = useBandKeys({
    onScan: (code, before) => {
      onChange(before);
      onScan?.(code);
    },
    onEnter: multiline ? null : focusScan,
    onEsc: focusScan
  });
  const p = {
    id,
    className: `dk-in ${st.cls} ${className}`,
    'aria-label': label,
    value: value ?? '',
    placeholder,
    readOnly,
    autoComplete: 'off',
    spellCheck: false,
    title: st.title,
    onChange: (e) => onChange(e.target.value),
    onKeyDown: keys,
    ...rest
  };
  return multiline ? <textarea rows={2} {...p} /> : <input {...p} />;
}

/** Etikett offene/überfällige Verleihe in der Kundenliste: überfällig rot, offen ruhig */
const OpenTag = ({ t }) => (t ? <span className={`dk-tag ${t.over ? 'danger' : 'warn'}`} title={t.title}>{t.text}</span> : null);

/** eindeutiger Treffer (wie UniSearch/CustomerPicker): genau einer, oder genau ein Name/eine Kundennummer passt exakt */
function sureOf(list, term) {
  if (list.length === 1) return list[0];
  const t = term.trim().toLowerCase();
  const exact = list.filter((c) => customerName(c).toLowerCase() === t || String(c.customer_no || '').toLowerCase() === t);
  return exact.length === 1 ? exact[0] : null;
}

/**
 * Nachname als Kundensuche (nur ohne geladenen Kunden, SPEC §1.3).
 * onPick(kunde) lädt den Kunden; onCreate(eingabe) → Neukunde-Modus (Eingabe auf Vor-/Nachname/Telefon verteilt);
 * onScan(code) → Scanner-Eingabe (Feld behält den Wert davor). ↑/↓ wählen, Enter = gewählte Zeile, ohne Wahl nur ein
 * eindeutiger Treffer (sonst bleibt die Liste offen), ohne Treffer → Neukunde. Esc schließt die Liste, zweites Esc → Scanfeld.
 * onLeave(blurEvent): Feld verlassen (die Seite entscheidet, ob das ohne Wahl den Neukunde-Modus startet).
 */
export function LastNameCombo({ id, value, onChange, onPick, onCreate, onLeave, onScan, focusScan, changed, remote, className = '', placeholder }) {
  const toast = useToast();
  const lid = useId();
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState({ q: '', list: [] });
  const [over, setOver] = useState({}); // überfällige Verleihe je Kunde (Etikett wie in Strg+K)
  const [sel, setSel] = useState(-1); // -1 = nichts bewusst gewählt
  const busy = useRef(false);
  const term = String(value ?? '').trim();
  const dq = useDebounced(open ? term : '', 150);

  useEffect(() => {
    if (dq.length < 2) return;
    let alive = true; // späte Antwort eines älteren Begriffs überschreibt nichts
    api.get('/customers', { q: dq, limit: 8 }).then((l) => {
      if (!alive) return;
      setFound({ q: dq, list: l });
      setSel(-1);
      if (l.some((c) => c.open_rentals > 0)) overdueByCustomer().then((m) => alive && setOver(m));
    }, () => {});
    return () => {
      alive = false;
    };
  }, [dq]);

  const list = found.q === term ? found.list : [];
  const showing = open && term.length >= 2 && found.q === term;
  const options = showing ? [...list.map((c) => ({ key: `c${c.id}`, c })), { key: 'new', create: term }] : [];
  const choose = (o) => {
    setOpen(false);
    setSel(-1);
    if (o.c) onPick(o.c);
    else onCreate(o.create);
  };

  const keys = useBandKeys({
    onScan: (code, before) => {
      onChange(before);
      setOpen(false);
      onScan?.(code);
    }
  });
  const onKeyDown = async (e) => {
    if (keys(e)) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!options.length) return;
      e.preventDefault();
      setSel((k) => (e.key === 'ArrowDown' ? Math.min(options.length - 1, k + 1) : Math.max(0, k - 1)));
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (open && term) setOpen(false);
      else focusScan?.();
      return;
    }
    if (e.key === 'Tab') {
      setOpen(false);
      return;
    }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (term.length < 2) {
      if (!term) focusScan?.();
      return;
    }
    if (showing && sel >= 0 && options[sel]) return choose(options[sel]);
    if (busy.current) return;
    // Liste passt zum Begriff → Regel anwenden; sonst jetzt suchen (nie eine veraltete Liste übernehmen)
    let l = list;
    if (found.q !== term) {
      busy.current = true;
      try {
        l = await api.get('/customers', { q: term, limit: 8 });
        setFound({ q: term, list: l });
        setSel(-1);
      } catch (err) {
        toast.error(err);
        return;
      } finally {
        busy.current = false;
      }
    }
    const one = sureOf(l, term);
    if (one) return choose({ c: one });
    if (!l.length) return choose({ create: term });
    setOpen(true); // mehrere Treffer: Liste zeigen – ↓ wählt, Enter übernimmt
  };

  const optId = (k) => `${lid}-o${k}`;
  return (
    <span className="dk-combo grow">
      <input
        id={id}
        className={`dk-in ${bandState({ changed, remote }).cls} ${className}`}
        role="combobox"
        aria-label="Nachname"
        aria-autocomplete="list"
        aria-expanded={showing}
        aria-controls={`${lid}-list`}
        aria-activedescendant={showing && sel >= 0 ? optId(sel) : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        value={value ?? ''}
        title="Nachname – tippen sucht Kunden (↓ wählen, Enter laden); ohne Treffer wird ein neuer Kunde erfasst"
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setSel(-1);
        }}
        onKeyDown={onKeyDown}
        onBlur={(e) => {
          setOpen(false);
          onLeave?.(e);
        }}
      />
      {showing && (
        <ul className="dk-cdrop" role="listbox" id={`${lid}-list`} aria-label="Kunden">
          {options.map((o, k) => (
            <li
              key={o.key}
              id={optId(k)}
              role="option"
              aria-selected={k === sel}
              className={`dk-copt ${o.create != null ? 'is-new' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setSel(k)}
              onClick={() => choose(o)}
            >
              {o.c ? (
                <>
                  <span className="dk-copt-n">{customerName(o.c) || o.c.customer_no}</span>
                  <span className="dk-copt-m">{[o.c.customer_no, o.c.city].filter(Boolean).join(' · ')}</span>
                  {o.c.blocked ? <span className="dk-tag danger">gesperrt</span> : null}
                  <OpenTag t={openRentalsTag(o.c.open_rentals, over[o.c.id])} />
                </>
              ) : (
                <>
                  <UserPlus size={15} aria-hidden="true" />
                  <span className="dk-copt-n">„{o.create}“ als neuen Kunden erfassen</span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
