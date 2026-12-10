/**
 * Werkzeugleiste (DESIGN §1.3/§2.5, SPEC §8.2, MENUE-SPEC §7.1/§7.2): role=toolbar „Werkzeuge“. Die Knöpfe kommen aus der
 * festen Liste WERKZEUGE (lib/menu.js) in der Auswahl und Reihenfolge der Arbeitsplatz-Rolle (System › Ansicht anpassen);
 * Trenner stehen zwischen den Gruppen. Jeder Knopf trägt den vollen Namen als aria-label und im title Name + Taste bzw. den
 * Sperrgrund. Gesperrt = aria-disabled (flach, gestrichelt), nie ausgeblendet.
 * Bei S (≤ 1600 px) zeigen einige Knöpfe nur das Symbol (Klasse ico-s), ◀ ▶ und Hilfe immer nur das Symbol (ico-a) –
 * rein per CSS, der Name bleibt.
 * tools: { [Name]: { on, reason, fn, title, kbd, pressed, danger, popup, expanded, clickable } } – clickable: gesperrt, aber ein
 * Klick öffnet trotzdem etwas (Druck bei mehreren Verleihen: Auswahlliste, SPEC §6.4).
 * „Drucken ▾“ öffnet die Liste print (DRUCKEN je Rolle) als role=menu unter dem Knopf; printPop: Auswahlliste „Verleih wählen“.
 */
import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useToast } from '../../components/ui.jsx';
import { ICONS } from '../../components/menuIcons.js';

/** Darstellung je Werkzeug: label = kürzeres sichtbares Wort, short = Wort bei S, ico = bei S nur Symbol, icoA = immer nur Symbol */
const LOOK = {
  'wz.kundeSpeichern': { label: 'Speichern' },
  'wz.akte': { label: 'Akte', ico: true },
  'wz.zurueck': { icoA: true, keys: 'Strg+←' },
  'wz.vor': { icoA: true, keys: 'Strg+→' },
  'wz.abschliessen': { label: 'Abschließen', ico: true, keys: 'F12' },
  'wz.ohneBarcode': { ico: true, kbd: 'F11' },
  'wz.person': { label: 'Person', ico: true, keys: 'F10' },
  'wz.tauschen': { ico: true },
  'wz.schaden': { ico: true },
  'wz.storno': { ico: true },
  'wz.etikett': { icoA: true },
  'wz.zwert': { label: 'Z-Wert', ico: true },
  'wz.benutzer': { icoA: true, keys: 'Strg+B' },
  'wz.hilfe': { icoA: true, keys: 'F1' }
};

function Tool({ name, icon: Icon, t = {}, label, short, ico, icoA, kbd, keys, children }) {
  const toast = useToast();
  // gesperrt: Name + Grund (title „Kundenakte öffnen“ bleibt so auch gesperrt auffindbar)
  const k = kbd || keys;
  const title = t.on ? [t.title || name, k && `(${k})`].filter(Boolean).join(' ') : t.reason ? `${name} – ${t.reason}` : name;
  return (
    <button
      type="button"
      className={`dk-tool ${ico ? 'ico-s' : ''} ${icoA ? 'ico-a' : ''} ${t.danger ? 'danger' : ''}`}
      aria-label={name}
      aria-disabled={!t.on || undefined}
      aria-pressed={t.pressed ?? undefined}
      aria-haspopup={t.popup || undefined}
      aria-expanded={t.popup ? !!t.expanded : undefined}
      title={title}
      onClick={() => (t.on || t.clickable ? t.fn?.() : t.reason && toast.info(t.reason))}
    >
      {Icon ? <Icon size={16} strokeWidth={2} aria-hidden="true" /> : null}
      {children || (icoA ? null : (
        <span className="lbl">
          {short ? <><span className="lbl-l">{label ?? name}</span><span className="lbl-s">{short}</span></> : label ?? name}
        </span>
      ))}
      {kbd ? <kbd aria-hidden="true">{kbd}</kbd> : null}
    </button>
  );
}

const ZEIT = ['wz.zeitraum', 'wz.rueckgabezeit'];
const Sep = () => <span className="dk-tb-sep" aria-hidden="true" />;

/**
 * „Drucken ▾“: Liste wie ein Menü der Leiste (role=menu, ↑↓ Pos1 Ende, Enter, Esc). Gesperrte Einträge bleiben sichtbar
 * (aria-disabled + Grund); ein Eintrag mit clickable öffnet die Auswahlliste „Verleih wählen“.
 */
