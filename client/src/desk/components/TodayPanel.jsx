/**
 * Leerzustand „Heute an der Theke“ (SPEC §9, DESIGN §2.16): statt des Rasters eine ruhige Liste role=list „Heute“ –
 * In Arbeit (geparkte Entwürfe, „Fortsetzen“) → Abholungen („Ausgeben“) → Rückgaben (Überfällige zuerst, „Rücknahme“).
 * Kopfleiste mit Filter und „Jetzt frei“ (Availability – aus der früheren Startseite CounterHome übernommen, DESIGN K12).
 * ↓ aus dem leeren Scanfeld springt auf die Knöpfe dieser Liste (intoRows/rowKeys aus TodayRow – Klasse td-act).
 */
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, PackageCheck, Undo2, ScanBarcode, Check } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { useDrafts } from '../../lib/drafts.js';
import { fmtMoney, fmtTime, customerName } from '../../lib/format.js';
import { toDate, isoDay, shortDay, since, useNow } from '../../lib/when.js';
import { Segmented, Popover } from '../../components/ui.jsx';
import { rowKeys } from '../../components/TodayRow.jsx';
import { pendingSummaryText } from '../contracts.js';
import NoteBand from './NoteBand.jsx';

const OPEN_RES = ['open', 'confirmed'];

/**
 * Einträge der Heute-Liste (rein): drafts (useDrafts), resv (/reservations bis morgen), open (/rentals?filter=open).
 * Ergebnis [{ key, type: 'draft'|'pickup'|'return', late, at, … }] in SPEC-Reihenfolge. Entwürfe mit offenem Geld aus
 * Rückgaben (§7.2) tragen owed = „Rückgabe offen: € x · Kaution € y“.
 */
export function todayEntries({ drafts = [], resv = [], open = [], now = new Date() }) {
  const today = isoDay(now);
  const out = [];
  for (const d of drafts) {
    out.push({ key: `d${d.id}`, type: 'draft', at: new Date(d.at), name: d.name, ref: d.reservation_no || '', what: `${d.items} Artikel`, persons: d.persons, id: d.id, owed: pendingSummaryText(d.pending) });
  }
  const picks = [];
  for (const r of resv) {
    if (r.start_at.slice(0, 10) > today || !OPEN_RES.includes(r.status)) continue;
    const at = toDate(r.start_at);
    picks.push({ key: `s${r.id}`, type: 'pickup', late: at < now, at, name: customerName(r), ref: r.reservation_no, what: r.summary || `${r.qty} Artikel`, phone: r.phone, id: r.id, prepaid: r.prepaid });
  }
  picks.sort((a, b) => b.late - a.late || a.at - b.at);
  const rets = [];
  for (const r of open) {
    if (r.end_at.slice(0, 10) > today) continue;
    const at = toDate(r.end_at);
    const bal = Math.round((r.total - r.paid) * 100) / 100;
    rets.push({ key: `r${r.id}`, type: 'return', late: at < now, at, name: customerName(r), ref: r.contract_no, what: r.items_out < r.items ? `${r.items_out} von ${r.items} Geräten offen` : `${r.items_out} ${r.items_out === 1 ? 'Gerät' : 'Geräte'} offen`, phone: r.phone, id: r.id, open: bal });
  }
  rets.sort((a, b) => b.late - a.late || a.at - b.at || a.ref.localeCompare(b.ref));
  return [...out, ...picks, ...rets];
}

