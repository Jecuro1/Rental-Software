import { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, CalendarDays, FolderOpen, Package, UserPlus, CornerDownLeft, ChevronDown } from 'lucide-react';
import { api } from '../lib/api.js';
import { useDebounced } from '../lib/hooks.js';
import { fmtTime, fmtWeekday, customerName, articleLabel, openRentalsTag, STATUS } from '../lib/format.js';
import { Avatar, Badge, Kbd, beep, useToast } from './ui.jsx';
import CatIcon from './CatIcon.jsx';

/*
 * Universelle Suche – gemeinsam für das Scanfeld der Theke (pages/Desk.jsx, Textsuche R5) und die Suche Strg+K (CommandPalette):
 * gleiche Treffer, gleiche Reihenfolge, gleiche Aktion je Zeile. Was eine Aktion konkret auslöst, entscheidet
 * die jeweilige Maske über exec(go) mit go = { customer } | { reservation } | { article } | { contract, path } | { path } | { create } | { expand }.
 * Offener Verleih: { contract: id, path: '/?vertrag=<id>' } – die Theke springt ihn direkt an, Strg+K navigiert über den Deep-Link.
 * Zustände (tag = [Text, Farbe, Punkt?]) wie in den Listen: Badge mit Punkt und den Bezeichnungen aus STATUS
 * („Überfällig“, „Teilrückgabe“, „Verfügbar“ …); nur Zähler („2 offen“) und „gesperrt“ ohne Punkt wie in der Kundenakte.
 */

const OPEN_RENTAL = ['active', 'partial'];
const FETCH = 40; // je Gruppe höchstens so viele laden; sichtbar sind weniger, der Rest steht als „n weitere …“ da
const DAY = 86400000;
const toDate = (s) => new Date(String(s).replace(' ', 'T'));
const isoDay = (d) => d.toLocaleDateString('sv-SE');

/** Scanner-Code: enthält Ziffern, kein Leerzeichen → zuerst als Barcode nachschlagen */
export const looksLikeCode = (t) => /\d/.test(t) && !/\s/.test(t);

/** Artikel zum Barcode oder null, wenn es ihn nicht gibt */
export async function lookupBarcode(code) {
  try {
    return await api.get(`/articles/barcode/${encodeURIComponent(code)}`);
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

/** Vorbelegung „Neuer Kunde“ aus dem Suchtext: „Max Müller“ → Vor-/Nachname, Ziffern → Telefon */
export function newCustomerFrom(term) {
  const parts = String(term || '').trim().split(/\s+/).filter(Boolean);
  const last = parts.length > 1 ? parts.pop() : parts[0] || '';
  const phone = /\d/.test(last);
  return { first_name: parts.length && parts[0] !== last ? parts.join(' ') : '', last_name: phone ? '' : last, phone: phone ? last : '', country: 'AT', language: 'de', discount_percent: 0 };
}

export async function searchAll(t) {
  const [customers, open, any, reservations, articles] = await Promise.all([
    api.get('/customers', { q: t, limit: FETCH }),
    // offene Verträge eigens laden – sonst könnten viele alte Verträge eines Stammkunden sie verdrängen
    api.get('/rentals', { q: t, filter: 'open', limit: FETCH }),
    api.get('/rentals', { q: t, limit: FETCH }),
    api.get('/reservations', { q: t }),
    api.get('/articles', { q: t, limit: FETCH, all: 1 })
  ]);
  const seen = new Set(open.map((r) => r.id));
  // offen vor abgeschlossen; offen nach Rückgabezeit (Überfälliges oben), abgeschlossen die neuesten zuerst
  const rentals = [
    ...[...open].sort((a, b) => a.end_at.localeCompare(b.end_at) || a.id - b.id),
    ...any.filter((r) => !seen.has(r.id)).sort((a, b) => b.start_at.localeCompare(a.start_at) || b.id - a.id)
  ];
  const capped = { customer: customers.length >= FETCH, rental: open.length >= FETCH || any.length >= FETCH, reservation: false, article: articles.length >= FETCH };
  return { customers, rentals, reservations, articles, capped };
}

/** gefundenen Text hervorheben – jedes Suchwort für sich, Groß-/Kleinschreibung egal */
export function Hi({ text, q }) {
  const s = String(text ?? '');
  const words = String(q || '').split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!s || !words.length) return s;
  return s.split(new RegExp(`(${words.join('|')})`, 'gi')).map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p));
}

const hasWord = (v, q) => !!v && String(q).split(/\s+/).some((w) => w && String(v).toLowerCase().includes(w.toLowerCase()));

