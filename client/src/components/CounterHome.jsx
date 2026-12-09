import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, UserPlus, CalendarPlus, PackageSearch, Check, PackageCheck, ArrowRight } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { useDrafts } from '../lib/drafts.js';
import { fmtTime, customerName } from '../lib/format.js';
import { toDate, isoDay, dayWord, since, until, useNow } from '../lib/when.js';
import { Kbd, Segmented, useToast } from './ui.jsx';
import { useUniSearch, UniResults, useTall, LIMITS_TALL, LIMITS_LOW } from './UniSearch.jsx';
import TodayRow, { intoRows, rowKeys, openRow } from './TodayRow.jsx';
// „Jetzt frei“ liegt beim Hauptbildschirm (desk/components/TodayPanel.jsx) – hier nur mitbenutzt
import { Availability } from '../desk/components/TodayPanel.jsx';

const OPEN_RES = ['open', 'confirmed'];

/**
 * Startzustand der Theke: oben EINE Zeile – großes Feld für alles (Scanner oder Tastatur) und daneben die Schnellaktionen –,
 * darunter die Liste „Heute“ mit allem, was offen ist: Verleihe in Arbeit, Abholungen, Rückgaben, Überfälliges, dazu „Jetzt frei“.
 * Tippen zeigt sofort gruppierte Treffer unter der Feldzeile (gemeinsame Suche mit Strg+K: components/UniSearch.jsx).
 * onWithoutBarcode(catId) öffnet „Ohne Barcode“, optional gleich mit einer Kategorie (Klick auf „Jetzt frei“).
 */
export default function CounterHome({ onCustomer, onReservation, onArticle, onNewCustomer, onWithoutBarcode, onResume, inputRef }) {
  const nav = useNavigate();
  const toast = useToast();
  const ownRef = useRef(null);
  const ref = inputRef || ownRef;
  const [q, setQ] = useState('');
  const term = q.trim();
  const tall = useTall();
  const s = useUniSearch(term, tall ? LIMITS_TALL : LIMITS_LOW);
  // Dashboard nur noch für Kennzahlen (Datumszeile) und Auslastung („Jetzt frei“) – die Rückgaben lädt TodayList selbst
  const { data: dash } = useApi('/dashboard', null, ['rentals', 'reservations', 'articles']);

  // solange die Startseite steht: kleines Suchfeld oben ausblenden (das große Feld macht dasselbe, Strg+K bleibt)
  useEffect(() => {
    document.documentElement.dataset.home = '1';
    return () => {
      delete document.documentElement.dataset.home;
    };
  }, []);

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

  const now = useNow();

  return (
    <div className="home start">
      <h1 className="sr-only">Theke</h1>
      <div className="home-bar">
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

        {/* Schnellaktionen in derselben Zeile – bleiben auch beim Tippen stehen, damit das Feld nicht springt */}
        <div className="quick">
          <button type="button" className="quick-btn" onClick={() => onNewCustomer('')} title="Neuen Kunden anlegen"><UserPlus size={18} /> Neuer Kunde</button>
          <button type="button" className="quick-btn" onClick={() => nav('/reservierungen?neu=1')} title="Reservierung anlegen">
            <CalendarPlus size={18} /> <span className="t-long">Reservierung anlegen</span><span className="t-short">Reservierung</span>
          </button>
          <button type="button" className="quick-btn" onClick={() => onWithoutBarcode('')} title="Artikel ohne Barcode aus der Liste wählen (F11)">
            <PackageSearch size={18} /> <span className="t-long">Artikel ohne Barcode</span><span className="t-short">Ohne Barcode</span> <Kbd>F11</Kbd>
          </button>
        </div>
      </div>

      {s.showing ? (
        <div className="results" role="listbox" aria-label="Treffer">
          <UniResults items={s.items} sel={s.sel} setSel={s.setSel} exec={exec} follow={s.moved} term={term} />
        </div>
      ) : (
        <TodayList now={now} dash={dash} onReservation={onReservation} onResume={onResume} onWithoutBarcode={onWithoutBarcode} backTo={() => ref.current?.focus()} />
      )}
    </div>
  );
}

