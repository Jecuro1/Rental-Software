import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, UserPlus, CalendarPlus, PackageSearch, Check, Undo2, PackageCheck, ArrowRight } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useApi } from '../lib/hooks.js';
import { useDrafts } from '../lib/drafts.js';
import { fmtTime, customerName } from '../lib/format.js';
import { toDate, isoDay, shortDay, since, until, useNow } from '../lib/when.js';
import { Kbd, Segmented, useToast } from './ui.jsx';
import { useUniSearch, UniResults, useTall, LIMITS_TALL, LIMITS_LOW } from './UniSearch.jsx';
import TodayRow, { intoRows, rowKeys } from './TodayRow.jsx';

const OPEN_RES = ['open', 'confirmed'];

function greeting(h) {
  if (h < 11) return 'Guten Morgen';
  if (h < 17) return 'Guten Tag';
  return 'Guten Abend';
}

/**
 * Startzustand der Theke: ein großes Feld für alles (Scanner oder Tastatur) und darunter EINE Liste „Heute“ –
 * Verleihe in Arbeit, Abholungen, Rückgaben, Überfälliges. Tippen zeigt sofort gruppierte Treffer an derselben Stelle
 * (gemeinsame Suche mit Strg+K: components/UniSearch.jsx).
 */
export default function CounterHome({ onCustomer, onReservation, onArticle, onNewCustomer, onWithoutBarcode, onResume, inputRef }) {
  const nav = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const ownRef = useRef(null);
  const ref = inputRef || ownRef;
  const [q, setQ] = useState('');
  const term = q.trim();
  const tall = useTall();
  const s = useUniSearch(term, tall ? LIMITS_TALL : LIMITS_LOW);
  const { data: dash } = useApi('/dashboard', null, ['rentals', 'reservations', 'articles']);

  const clear = () => {
    setQ('');
    s.reset();
  };

  /** Aktion einer Trefferzeile auf der Theke ausführen */
  const exec = async (go) => {
    if (!go) return;
    if (go.expand) return s.expand(go.expand);
    clear();
    if (go.path) return nav(go.path);
    if (go.customer) return onCustomer(go.customer);
    if (go.reservation) return onReservation(go.reservation);
    if (go.create != null) return onNewCustomer(go.create);
    if (go.article) {
      try {
        return onArticle(await api.get(`/articles/barcode/${encodeURIComponent(go.article.barcode)}`), false);
      } catch (e) {
        return toast.error(e);
      }
    }
  };

  /** Enter: Scanner-Code zuerst als Barcode (verliehen → Rückgabe mit sofort zurückgebuchtem Artikel), sonst Treffer */
  const submit = (alt) =>
    s.submit({
      exec,
      alt,
      onCode: (a) => {
        clear();
        onArticle(a, true);
      }
    });

  const onKey = (e) => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && s.move(e.key === 'ArrowDown' ? 1 : -1)) e.preventDefault();
    else if (e.key === 'Enter' && e.shiftKey) {
      e.preventDefault();
      submit(true);
    } else if (e.key === 'Escape' && q) {
      e.preventDefault();
      clear();
    }
  };

  /* ---------- Kopf ---------- */
  const now = useNow();
  const kpi = dash?.kpi;
  const dateLine = now.toLocaleDateString('de-AT', { weekday: 'long', day: 'numeric', month: 'long' });
  const first = String(user?.display_name || '').split(' ')[0];

  return (
    <div className="home">
      <div className="home-hero with-peaks">
        <div className="home-date">{dateLine}{kpi ? <> · <span>{kpi.items_out} Artikel unterwegs</span> · <span>{kpi.open_rentals} offene Verträge</span></> : null}</div>
        <h1 className="home-title">{greeting(now.getHours())}{first ? `, ${first}` : ''}</h1>

        <form className={`uni ${s.showing ? 'open' : ''}`} onSubmit={(e) => { e.preventDefault(); submit(false); }} role="search">
          <Search size={24} strokeWidth={2} className="uni-ico" />
          <input
            ref={ref}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => intoRows(e) || onKey(e)}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            placeholder="Scannen oder suchen – Kunde, Artikel, Vertrag, Reservierung"
            aria-label="Scannen oder suchen"
          />
          {q ? <button type="button" className="uni-clear" onClick={clear} title="Leeren (Esc)">Leeren</button> : <Kbd>Enter</Kbd>}
        </form>

        {!s.showing && (
          <div className="quick">
            <button type="button" className="quick-btn" onClick={() => onNewCustomer('')}><UserPlus size={17} /> Neuer Kunde</button>
            <button type="button" className="quick-btn" onClick={() => nav('/reservierungen?neu=1')}><CalendarPlus size={17} /> Reservierung anlegen</button>
            <button type="button" className="quick-btn" onClick={onWithoutBarcode} title="Artikel ohne Barcode aus der Liste wählen (F11)"><PackageSearch size={17} /> Artikel ohne Barcode <Kbd>F11</Kbd></button>
          </div>
        )}
      </div>

      {s.showing ? (
        <div className="results" role="listbox" aria-label="Treffer">
          <UniResults items={s.items} sel={s.sel} setSel={s.setSel} exec={exec} follow={s.moved} term={term} />
        </div>
      ) : (
        <TodayList now={now} dash={dash} onReservation={onReservation} onResume={onResume} backTo={() => ref.current?.focus()} />
      )}
    </div>
  );
}

