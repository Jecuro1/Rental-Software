/**
 * Werkzeugleiste (DESIGN §1.3/§2.5, SPEC §8.2, MENUE-SPEC §7.1/§7.2): role=toolbar „Werkzeuge“. Die Knöpfe kommen aus der
 * festen Liste WERKZEUGE (lib/menu.js) in der Auswahl und Reihenfolge der Arbeitsplatz-Rolle (System › Ansicht anpassen);
 * Trenner stehen zwischen den Gruppen. Jeder Knopf trägt den vollen Namen als aria-label und im title Name + Taste bzw. den
 * Sperrgrund. Gesperrt = aria-disabled (flach, gestrichelt); auf der leeren Theke (ohne Kunde und Vorgang) gibt die Theke
 * die gesperrten Werkzeuge gar nicht erst mit (Kritik „viel Ausgegrautes“) – sie erscheinen mit dem Kunden.
 * Jedes Werkzeug zeigt Symbol + Wort; nur ◀ ▶ stehen als Symbol mit Tooltip (icoA). Etikett, Benutzer und Hilfe tragen bei L
 * ein kurzes Wort (voller Name im Tooltip), bei S stehen sie in „Mehr ▾“ – nie als nacktes Symbol.
 * Bei S (narrow, ≤ 1600 px) – und bei L, falls die Auswahl nicht in eine Zeile passt – wandern die selten gebrauchten
 * Befehle (LOOK.more) in das Menü „Mehr ▾“ am rechten Ende –
 * dort mit Symbol, vollem Namen, Taste und Sperrgrund; die übrigen Knöpfe behalten ihr Wort.
 * tools: { [Name]: { on, reason, fn, title, kbd, pressed, danger, popup, expanded, clickable } } – clickable: gesperrt, aber ein
 * Klick öffnet trotzdem etwas (Druck bei mehreren Verleihen: Auswahlliste, SPEC §6.4).
 * „Drucken ▾“ öffnet die Liste print (DRUCKEN je Rolle) als role=menu unter dem Knopf; printPop: Auswahlliste „Verleih wählen“,
 * periodPop: Zeitraum-Popover. Fehlt „Drucken“ bzw. „Zeitraum“ in der Leiste der Rolle, hängen beide in einem eigenen Anker
 * unten links an der Leiste – so öffnen Menü, Kachel und Suche sie trotzdem (nie doppelt).
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, MoreHorizontal } from 'lucide-react';
import { Keys, useToast } from '../../components/ui.jsx';
import { ICONS } from '../../components/menuIcons.js';

/**
 * Darstellung je Werkzeug: label = kürzeres sichtbares Wort, icoA = nur Symbol (Name im Tooltip), more = bei S im Menü
 * „Mehr ▾“, kbd/keys = Taste im Tooltip bzw. im Menü
 */
const LOOK = {
  'wz.kundeSpeichern': { label: 'Speichern', keys: 'Strg+S' },
  'wz.akte': { label: 'Akte', more: true },
  'wz.zurueck': { icoA: true, keys: 'Strg+←' },
  'wz.vor': { icoA: true, keys: 'Strg+→' },
  'wz.abschliessen': { label: 'Abschließen', more: true, keys: 'F12' },
  'wz.ohneBarcode': { kbd: 'F11' },
  'wz.person': { label: 'Person', keys: 'F10' },
  'wz.tauschen': { more: true },
  'wz.schaden': { more: true },
  'wz.storno': { more: true, keys: 'Entf' },
  'wz.etikett': { label: 'Etikett', more: true },
  'wz.zwert': { label: 'Z-Wert', more: true },
  'wz.benutzer': { label: 'Benutzer', more: true, keys: 'Strg+B' },
  'wz.hilfe': { label: 'Hilfe', more: true, keys: 'F1' }
};

function Tool({ name, icon: Icon, t = {}, label, icoA, kbd, keys, children }) {
  const toast = useToast();
  // gesperrt: Name + Grund (title „Kundenakte öffnen“ bleibt so auch gesperrt auffindbar)
  const k = kbd || keys;
  const title = t.on ? [t.title || name, k && `(${k})`].filter(Boolean).join(' ') : t.reason ? `${name} – ${t.reason}` : name;
  return (
    <button
      type="button"
      className={`dk-tool ${icoA ? 'ico-a' : ''} ${t.danger ? 'danger' : ''}`}
      aria-label={name}
      aria-disabled={!t.on || undefined}
      aria-pressed={t.pressed ?? undefined}
      aria-haspopup={t.popup || undefined}
      aria-expanded={t.popup ? !!t.expanded : undefined}
      data-bad={t.bad || undefined}
      title={title}
      onClick={() => (t.on || t.clickable ? t.fn?.() : t.reason && toast.info(t.reason))}
    >
      {Icon ? <Icon size={16} strokeWidth={2} aria-hidden="true" /> : null}
      {children || (icoA ? null : <span className="lbl">{label ?? name}</span>)}
      {kbd ? <kbd aria-hidden="true">{kbd}</kbd> : null}
    </button>
  );
}