/* =====================================================================
   „Heute“: eine verankerte Liste – In Arbeit, Abholungen, Rückgaben, Überfälliges; Morgen leise am Ende
   ===================================================================== */

function TodayList({ now, dash, onReservation, onResume, onWithoutBarcode, backTo }) {
  const nav = useNavigate();
  const [filter, setFilter] = useState('all');
  const { list: drafts } = useDrafts();
  const today = isoDay(now);
  const tomorrow = isoDay(new Date(now.getTime() + 86400000));
  // Abholungen über /reservations (mit Kurzinhalt „Ski Standard ×1“); Rückgaben über dieselbe Abfrage wie die Rückgabe –
  // vollständig (die Dashboard-Liste endet nach 30 Verträgen) und mit Betrag; „payments“: Kassieren an einer anderen Kasse
  const { data: resv } = useApi('/reservations', { to: tomorrow }, ['reservations']);
  const { data: open } = useApi('/rentals', { filter: 'open', limit: 1000 }, ['rentals', 'payments']);

  const rows = [];
  for (const r of open || []) {
    if (r.end_at.slice(0, 10) > today) continue;
    const at = toDate(r.end_at);
    // gleiche Zeile wie in der Rückgabe („x von y Artikeln offen“, „€ … offen“)
    rows.push({ ...openRow(r, now), key: `r${r.id}`, type: 'return', late: at < now, at, go: () => nav(`/rueckgabe?vertrag=${r.id}`) });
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
      // „morgen“ steht schon als Zwischenüberschrift, „heute“ versteht sich
      when: !soon && day !== today ? dayWord(at, now) : '',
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
  // ohne offene Vorgänge gibt es keine Filter – dann gilt immer „Alle“
  const view = counts.all ? filter : 'all';
  const shown = todays.filter((e) => view === 'all' || (view === 'late' ? e.type === 'return' && e.late : e.type === view));
  // Verleihe in Arbeit sind keine Server-Vorgänge: eigene Zahl im Kopf, Zeilen nur unter „Alle“
  const nDraft = drafts.length;
  const showDrafts = view === 'all' && nDraft > 0;
  const showLater = later.length > 0 && (view === 'all' || view === 'pickup');
  const loaded = !!dash && !!resv && !!open;
  // die Zahl offener Vorgänge steht schon im Segment „Alle“ – im Titel nur, was kein Segment zählt (Entwürfe) oder der Leerzustand
  const status = nDraft ? `${nDraft} in Arbeit` : counts.all ? '' : loaded ? 'alles erledigt' : '…';
  const kpi = dash?.kpi;
  const dateLine = now.toLocaleDateString('de-AT', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <section className="today surface">
      <header className="td-head">
        <h2>Heute{status && <span> · {status}</span>}</h2>
        {counts.all > 0 && (
          <Segmented value={view} onChange={setFilter} items={[
            ['all', 'Alle', counts.all],
            ['pickup', 'Abholungen', counts.pickup],
            ['return', 'Rückgaben', counts.return],
            ['late', 'Überfällig', counts.late, 'red']
          ]} />
        )}
        <span className="td-date" title={kpi ? `${dateLine} · ${kpi.items_out} Artikel unterwegs · ${kpi.open_rentals} offene Verträge` : dateLine}>
          <b>{dateLine}</b>
          {kpi ? <> · {kpi.items_out} Artikel unterwegs · {kpi.open_rentals} offene Verträge</> : null}
        </span>
      </header>
      <Availability cats={dash?.utilization} resv={resv} tomorrow={tomorrow} onPick={onWithoutBarcode} />

      <div className="td-body scroll-fade" onKeyDown={(e) => rowKeys(e, backTo)}>
        {showDrafts && drafts.map((d) => (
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
        {loaded && !shown.length && !showDrafts && (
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