/** „heute 17:00“, „morgen 10:00“, sonst „Mo 07.12. 10:00“ */
function when(s, now) {
  const rel = { [isoDay(now)]: 'heute', [isoDay(new Date(+now + DAY))]: 'morgen', [isoDay(new Date(+now - DAY))]: 'gestern' }[String(s).slice(0, 10)];
  return `${rel || fmtWeekday(s)} ${fmtTime(s)}`;
}

/** Nummer · Name – Verträge, Reservierungen und Artikel beginnen mit ihrer Nummer */
const numTitle = (no, rest, q) => (
  <>
    <span className="sr-num"><Hi text={no} q={q} /></span>
    <i className="sr-sep">·</i>
    <Hi text={rest} q={q} />
  </>
);

/** Etikett offene/überfällige Verleihe als Abzeichen: überfällig rot mit Punkt, offen grau ohne Punkt */
const openTag = (t) => (t ? (t.over ? [t.text, 'red'] : [t.text, 'gray', false]) : null);

function customerRow(c, q, now, ctx) {
  const name = customerName(c);
  const akte = { path: `/kunden/${c.id}` };
  return {
    key: `c${c.id}`,
    lead: <Avatar name={name} size={38} />,
    title: <Hi text={name} q={q} />,
    sub: <Hi text={[c.customer_no, c.phone, c.hotel || c.city].filter(Boolean).join(' · ')} q={q} />,
    // überfällig rot mit Punkt wie in der Kundenakte (gezählt aus den Verträgen derselben Suche), sonst neutral „n offen“ –
    // dasselbe Etikett wie in der Kundenauswahl des Bands (openRentalsTag)
    tag: c.blocked ? ['gesperrt', 'red', false] : openTag(openRentalsTag(c.open_rentals, ctx?.overBy[c.id])),
    // gesperrt: in Strg+K wie in der Kundenmaske kein Verleih – die Akte öffnen. Auf der Theke (ctx.loadBlocked) wird er
    // geladen wie aus der Nachname-Suche (SPEC §1.2: Rückgaben und alte Salden erlaubt, neuer Verleih gesperrt)
    ...(c.blocked && !ctx?.loadBlocked
      ? { action: 'Akte öffnen', go: akte }
      : { action: c.blocked ? 'Laden' : 'Verleih starten', go: { customer: c }, alt: { label: 'Akte', icon: FolderOpen, go: akte } })
  };
}

function rentalRow(r, q, now) {
  const open = OPEN_RENTAL.includes(r.status);
  const over = open && toDate(r.end_at) < now;
  const out = r.items_out ?? r.items;
  const extra = [r.phone, r.hotel].find((v) => hasWord(v, q));
  const sub = open
    ? `Rückgabe ${when(r.end_at, now)} · ${out < r.items ? `${out} von ${r.items} Artikeln offen` : `${r.items} Artikel`}`
    : `${fmtWeekday(r.start_at)} – ${fmtWeekday(r.end_at)} · ${r.items} Artikel`;
  return {
    key: `r${r.id}`,
    lead: <span className="sr-ico"><FileText size={18} /></span>,
    title: numTitle(r.contract_no, customerName(r), q),
    sub: <>{sub}{extra && <> · <Hi text={extra} q={q} /></>}</>,
    // wie in der Vertragsliste: „Überfällig“, sonst Teilrückgabe/Abgeschlossen/Storniert aus STATUS; offen ohne Abzeichen
    tag: over ? ['Überfällig', 'red'] : r.status === 'active' ? null : STATUS[r.status] || [r.status, 'gray'],
    quiet: !open,
    action: open ? 'Rücknehmen' : 'Öffnen', // Verb wie in der Heute-Liste der Theke
    go: open ? { contract: r.id, path: `/?vertrag=${r.id}` } : { path: `/vertraege/${r.id}` },
    alt: open ? { label: 'Verleih', icon: FileText, go: { path: `/vertraege/${r.id}` } } : null
  };
}

function reservationRow(s, q, now) {
  const extra = hasWord(s.hotel, q) ? s.hotel : null;
  return {
    key: `s${s.id}`,
    lead: <span className="sr-ico"><CalendarDays size={18} /></span>,
    title: numTitle(s.reservation_no, customerName(s), q),
    sub: <>Abholung {when(s.start_at, now)} · {s.summary || `${s.qty} Artikel`}{extra && <> · <Hi text={extra} q={q} /></>}</>,
    tag: toDate(s.start_at) < now ? ['Verspätet', 'amber'] : null,
    action: 'Ausgeben',
    go: { reservation: s.id },
    alt: { label: 'Details', icon: CalendarDays, go: { path: `/reservierungen?id=${s.id}` } }
  };
}