export default function TodayPanel({ onResume, onPickup, onReturn, onWithoutBarcode, backTo, note, onNoteClose }) {
  const now = useNow();
  const [filter, setFilter] = useState('all');
  const { list: allDrafts, active } = useDrafts();
  const drafts = allDrafts.filter((x) => x.id !== active);
  const tomorrow = isoDay(new Date(now.getTime() + 86400000));
  const { data: resv } = useApi('/reservations', { to: tomorrow }, ['reservations']);
  const { data: open } = useApi('/rentals', { filter: 'open', limit: 1000 }, ['rentals', 'payments']);
  const { data: dash } = useApi('/dashboard', null, ['rentals', 'reservations', 'articles']);
  const rows = todayEntries({ drafts, resv: resv || [], open: open || [], now });
  const n = {
    all: rows.length,
    draft: rows.filter((r) => r.type === 'draft').length,
    pickup: rows.filter((r) => r.type === 'pickup').length,
    return: rows.filter((r) => r.type === 'return').length,
    late: rows.filter((r) => r.type === 'return' && r.late).length
  };
  const view = n.all ? filter : 'all';
  const shown = rows.filter((r) => view === 'all' || (view === 'late' ? r.type === 'return' && r.late : r.type === view));
  const loaded = !!resv && !!open;
  const lateLabel = n.late ? 'red' : '';

  return (
    <div className="dk-gridcard dk-card dk-today">
      <div className="dk-gbar">
        <span className="dk-gbar-t">Heute an der Theke</span>
        <span className="dk-gbar-m">{shortDay(now)}</span>
        <div className="dk-seg-s">
          <Segmented value={view} onChange={setFilter} items={[
            ['all', 'Alle', n.all],
            ['draft', 'In Arbeit', n.draft],
            ['pickup', 'Abholungen', n.pickup],
            ['return', 'Rückgaben', n.return],
            ['late', 'Überfällig', n.late, lateLabel]
          ]} />
        </div>
        <Availability cats={dash?.utilization} resv={resv} tomorrow={tomorrow} onPick={onWithoutBarcode} />
      </div>
      <div className="dk-gwrap scroll-fade fade-b">
        <p className="dk-today-lead"><ScanBarcode size={16} aria-hidden="true" /> Kundenkarte, Artikel oder Verleih scannen – oder Nachnamen tippen</p>
        <div className="dk-today-list" role="list" aria-label="Heute" onKeyDown={(e) => rowKeys(e, backTo)}>
          {/* Spaltenkopf nur zum Lesen (kein listitem, für Vorlesehilfen ausgeblendet) */}
          <div className="dk-thead" aria-hidden="true">
            <span>Status</span>
            <span>Zeit</span>
            <span>Kunde</span>
            <span>Vorgang</span>
            <span>Geräte / Positionen</span>
            <span className="dk-tp">Personen</span>
            <span className="dk-tph">Telefon</span>
            <span className="dk-to">Offen</span>
            <span />
          </div>
          {shown.map((r) => <TodayItem key={r.key} r={r} now={now} onResume={onResume} onPickup={onPickup} onReturn={onReturn} />)}
          {loaded && !shown.length && (
            <div className="dk-today-empty" role="listitem">
              <span className="td-ok"><Check size={18} strokeWidth={2.4} aria-hidden="true" /></span>
              <span><b>{n.all ? 'Nichts in dieser Ansicht' : 'Heute ist nichts mehr offen'}</b> Neue Abholungen und fällige Rückgaben erscheinen hier von selbst.</span>
            </div>
          )}
        </div>
      </div>
      <NoteBand note={note} onClose={onNoteClose} />
    </div>
  );
}

function TodayItem({ r, now, onResume, onPickup, onReturn }) {
  const pill = r.type === 'draft' ? ['In Arbeit', 'draft'] : r.type === 'pickup' ? (r.late ? ['verspätet', 'late'] : ['Abholung', 'pick']) : r.late ? ['Überfällig', 'overdue'] : ['Rückgabe', 'due'];
  const act = r.type === 'draft' ? ['Fortsetzen', ArrowRight, () => onResume(r.id)] : r.type === 'pickup' ? ['Ausgeben', PackageCheck, () => onPickup(r.id)] : ['Rücknahme', Undo2, () => onReturn(r.id)];
  const [label, Icon, go] = act;
  const day = isoDay(r.at) !== isoDay(now);
  const time = r.type === 'draft' ? fmtTime(r.at) : `${day ? `${shortDay(r.at)} ` : ''}${fmtTime(r.at)}`;
  const ini = (r.name || '?').trim().charAt(0).toUpperCase();
  // Spalte „Offen“: Saldo der Rückgabe, Anzahlung der Abholung, beim Entwurf das offene Geld aus Rückgaben (§7.2) – sonst „—“
  const owed = r.open > 0.009 ? `${fmtMoney(r.open)} offen` : r.type === 'pickup' && r.prepaid > 0 ? `${fmtMoney(r.prepaid)} angez.` : '';
  return (
    <div className="dk-trow" role="listitem" data-type={r.type} data-owed={r.owed ? '' : undefined} onClick={go} title={r.late && r.type === 'return' ? `überfällig seit ${since(r.at, now)}` : r.owed || undefined}>
      <span className="dk-tst"><span className="dk-st" data-st={pill[1]}>{pill[0]}</span></span>
      <span className="dk-tt">{time}</span>
      <span className="dk-tc"><span className="dk-ini">{ini}</span><b className="dk-ell">{r.name || '–'}</b></span>
      <span className="dk-tv">{r.ref || '–'}</span>
      <span className="dk-tw dk-ell">{r.what}</span>
      <span className="dk-tp">{r.type === 'draft' && r.persons > 1 ? `${r.persons} Personen` : ''}</span>
      <span className="dk-tph dk-ell">{r.phone || ''}</span>
      {r.owed ? <span className="dk-to dk-to-warn">{r.owed}</span> : <span className="dk-to">{owed || <span className="dk-none">—</span>}</span>}
      <span className="dk-ta">
        <button type="button" className="td-act dk-ab" onClick={(e) => { e.stopPropagation(); go(); }} aria-label={label} title={`${label}${r.ref ? ` – ${r.ref}` : ''}`}><Icon size={15} aria-hidden="true" /> {label}</button>
      </span>
    </div>
  );
}

/* =====================================================================
   „Jetzt frei“: genau eine Zeile, so viele Kategorien wie passen, der Rest unter „+n weitere“
   (unverändert aus der früheren Startseite CounterHome übernommen)
   ===================================================================== */