function PrintMenu({ items, acts, printPop }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const listRef = useRef(null);
  const btnRef = useRef(null);
  const wrapRef = useRef(null);
  useEffect(() => {
    if (open) listRef.current?.querySelectorAll('[role="menuitem"]')[hi]?.focus();
  }, [open, hi]);
  // außerhalb klicken schließt; Esc schließt und gibt den Fokus dem Knopf zurück
  useEffect(() => {
    if (!open) return;
    const down = (e) => {
      if (!wrapRef.current?.contains(e.target)) setOpen(false);
    };
    const key = (e) => {
      if (e.key === 'Escape' && !document.querySelector('.modal-backdrop')) {
        e.stopPropagation();
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    window.addEventListener('mousedown', down);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key, true);
    };
  }, [open]);
  const close = (back = true) => {
    setOpen(false);
    if (back) btnRef.current?.focus();
  };
  const pick = (it) => {
    const a = acts[it.id] || {};
    if (!a.on && !a.clickable) {
      if (a.reason) toast.info(a.reason);
      return;
    }
    close(false);
    a.fn?.();
  };
  const onKey = (e) => {
    const n = items.length;
    if (e.key === 'ArrowDown') setHi((h) => (h + 1) % n);
    else if (e.key === 'ArrowUp') setHi((h) => (h - 1 + n) % n);
    else if (e.key === 'Home') setHi(0);
    else if (e.key === 'End') setHi(n - 1);
    else if (e.key === 'Tab') return close(false);
    else return;
    e.preventDefault();
  };
  const PrinterIcon = ICONS.Printer;
  return (
    <div className="pop-anchor dk-tb-grp" ref={wrapRef}>
      <button
        ref={btnRef}
        type="button"
        className="dk-tool dk-print"
        aria-label="Drucken"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Drucken – Verleihschein, Rechnung, Duplikat …"
        onClick={() => { setHi(0); setOpen((o) => !o); }}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setHi(0); setOpen(true); } }}
      >
        <PrinterIcon size={16} strokeWidth={2} aria-hidden="true" />
        <span className="lbl">Drucken</span>
        <ChevronDown size={14} className="dk-caret" aria-hidden="true" />
      </button>
      {open && (
        <div className="mp dk-printmenu" role="menu" aria-label="Drucken" ref={listRef} onKeyDown={onKey}>
          {items.map((it, i) => {
            const a = acts[it.id] || {};
            const Icon = ICONS[it.icon];
            const off = !a.on && !a.clickable;
            return (
              <button
                key={it.id}
                type="button"
                role="menuitem"
                className="mi"
                tabIndex={i === hi ? 0 : -1}
                aria-label={it.label}
                aria-describedby={(off && a.reason) || it.sub ? `pm-${i}-sub` : undefined}
                aria-disabled={off || undefined}
                data-hi={i === hi ? '' : undefined}
                title={off && a.reason ? `${it.label} – ${a.reason}` : a.title || undefined}
                onMouseEnter={() => setHi(i)}
                onClick={() => pick(it)}
              >
                <span className="mi-ico" aria-hidden="true">{Icon && <Icon size={16} />}</span>
                <span className="mi-tx">
                  <span className="mi-l">{it.label}</span>
                  {off && a.reason ? <span className="mi-sub" id={`pm-${i}-sub`}>{a.reason}</span> : it.sub ? <span className="mi-sub" id={`pm-${i}-sub`}>{it.sub}</span> : null}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {printPop}
    </div>
  );
}

export default function DeskToolbar({ items, tools, print, printActs, period, returnTime, periodPop, printPop }) {
  const firstExtra = items.findIndex((it) => it !== '|' && it.grp === 'extra');
  return (
    <div className="dk-tb" role="toolbar" aria-label="Werkzeuge">
      {items.map((it, i) => {
        if (it === '|') return i + 1 === firstExtra ? <span key={`s${i}`} className="dk-sp" /> : <Sep key={`s${i}`} />;
        if (it.id === 'wz.drucken') return <PrintMenu key={it.id} items={print} acts={printActs} printPop={printPop} />;
        if (ZEIT.includes(it.id)) {
          // Zeitraum und Rückgabezeit nebeneinander teilen sich ein Popover (ein Anker)
          if (ZEIT.includes(items[i - 1]?.id)) return null;
          const run = [it];
          for (let j = i + 1; ZEIT.includes(items[j]?.id); j++) run.push(items[j]);
          return (
            <div key={it.id} className="pop-anchor dk-period">
              {run.map((z) => (z.id === 'wz.zeitraum' ? (
                <Tool key={z.id} name="Zeitraum" icon={ICONS.CalendarDays} t={tools['Zeitraum']}>
                  <span className="lbl dk-val"><span className="lbl-l">{period.long}</span><span className="lbl-s">{period.short}</span></span>
                </Tool>
              ) : (
                <Tool key={z.id} name="Rückgabezeit" icon={ICONS.Clock} t={tools['Rückgabezeit']}>
                  <span className="lbl dk-val"><span className="lbl-l"><span className="dk-tool-pre">Rückgabe</span> {returnTime}</span><span className="lbl-s">{returnTime}</span></span>
                </Tool>
              )))}
              {periodPop}
            </div>
          );
        }
        const lk = LOOK[it.id] || {};
        const t = it.id === 'wz.verwerfen' ? { ...tools[it.label], danger: true } : tools[it.label];
        return <Tool key={it.id} name={it.label} icon={ICONS[it.icon]} t={t} {...lk} />;
      })}
    </div>
  );
}