const ZEIT = ['wz.zeitraum', 'wz.rueckgabezeit'];
const Sep = () => <span className="dk-tb-sep" aria-hidden="true" />;

/**
 * Aufklappliste wie ein Menü der Leiste (role=menu, ↑↓ Pos1 Ende, Enter, Esc): „Drucken ▾“ und bei S „Mehr ▾“.
 * Gesperrte Einträge bleiben sichtbar (aria-disabled + Grund); ein Eintrag mit clickable öffnet die Auswahlliste
 * „Verleih wählen“. items: [{ id, label, icon, sub?, keys? }], acts: { [id]: { on, reason, fn, title, pressed, clickable } }.
 */
function DropMenu({ name, icon: BtnIcon, title, items, acts, className, flip, on, children }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const listRef = useRef(null);
  const btnRef = useRef(null);
  const wrapRef = useRef(null);
  useEffect(() => {
    if (open) listRef.current?.querySelectorAll('[role="menuitem"]')[hi]?.focus();
  }, [open, hi]);
  // außerhalb klicken schließt; Esc schließt und gibt den Fokus dem Knopf zurück. Alt (Menüleiste: Alt antippen bzw.
  // Alt+Buchstabe) schließt sofort, ebenso Fokus außerhalb (z. B. Strg+K) – nie zwei Menüs gleichzeitig offen, und Esc
  // gehört danach eindeutig der Menüleiste
  useEffect(() => {
    if (!open) return;
    const wrap = wrapRef.current;
    const down = (e) => {
      if (!wrap?.contains(e.target)) setOpen(false);
    };
    const key = (e) => {
      if (e.altKey && !e.ctrlKey) {
        setOpen(false);
        btnRef.current?.focus({ preventScroll: true });
      } else if (e.key === 'Escape' && !document.querySelector('.modal-backdrop')) {
        e.stopPropagation();
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    const out = (e) => {
      if (e.relatedTarget && !wrap?.contains(e.relatedTarget)) setOpen(false);
    };
    window.addEventListener('mousedown', down);
    window.addEventListener('keydown', key, true);
    wrap?.addEventListener('focusout', out);
    return () => {
      window.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key, true);
      wrap?.removeEventListener('focusout', out);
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
  return (
    <div className="pop-anchor dk-tb-grp" ref={wrapRef}>
      <button
        ref={btnRef}
        type="button"
        className={`dk-tool ${className}`}
        aria-label={name}
        aria-haspopup="menu"
        aria-expanded={open}
        data-on={on || undefined}
        title={title}
        onClick={() => { setHi(0); setOpen((o) => !o); }}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setHi(0); setOpen(true); } }}
      >
        <BtnIcon size={16} strokeWidth={2} aria-hidden="true" />
        <span className="lbl">{name}</span>
        <ChevronDown size={14} className="dk-caret" aria-hidden="true" />
      </button>
      {open && (
        <div className={`mp ${className}menu ${flip ? 'flip' : ''}`} role="menu" aria-label={name} ref={listRef} onKeyDown={onKey}>
          {items.map((it, i) => {
            const a = acts[it.id] || {};
            const Icon = ICONS[it.icon];
            const off = !a.on && !a.clickable;
            const sub = off && a.reason ? a.reason : a.pressed ? 'Eingeschaltet – noch einmal: aus' : it.sub;
            return (
              <button
                key={it.id}
                type="button"
                role="menuitem"
                className="mi"
                tabIndex={i === hi ? 0 : -1}
                aria-label={it.label}
                aria-describedby={sub ? `${className}-${i}-sub` : undefined}
                aria-disabled={off || undefined}
                data-hi={i === hi ? '' : undefined}
                data-on={a.pressed || undefined}
                title={off && a.reason ? `${it.label} – ${a.reason}` : a.title ? (a.title.startsWith('–') ? `${it.label} ${a.title}` : a.title) : undefined}
                onMouseEnter={() => setHi(i)}
                onClick={() => pick(it)}
              >
                <span className="mi-ico" aria-hidden="true">{Icon && <Icon size={16} />}</span>
                <span className="mi-tx">
                  <span className="mi-l">{it.label}</span>
                  {sub ? <span className="mi-sub" id={`${className}-${i}-sub`}>{sub}</span> : null}
                </span>
                {it.keys ? <Keys keys={it.keys} className="mi-k" hidden /> : null}
              </button>
            );
          })}
        </div>
      )}
      {children}
    </div>
  );
}

/** Trenner aufräumen, wenn Werkzeuge in „Mehr ▾“ wandern: keine doppelten, keine am Anfang oder Ende */
function tidy(list) {
  const out = [];
  for (const it of list) {
    if (it === '|' && (!out.length || out.at(-1) === '|')) continue;
    out.push(it);
  }
  while (out.at(-1) === '|') out.pop();
  return out;
}

export default function DeskToolbar({ items: all, tools, print, printActs, period, returnTime, periodPop, printPop, narrow }) {
  // Sicherheitsnetz bei L: passt die Auswahl der Rolle nicht in eine Zeile (lange Zeitraum-Angabe, eigene Werkzeugwahl),
  // wandern die seltenen Befehle wie bei S in „Mehr ▾“ – nie abgeschnittene Knöpfe am rechten Rand. Gemessen wird je Auswahl
  // (key); ändert sie sich (Kunde geladen/geschlossen), wird neu gemessen.
  const barRef = useRef(null);
  const key = all.map((it) => (it === '|' ? '|' : it.id)).join(',');
  const [crowd, setCrowd] = useState('');
  const fold = narrow || crowd === key;
  useLayoutEffect(() => {
    const el = barRef.current;
    if (fold || !el) return;
    if (el.scrollWidth > el.clientWidth + 1) setCrowd(key);
  });
  const moved = fold ? all.filter((it) => it !== '|' && LOOK[it.id]?.more) : [];
  const items = moved.length ? tidy(all.filter((it) => !moved.includes(it))) : all;
  const firstExtra = items.findIndex((it) => it !== '|' && it.grp === 'extra');
  const hasPrint = items.some((it) => it.id === 'wz.drucken');
  const hasPeriod = items.some((it) => ZEIT.includes(it.id));
  const moreItems = moved.map((it) => ({ id: it.id, label: it.label, icon: it.icon, keys: LOOK[it.id]?.kbd || LOOK[it.id]?.keys }));
  const moreActs = Object.fromEntries(moved.map((it) => [it.id, tools[it.label] || {}]));
  return (
    <div className="dk-tb" role="toolbar" aria-label="Werkzeuge" ref={barRef}>
      {items.map((it, i) => {
        if (it === '|') return i + 1 === firstExtra ? <span key={`s${i}`} className="dk-sp" /> : <Sep key={`s${i}`} />;
        if (it.id === 'wz.drucken') {
          return (
            <DropMenu key={it.id} name="Drucken" icon={ICONS.Printer} title="Drucken – Verleihschein, Rechnung, Duplikat …" items={print} acts={printActs} className="dk-print">
              {printPop}
            </DropMenu>
          );
        }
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
                  <span className="lbl dk-val"><span className="dk-tool-pre">Rückgabe</span> {returnTime}</span>
                </Tool>
              )))}
              {periodPop}
            </div>
          );
        }
        const lk = LOOK[it.id] || {};
        const t = it.id === 'wz.verwerfen' ? { ...tools[it.label], danger: true } : tools[it.label];
        return <Tool key={it.id} name={it.label} icon={ICONS[it.icon]} t={t} label={lk.label} icoA={lk.icoA} kbd={lk.kbd} keys={lk.keys} />;
      })}
      {moved.length > 0 && (
        <>
          {firstExtra < 0 && <span className="dk-sp" />}
          <DropMenu name="Mehr" icon={MoreHorizontal} title={`Weitere Befehle: ${moved.map((x) => x.label).join(', ')}`} items={moreItems} acts={moreActs}
            className="dk-more" flip on={moved.some((x) => tools[x.label]?.pressed)} />
        </>
      )}
      {(!hasPrint || !hasPeriod) && (
        <div className="pop-anchor dk-pop-fb">
          {!hasPrint && printPop}
          {!hasPeriod && periodPop}
        </div>
      )}
    </div>
  );
}