/** Kategorien aus dem Kurzinhalt einer Reservierung („Ski Standard ×1, Skischuhe ×2“) */
const summaryCats = (summary) => String(summary || '').split(', ').map((x) => x.replace(/ ×\d+$/, '').trim()).filter(Boolean);

/** knapp: höchstens 2 frei oder höchstens ein Viertel; ausgebucht: nichts frei */
const tone = (c) => (!c.available ? 'none' : c.available <= 2 || c.available / c.total <= 0.25 ? 'low' : '');

function AvChip({ c, onPick, as }) {
  const t = tone(c);
  const inner = (
    <>
      <span className="av-n">{c.name}</span>
      <span className="av-v"><b>{c.available}</b>/{c.total}</span>
    </>
  );
  if (as === 'span') return <span className={`av-chip ${t}`}>{inner}</span>;
  return (
    <button
      type="button"
      className={`av-chip ${t} ${c.need ? 'need' : ''}`}
      disabled={!c.available}
      onClick={() => onPick?.(c.id)}
      title={`${c.name}: ${c.available} von ${c.total} frei${c.need ? ' · für Abholungen heute/morgen gebraucht' : ''}${c.available ? ' – Klick: Artikel ohne Barcode wählen' : ' – ausgebucht'}`}
    >
      {inner}
    </button>
  );
}

export function Availability({ cats, resv, tomorrow, onPick }) {
  // Reihenfolge: erst was die offenen Abholungen (bis morgen) brauchen, dann das Knappste, dann wie in den Stammdaten
  const list = useMemo(() => {
    const need = new Set();
    for (const r of resv || []) {
      if (r.start_at.slice(0, 10) > tomorrow || !OPEN_RES.includes(r.status)) continue;
      for (const n of summaryCats(r.summary)) need.add(n);
    }
    return (cats || [])
      .map((c, i) => ({ ...c, i, need: need.has(c.name) }))
      .filter((c) => c.total > 0)
      .sort((a, b) => b.need - a.need || a.available / a.total - b.available / b.total || a.i - b.i);
  }, [cats, resv, tomorrow]);

  const rowRef = useRef(null);
  const measRef = useRef(null);
  const [fit, setFit] = useState(Infinity);
  const [more, setMore] = useState(false);

  // so viele Chips zeigen, wie in die Zeile passen (gemessen an einer unsichtbaren Kopie); der Rest kommt unter „+n weitere“
  useLayoutEffect(() => {
    const row = rowRef.current;
    const meas = measRef.current;
    if (!row || !meas) return;
    const calc = () => {
      const kids = [...meas.children];
      if (kids.length < 3) return;
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
      const cs = getComputedStyle(row);
      const width = row.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const label = kids[0].offsetWidth + gap;
      const chips = kids.slice(1, -1).map((k) => k.offsetWidth);
      const moreW = kids.at(-1).offsetWidth + gap;
      const all = chips.reduce((t, w) => t + w + gap, 0) - gap;
      let n = chips.length;
      if (label + all > width) {
        let used = label + moreW;
        n = 0;
        for (const w of chips) {
          if (used + w > width) break;
          used += w + gap;
          n++;
        }
      }
      setFit(n);
    };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(row);
    return () => ro.disconnect();
  }, [list]);

  if (!list.length) return null;
  const shown = list.slice(0, fit);
  const rest = list.length - shown.length;
  const anyNeed = list.some((c) => c.need);
  const order = `Frei / gesamt je Kategorie${anyNeed ? ' · umrandet = für Abholungen heute/morgen gebraucht (stehen vorne)' : ''}, dann das Knappste zuerst · Klick: Artikel ohne Barcode wählen`;
  return (
    <div className="td-avail" ref={rowRef}>
      <span className="td-avail-l" title={order}>Jetzt frei</span>
      {shown.map((c) => <AvChip key={c.id} c={c} onPick={onPick} />)}
      {rest > 0 && (
        <div className="pop-anchor">
          <button type="button" className="av-chip av-more" aria-expanded={more} onClick={() => setMore(!more)} title="Alle Kategorien – frei / gesamt">
            +{rest} weitere
          </button>
          <Popover open={more} onClose={() => setMore(false)} align="right" className="av-pop" width={520}>
            <div className="pop-sub">Jetzt frei · alle Kategorien{anyNeed && <> · <i className="av-key" />für Abholungen heute/morgen</>}</div>
            <div className="av-grid">
              {list.map((c) => <AvChip key={c.id} c={c} onPick={(id) => { setMore(false); onPick?.(id); }} />)}
            </div>
          </Popover>
        </div>
      )}
      {/* unsichtbare Kopie zum Messen: Beschriftung, alle Chips, „+n weitere“ */}
      <div className="td-avail-meas" aria-hidden="true">
        <div ref={measRef}>
          <span className="td-avail-l">Jetzt frei</span>
          {list.map((c) => <AvChip key={c.id} c={c} as="span" />)}
          <span className="av-chip av-more">+{list.length} weitere</span>
        </div>
      </div>
    </div>
  );
}