/* =====================================================================
   „Heute“: eine verankerte Liste – In Arbeit, Abholungen, Rückgaben, Überfälliges; Morgen leise am Ende
   ===================================================================== */

function TodayList({ now, dash, onReservation, onResume, backTo }) {
  const nav = useNavigate();
  const [filter, setFilter] = useState('all');
  const { list: drafts } = useDrafts();
  const today = isoDay(now);
  const tomorrow = isoDay(new Date(now.getTime() + 86400000));
  // Abholungen über /reservations (mit Kurzinhalt „Ski Standard ×1“), Rückgaben aus dem Dashboard
  const { data: resv } = useApi('/reservations', { to: tomorrow }, ['reservations']);

  const rows = [];
  for (const r of dash?.dueList || []) {
    const at = toDate(r.end_at);
    const late = at < now;
    const n = r.items_out;
    rows.push({
      key: `r${r.id}`, type: 'return', late, at, tone: late ? 'danger' : '',
      name: customerName(r),
      when: r.end_at.slice(0, 10) !== today ? shortDay(at) : late ? 'überfällig' : 'heute',
      kind: late ? `Rückgabe überfällig ${since(at, now)}` : `Rückgabe ${until(at, now)}`,
      detail: `${r.contract_no} · ${n} Artikel ${late ? 'offen' : ''}`.trim(),
      phone: r.phone, hotel: r.hotel,
      action: 'Rücknehmen', icon: Undo2,
      go: () => nav(`/rueckgabe?vertrag=${r.id}`)
    });
  }
  for (const r of resv || []) {
    const day = r.start_at.slice(0, 10);
    if (day > tomorrow || !OPEN_RES.includes(r.status)) continue;
    const at = toDate(r.start_at);
    const late = at < now;
    const soon = day === tomorrow;
    rows.push({
      key: `s${r.id}`, type: 'pickup', late, soon, at, tone: late ? 'warn' : '',
      name: customerName(r),
      when: soon ? 'morgen' : day !== today ? shortDay(at) : late ? 'verspätet' : 'heute',
      kind: soon ? 'Abholung morgen' : late ? `Abholung verspätet ${since(at, now)}` : `Abholung ${until(at, now)}`,
      detail: `${r.reservation_no} · ${r.summary || `${r.qty} Artikel`}`,
      phone: r.phone, hotel: r.hotel,
      action: 'Ausgeben', icon: PackageCheck,
      go: () => onReservation(r.id)
    });
  }
  // dringend zuerst: überfällige Rückgaben, verspätete Abholungen, dann der Tag nach Uhrzeit
  const rank = (e) => (e.late ? (e.type === 'return' ? 0 : 1) : 2);
  // bei gleicher Uhrzeit nach Vertrags-/Reservierungsnummer – wie in der Rückgabe
  rows.sort((a, b) => rank(a) - rank(b) || a.at - b.at || a.detail.localeCompare(b.detail));

  const todays = rows.filter((e) => !e.soon);
  const later = rows.filter((e) => e.soon);
  const counts = {
    all: todays.length,
    pickup: todays.filter((e) => e.type === 'pickup').length,
    return: todays.filter((e) => e.type === 'return').length,
    late: todays.filter((e) => e.type === 'return' && e.late).length
  };
  const shown = todays.filter((e) => filter === 'all' || (filter === 'late' ? e.type === 'return' && e.late : e.type === filter));
  const showLater = later.length > 0 && (filter === 'all' || filter === 'pickup');
  const loaded = !!dash && !!resv;

  return (
    <section className="today surface">
      <header className="td-head">
        <h2>Heute <span>· {counts.all ? `${counts.all} ${counts.all === 1 ? 'Vorgang' : 'Vorgänge'} offen` : loaded ? 'alles erledigt' : '…'}</span></h2>
        {counts.all > 0 && (
          <Segmented value={filter} onChange={setFilter} items={[
            ['all', 'Alle', counts.all],
            ['pickup', 'Abholungen', counts.pickup],
            ['return', 'Rückgaben', counts.return],
            ['late', 'Überfällig', counts.late, 'red']
          ]} />
        )}
        <Availability cats={dash?.utilization} />
      </header>

      <div className="td-body scroll-fade" onKeyDown={(e) => rowKeys(e, backTo)}>
        {drafts.map((d) => (
          <TodayRow
            key={`d${d.id}`}
            tone="draft"
            time={fmtTime(new Date(d.at))}
            when="in Arbeit"
            name={d.name}
            kind="Verleih in Arbeit"
            detail={[`${d.items} Artikel`, d.persons > 1 && `${d.persons} Personen`, d.reservation_no].filter(Boolean).join(' · ')}
            action="Fortsetzen" icon={ArrowRight}
            go={() => onResume(d.id)}
          />
        ))}
        {shown.map((e) => <TodayRow key={e.key} {...e} time={fmtTime(e.at)} />)}
        {loaded && !shown.length && (
          <div className="td-empty">
            <span className="td-ok"><Check size={18} strokeWidth={2.4} /></span>
            <span><b>{counts.all ? 'Nichts in dieser Ansicht' : 'Heute ist nichts mehr offen'}</b>Neue Abholungen und fällige Rückgaben erscheinen hier von selbst.</span>
          </div>
        )}
        {showLater && (
          <>
            <div className="td-sub">Morgen <span>· {later.length} {later.length === 1 ? 'Abholung' : 'Abholungen'}</span></div>
            {later.map((e) => <TodayRow key={e.key} {...e} time={fmtTime(e.at)} quiet />)}
          </>
        )}
      </div>
    </section>
  );
}

/** „Jetzt frei“: eine leise Zeile – die gefragtesten Kategorien (meist verliehen), frei/gesamt */
function Availability({ cats }) {
  const top = (cats || [])
    .map((c, i) => ({ ...c, i }))
    .filter((c) => c.total > 0)
    .sort((a, b) => b.rented - a.rented || a.i - b.i)
    .slice(0, 5)
    .sort((a, b) => a.i - b.i);
  if (!top.length) return null;
  return (
    <div className="td-avail" title="Jetzt frei / gesamt">
      <span className="td-avail-l">Jetzt frei</span>
      {top.map((c) => (
        <span key={c.id} className={`td-av ${!c.available ? 'none' : c.available / c.total <= 0.25 ? 'low' : ''}`}>
          {c.name} <b>{c.available}</b>/{c.total}
        </span>
      ))}
    </div>
  );
}