/** Artikel im Bestand – ausgeschiedene und verkaufte stehen leiser da */
const ART_LIVE = ['available', 'rented', 'reserved', 'service', 'defect'];

function articleRow(a, q) {
  const details = { path: `/inventar?id=${a.id}` };
  const rentable = a.status === 'rented' || a.status === 'available';
  const extra = hasWord(a.serial_no, q) ? `Serien-Nr. ${a.serial_no}` : null;
  return {
    key: `a${a.id}`,
    // graues Kategorie-Symbol wie in der Artikelliste, im Verleih und in der Rückgabe – keine Kategoriefarbe neben dem Zustand
    lead: <span className="sr-ico"><CatIcon name={a.category_name} size={18} /></span>,
    title: numTitle(a.barcode, articleLabel(a) || a.category_name, q),
    sub: <>{a.category_name}{extra && <> · <Hi text={extra} q={q} /></>}</>,
    tag: STATUS[a.status] || [a.status, 'gray'], // wie in der Artikelliste: Verfügbar, Verliehen, Service …
    quiet: !ART_LIVE.includes(a.status),
    action: a.status === 'rented' ? 'Rücknehmen' : a.status === 'available' ? 'Zum Verleih' : 'Öffnen',
    go: rentable ? { article: a } : details,
    alt: rentable ? { label: 'Details', icon: Package, go: details } : null
  };
}

const GROUPS = [
  ['customer', 'customers', 'Kunden', ['weiterer Kunde', 'weitere Kunden'], customerRow],
  ['rental', 'rentals', 'Verleihe', ['weiterer Verleih', 'weitere Verleihe'], rentalRow],
  ['reservation', 'reservations', 'Reservierungen', ['weitere Reservierung', 'weitere Reservierungen'], reservationRow],
  ['article', 'articles', 'Artikel', ['weiterer Artikel', 'weitere Artikel'], articleRow]
];

/** sichtbare Treffer je Gruppe: auf niedrigen Bildschirmen (bis 900 px Höhe) und in Strg+K weniger, damit alle Gruppen sichtbar bleiben */
export const LIMITS_TALL = { customer: 3, rental: 4, reservation: 3, article: 4 };
export const LIMITS_LOW = { customer: 3, rental: 3, reservation: 2, article: 3 };
const TALL = '(min-height: 901px)';
export function useTall() {
  const [tall, setTall] = useState(() => window.matchMedia(TALL).matches);
  useEffect(() => {
    const mq = window.matchMedia(TALL);
    const h = () => setTall(mq.matches);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, []);
  return tall;
}

/** Trefferzeilen in fester Reihenfolge; je Gruppe höchstens limits[kind], der Rest als aufklappbare Zeile „n weitere …“ */
function buildItems(res, term, limits, open, extra, opts = {}) {
  const now = new Date();
  const out = [];
  // überfällige Verträge je Kunde aus den mitgeladenen Verträgen (je Vertrag einmal)
  const overBy = {};
  const seen = new Set();
  for (const r of res.rentals || []) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    if (OPEN_RENTAL.includes(r.status) && toDate(r.end_at) < now) overBy[r.customer_id] = (overBy[r.customer_id] || 0) + 1;
  }
  const ctx = { overBy, loadBlocked: !!opts.loadBlocked };
  for (const [kind, key, group, more, row] of GROUPS) {
    const list = res[key];
    const total = list.length;
    const plus = res.capped[kind] ? '+' : '';
    const n = open[kind] ? total : Math.min(total, limits[kind]);
    for (const d of list.slice(0, n)) out.push({ kind, group, total: `${total}${plus}`, ...row(d, term, now, ctx) });
    if (total > n) {
      const rest = total - n;
      // verdeckte offene Verträge nennen – die braucht die Theke
      const openRest = kind === 'rental' ? list.slice(n).filter((r) => OPEN_RENTAL.includes(r.status)).length : 0;
      out.push({
        kind: 'more', key: `more-${kind}`, group,
        title: <><ChevronDown size={16} /><span>{rest}{plus} {more[rest === 1 && !plus ? 0 : 1]}{openRest > 0 && <span className="sr-more-n">, davon {openRest} offen</span>}</span></>,
        action: 'Anzeigen', go: { expand: kind }
      });
    }
  }
  out.push(...extra);
  if (!/^\d+$/.test(term)) {
    out.push({
      kind: 'new', key: 'new',
      lead: <span className="sr-ico sr-new"><UserPlus size={18} /></span>,
      title: <>„{term}“ als neuen Kunden anlegen</>,
      sub: 'und gleich einen Verleih starten',
      action: 'Anlegen', go: { create: term }
    });
  }
  return out;
}

const isHit = (it) => it.kind !== 'new' && it.kind !== 'more';
/** eindeutiger Kunde wie in der Kundensuche (CustomerPicker): genau einer, oder genau ein Name/eine Kundennummer passt exakt */
function sureCustomer(list, term) {
  if (list.length === 1) return list[0];
  const t = term.trim().toLowerCase();
  const exact = list.filter((c) => customerName(c).toLowerCase() === t || String(c.customer_no || '').toLowerCase() === t);
  return exact.length === 1 ? exact[0] : null;
}
const NONE = [];

/**
 * Zustand der Suche für ein Eingabefeld: Treffer (verzögert geladen), Auswahl, aufgeklappte Gruppen, Enter-Logik.
 * extra: zusätzliche Zeilen (Strg+K: Funktionen) – ohne Suchtext sind sie die ganze Liste.
 * opts.loadBlocked: gesperrte Kunden laden statt die Akte öffnen (Scanfeld der Theke; „Akte“ bleibt Nebenaktion).
 */
export function useUniSearch(term, limits, extra = NONE, { loadBlocked = false } = {}) {
  const toast = useToast();
  const dq = useDebounced(term, 150);
  const [found, setFound] = useState(null); // { q, res }
  const [sel, setSel] = useState(0);
  const [moved, setMoved] = useState(false);
  const [open, setOpen] = useState({});
  const [busy, setBusy] = useState(false);

  const take = (q, res) => {
    setFound({ q, res });
    setSel(0);
    setMoved(false);
    setOpen({});
  };
  useEffect(() => {
    if (dq.length < 2) {
      setFound(null);
      return;
    }
    let alive = true;
    searchAll(dq)
      .then((r) => alive && take(dq, r))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [dq]);

  const showing = term.length >= 2 && !!found;
  const items = useMemo(() => (showing ? buildItems(found.res, found.q, limits, open, extra, { loadBlocked }) : extra), [showing, found, limits, open, extra, loadBlocked]);
  useEffect(() => {
    if (sel >= items.length) setSel(0);
  }, [sel, items.length]);
  // weitergetippt: die alte Pfeil-Auswahl gilt nicht mehr
  useEffect(() => setMoved(false), [term]);

  const move = (d) => {
    if (!items.length) return false;
    setMoved(true);
    setSel((s) => Math.max(0, Math.min(items.length - 1, s + d)));
    return true;
  };
  const reset = () => {
    setFound(null);
    setSel(0);
    setMoved(false);
  };

  /**
   * Enter: mit ↑/↓ gewählte Zeile ausführen; sonst einen Scanner-Code zuerst als Barcode (onCode),
   * dann den ersten Treffer – wurde vor Ablauf der Wartezeit getippt, wird sofort gesucht und nur ein eindeutiger
   * Treffer (genau einer, oder ein eindeutiger Kunde) ausgeführt, sonst die Liste gezeigt. alt: zweite Aktion (Umschalt).
   * Nur Ziffern ohne passenden Barcode (fremdes Etikett, Tippfehler): nie von selbst ausführen – sonst öffnete z. B. „1234“
   * den Verleih der Kundin mit „…1234567“ im Telefon. Stattdessen Meldung + Liste; erst ein weiteres Enter (oder ↓/Enter) wählt.
   */
  /* codeChecked: der Barcode wurde schon nachgeschlagen (Scanfeld des Hauptbildschirms, Regel R4 → 404) – nicht noch
     einmal abfragen, aber wie einen Fehlgriff behandeln (reine Ziffern nie automatisch ausführen) */
  const submit = async ({ exec, onCode, alt = false, codeChecked = false }) => {
    if (busy) return;
    const pick = (it) => exec(alt && it.alt ? it.alt.go : it.go);
    if (items[sel] && (moved || term.length < 2)) return pick(items[sel]);
    if (!term) return;
    setBusy(true);
    try {
      let codeMiss = false;
      if (looksLikeCode(term)) {
        const a = codeChecked ? null : await lookupBarcode(term);
        if (a) return onCode(a);
        codeMiss = /^\d+$/.test(term); // Vertrags-/Kunden-/Reservierungsnummern (V-…, K-…, R-…) und „+43 …“ nicht
      }
      if (showing && found.q === term) {
        if (items[sel]) return pick(items[sel]);
        beep(220, 200);
        return toast.error(`Nichts gefunden für „${term}“`);
      }
      const res = await searchAll(term);
      const list = buildItems(res, term, limits, {}, extra, { loadBlocked });
      take(term, res);
      const hits = list.filter(isHit);
      if (codeMiss && hits.length) {
        beep(220, 200);
        return toast.warn(`Kein Artikel mit Barcode „${term}“${term.length >= 2 ? ' – Treffer in der Liste, Enter wählt' : ''}`);
      }
      if (hits.length === 1) return pick(hits[0]);
      // schnell getippt + Enter: ein eindeutiger Kunde gilt wie bei gezeigter Liste (Kunden stehen oben) –
      // „Huber“ + Enter startet den Verleih, egal ob die Treffer schon da waren; sonst Liste zeigen
      const one = sureCustomer(res.customers || [], term);
      const oneRow = one && list.find((it) => it.key === `c${one.id}`);
      if (oneRow) return pick(oneRow);
      if (!hits.length) {
        beep(220, 200);
        if (!list.length) toast.error(`Nichts gefunden für „${term}“`);
      }
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return { items, showing, sel, setSel, moved, move, reset, submit, expand: (k) => setOpen((o) => ({ ...o, [k]: true })) };
}

function UniRow({ it, sel, onHover, exec }) {
  const Alt = it.alt?.icon;
  return (
    <div
      className={`sr-item k-${it.kind} ${sel ? 'sel' : ''} ${it.quiet ? 'quiet' : ''}`}
      role="option"
      aria-selected={sel}
      onMouseEnter={onHover}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => exec(it.go)}
    >
      {it.lead}
      <span className="sr-main">
        <b>{it.title}</b>
        {it.sub && <span>{it.sub}</span>}
      </span>
      {it.tag && <Badge color={it.tag[1]} dot={it.tag[2] !== false}>{it.tag[0]}</Badge>}
      {it.side}
      {it.alt && (
        <button type="button" tabIndex={-1} className="sr-alt" title={`${it.alt.label} (Umschalt + Enter)`} onClick={(e) => { e.stopPropagation(); exec(it.alt.go); }}>
          <Alt size={15} /> {it.alt.label}
        </button>
      )}
      <span className="sr-go"><span className="sr-act">{it.action}<CornerDownLeft size={14} /></span></span>
    </div>
  );
}

/** Treffer nach Gruppen (innen scrollbar) und darunter fest: „… als neuen Kunden anlegen“ + Tastenfuß */
export function UniResults({ items, sel, setSel, exec, follow, term, done = true }) {
  const listRef = useRef(null);
  useEffect(() => {
    if (follow) listRef.current?.querySelector('.sr-item.sel')?.scrollIntoView({ block: 'nearest' });
  }, [sel, follow]);

  const rows = [];
  let last = null;
  items.forEach((it, i) => {
    if (it.kind === 'new') return;
    if (it.group !== last) {
      last = it.group;
      rows.push(
        <div key={`g-${it.group}`} className="sr-group">
          <span>{it.group}</span>
          {it.total && <span className="n">{it.total}</span>}
        </div>
      );
    }
    rows.push(<UniRow key={it.key} it={it} sel={i === sel} onHover={() => setSel(i)} exec={exec} />);
  });
  const ni = items.findIndex((it) => it.kind === 'new');

  return (
    <>
      <div className="sr-list scroll-fade" ref={listRef}>
        {rows}
        {done && term.length >= 2 && !items.some(isHit) && (
          <div className="sr-none">
            <b>Keine Treffer für „{term}“</b>
            <span>{ni >= 0 ? 'Name, Telefon, Verleih- oder Reservierungsnummer – oder unten als neuen Kunden anlegen.' : 'Barcode prüfen oder anders suchen.'}</span>
          </div>
        )}
      </div>
      <div className="sr-foot">
        {ni >= 0 && <UniRow it={items[ni]} sel={ni === sel} onHover={() => setSel(ni)} exec={exec} />}
        <div className="sr-keys">
          <span><Kbd>↑↓</Kbd> wählen</span>
          <span><Kbd>Enter</Kbd> ausführen</span>
          <span>Barcode + <Kbd>Enter</Kbd> = Rückgabe</span>
          <span><Kbd>Esc</Kbd> schließen</span>
        </div>
      </div>
    </>
  );
}
