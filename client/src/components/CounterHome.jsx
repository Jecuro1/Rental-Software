import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, UserPlus, CalendarPlus, PackageSearch, FileText, CalendarDays, Check, CornerDownLeft } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { useApi, useDebounced } from '../lib/hooks.js';
import { fmtTime, fmtWeekday, customerName, articleLabel, STATUS } from '../lib/format.js';
import { Avatar, Kbd, beep, useToast } from './ui.jsx';

const toDate = (s) => new Date(String(s).replace(' ', 'T'));
const isoDay = (d) => d.toLocaleDateString('sv-SE');
const OPEN_RENTAL = ['active', 'partial'];

function greeting(h) {
  if (h < 11) return 'Guten Morgen';
  if (h < 17) return 'Guten Tag';
  return 'Guten Abend';
}

/** Treffer der Suche zu einer flachen Liste (für ↑/↓) – Gruppen in fester Reihenfolge */
function flatten(r, term) {
  if (!r) return [];
  const out = [];
  r.customers.forEach((d) => out.push({ group: 'Kunden', kind: 'customer', d }));
  // offene Verträge zuerst – die braucht die Theke (Rückgabe), abgeschlossene danach
  [...r.rentals].sort((a, b) => OPEN_RENTAL.includes(b.status) - OPEN_RENTAL.includes(a.status)).forEach((d) => out.push({ group: 'Verträge', kind: 'rental', d }));
  r.reservations.forEach((d) => out.push({ group: 'Reservierungen', kind: 'reservation', d }));
  r.articles.forEach((d) => out.push({ group: 'Artikel', kind: 'article', d }));
  if (!/^\d+$/.test(term)) out.push({ group: '', kind: 'new', d: { term } });
  return out;
}

/**
 * Startzustand der Theke: ein großes Feld für alles (Scanner oder Tastatur) und darunter der heutige Tag –
 * Abholungen, Rückgaben, Überfälliges. Tippen zeigt sofort gruppierte Treffer an derselben Stelle.
 */
export default function CounterHome({ onCustomer, onReservation, onArticle, onNewCustomer, onWithoutBarcode, inputRef }) {
  const nav = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const ownRef = useRef(null);
  const ref = inputRef || ownRef;
  const [q, setQ] = useState('');
  const term = q.trim();
  const dq = useDebounced(term, 150);
  const [res, setRes] = useState(null);
  const [resQ, setResQ] = useState('');
  const [sel, setSel] = useState(0);
  const [moved, setMoved] = useState(false);
  const [busy, setBusy] = useState(false);
  const { data: dash } = useApi('/dashboard', null, ['rentals', 'reservations', 'articles']);

  const search = async (t) => {
    const [customers, rentals, reservations, articles] = await Promise.all([
      api.get('/customers', { q: t, limit: 5 }),
      api.get('/rentals', { q: t, limit: 5 }),
      api.get('/reservations', { q: t }),
      api.get('/articles', { q: t, limit: 5, all: 1 })
    ]);
    return { customers, rentals, reservations: reservations.slice(0, 4), articles };
  };

  useEffect(() => {
    if (dq.length < 2) {
      setRes(null);
      setResQ('');
      return;
    }
    let alive = true;
    search(dq)
      .then((r) => {
        if (!alive) return;
        setRes(r);
        setResQ(dq);
        setSel(0);
        setMoved(false);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dq]);

  const showing = term.length >= 2 && res && resQ === dq;
  const items = useMemo(() => (showing ? flatten(res, resQ) : []), [showing, res, resQ]);

  const clear = () => {
    setQ('');
    setRes(null);
    setResQ('');
  };

  const choose = async (it) => {
    if (!it) return;
    const d = it.d;
    clear();
    if (it.kind === 'customer') return onCustomer(d);
    if (it.kind === 'reservation') return onReservation(d.id);
    if (it.kind === 'rental') return nav(OPEN_RENTAL.includes(d.status) ? `/rueckgabe?vertrag=${d.id}` : `/vertraege/${d.id}`);
    if (it.kind === 'article') {
      try {
        return onArticle(await api.get(`/articles/barcode/${encodeURIComponent(d.barcode)}`), false);
      } catch (e) {
        return toast.error(e);
      }
    }
    if (it.kind === 'new') return onNewCustomer(d.term);
  };

  /** Enter: Scanner-Code (enthält Ziffern, kein Leerzeichen) zuerst als Barcode, sonst den markierten Treffer übernehmen */
  const submit = async () => {
    if (!term || busy) return;
    if (moved && items[sel]) return choose(items[sel]);
    setBusy(true);
    try {
      if (/\d/.test(term) && !/\s/.test(term)) {
        try {
          const a = await api.get(`/articles/barcode/${encodeURIComponent(term)}`);
          clear();
          return onArticle(a, true);
        } catch (e) {
          if (e.status !== 404) return toast.error(e);
        }
      }
      if (showing && resQ === term) return choose(items[sel]);
      const r = await search(term);
      const list = flatten(r, term);
      const real = list.filter((x) => x.kind !== 'new');
      setRes(r);
      setResQ(term);
      setSel(0);
      if (real.length === 1) return choose(real[0]);
      if (!real.length) {
        beep(220, 200);
        if (!list.length) toast.error(`Nichts gefunden für „${term}“`);
      }
    } finally {
      setBusy(false);
    }
  };

  const onKey = (e) => {
    if (e.key === 'ArrowDown' && items.length) {
      e.preventDefault();
      setMoved(true);
      setSel((s) => Math.min(items.length - 1, s + 1));
    } else if (e.key === 'ArrowUp' && items.length) {
      e.preventDefault();
      setMoved(true);
      setSel((s) => Math.max(0, s - 1));
    } else if (e.key === 'Escape' && q) {
      e.preventDefault();
      clear();
    }
  };

  useEffect(() => {
    if (moved) document.querySelector('.sr-item.sel')?.scrollIntoView({ block: 'nearest' });
  }, [sel, moved]);

  /* ---------- Heute ---------- */
  const now = new Date();
  const today = isoDay(now);
  const tomorrow = isoDay(new Date(now.getTime() + 86400000));
  const pickups = dash?.pickups || [];
  const pickToday = pickups.filter((r) => r.start_at.slice(0, 10) <= today);
  const pickTomorrow = pickups.filter((r) => r.start_at.slice(0, 10) === tomorrow);
  const due = dash?.dueList || [];
  const dueToday = due.filter((r) => toDate(r.end_at) >= now);
  const overdue = due.filter((r) => toDate(r.end_at) < now);
  const kpi = dash?.kpi;

  const dateLine = now.toLocaleDateString('de-AT', { weekday: 'long', day: 'numeric', month: 'long' });
  const first = String(user?.display_name || '').split(' ')[0];

  let lastGroup = null;
  return (
    <div className="home">
      <div className="home-hero">
        <div className="home-date">{dateLine}{kpi ? <> · <span>{kpi.items_out} Artikel unterwegs</span> · <span>{kpi.open_rentals} offene Verträge</span></> : null}</div>
        <h1 className="home-title">{greeting(now.getHours())}{first ? `, ${first}` : ''}</h1>

        <form className={`uni ${showing ? 'open' : ''}`} onSubmit={(e) => { e.preventDefault(); submit(); }} role="search">
          <Search size={24} strokeWidth={2} className="uni-ico" />
          <input
            ref={ref}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
            autoFocus
            autoComplete="off"
            spellCheck={false}
            placeholder="Scannen oder suchen – Kunde, Artikel, Vertrag, Reservierung"
            aria-label="Scannen oder suchen"
          />
          {q ? <button type="button" className="uni-clear" onClick={clear} title="Leeren (Esc)">Leeren</button> : <Kbd>Enter</Kbd>}
        </form>

        {!showing && (
          <div className="quick">
            <button type="button" className="quick-btn" onClick={() => onNewCustomer('')}><UserPlus size={17} /> Neuer Kunde</button>
            <button type="button" className="quick-btn" onClick={() => nav('/reservierungen?neu=1')}><CalendarPlus size={17} /> Reservierung anlegen</button>
            <button type="button" className="quick-btn" onClick={onWithoutBarcode} title="Artikel ohne Barcode aus der Liste wählen (F11)"><PackageSearch size={17} /> Artikel ohne Barcode <Kbd>F11</Kbd></button>
          </div>
        )}
      </div>

      {showing ? (
        <div className="results" role="listbox" aria-label="Treffer">
          {items.map((it, i) => {
            const head = it.group !== lastGroup && it.group ? <div className="sr-group">{it.group}</div> : null;
            lastGroup = it.group;
            return (
              <div key={`${it.kind}-${it.d.id ?? i}`}>
                {head}
                <ResultRow it={it} sel={i === sel} onHover={() => setSel(i)} onPick={() => choose(it)} />
              </div>
            );
          })}
          {items.length === 1 && items[0].kind === 'new' && <div className="sr-none">Kein Kunde, Vertrag, Artikel oder keine Reservierung gefunden.</div>}
          {!items.length && <div className="sr-none">Nichts gefunden für „{term}“ – Barcode prüfen oder anders suchen.</div>}
        </div>
      ) : (
        <div className="agenda">
          <AgendaList
            title="Heute abholen"
            count={pickToday.length}
            empty="Keine Abholungen mehr offen"
            rows={pickToday.map((r) => {
              const late = r.start_at.slice(0, 10) < today;
              return {
                key: `p${r.id}`,
                name: customerName(r),
                meta: `${r.qty} Artikel · ${r.reservation_no}${r.hotel ? ` · ${r.hotel}` : ''}`,
                time: late ? fmtWeekday(r.start_at).replace(',', '') : fmtTime(r.start_at),
                tone: late ? 'warn' : '',
                hint: late ? 'Abholung war ' + fmtWeekday(r.start_at) + ', ' + fmtTime(r.start_at) : 'Abholung ' + fmtTime(r.start_at),
                action: 'Ausgeben',
                go: () => onReservation(r.id)
              };
            })}
            after={pickTomorrow.length > 0 && (
              <>
                <div className="ag-sub">Morgen</div>
                {pickTomorrow.map((r) => (
                  <AgendaRow key={`t${r.id}`} quiet name={customerName(r)} meta={`${r.qty} Artikel · ${r.reservation_no}`} time={fmtTime(r.start_at)} action="Ausgeben" go={() => onReservation(r.id)} />
                ))}
              </>
            )}
          />
          <AgendaList
            title="Heute zurück"
            count={dueToday.length}
            empty="Heute ist nichts mehr fällig"
            rows={dueToday.map((r) => ({
              key: `d${r.id}`,
              name: customerName(r),
              meta: `${r.contract_no} · ${r.items_out} Artikel`,
              time: fmtTime(r.end_at),
              action: 'Rücknahme',
              go: () => nav(`/rueckgabe?vertrag=${r.id}`)
            }))}
          />
          <AgendaList
            title="Überfällig"
            tone="danger"
            count={overdue.length}
            empty="Nichts überfällig"
            rows={overdue.map((r) => ({
              key: `o${r.id}`,
              name: customerName(r),
              meta: `${r.contract_no} · ${r.items_out} Artikel offen`,
              time: r.end_at.slice(0, 10) === today ? `seit ${fmtTime(r.end_at)}` : `seit ${fmtWeekday(r.end_at).replace(',', '')}`,
              tone: 'danger',
              action: 'Rücknahme',
              go: () => nav(`/rueckgabe?vertrag=${r.id}`)
            }))}
          />
        </div>
      )}
    </div>
  );
}

function AgendaList({ title, count, rows, empty, tone, after }) {
  return (
    <section className={`ag surface ${tone ? 'ag-' + tone : ''}`}>
      <header className="ag-head">
        <h2>{title}</h2>
        <span className={`ag-count ${count && tone ? tone : ''}`}>{count}</span>
      </header>
      <div className="ag-body">
        {rows.map((r) => <AgendaRow key={r.key} {...r} />)}
        {!rows.length && (
          <div className="ag-empty"><span className="ag-ok"><Check size={16} strokeWidth={2.4} /></span>{empty}</div>
        )}
        {after}
      </div>
    </section>
  );
}

function AgendaRow({ name, meta, time, tone, action, go, quiet, hint }) {
  return (
    <button type="button" className={`ag-row ${quiet ? 'quiet' : ''}`} onClick={go} title={hint}>
      <span className="ag-main">
        <b>{name}</b>
        <span>{meta}</span>
      </span>
      <span className={`ag-time ${tone || ''}`}>{time}</span>
      <span className="ag-go">{action} →</span>
    </button>
  );
}

function ResultRow({ it, sel, onHover, onPick }) {
  const d = it.d;
  let icon;
  let title;
  let sub;
  let side = null;
  let hint;
  if (it.kind === 'customer') {
    icon = <Avatar name={customerName(d)} size={38} />;
    title = <>{customerName(d)}{d.blocked ? <span className="pill danger">gesperrt</span> : null}</>;
    sub = [d.customer_no, d.phone, d.hotel, d.city].filter(Boolean).join(' · ');
    side = d.open_rentals > 0 ? <span className="sr-side">{d.open_rentals} offen</span> : null;
    hint = 'Verleih starten';
  } else if (it.kind === 'reservation') {
    icon = <span className="sr-ico"><CalendarDays size={18} /></span>;
    title = <>{customerName(d)} <span className="sr-no">{d.reservation_no}</span></>;
    sub = `Abholung ${fmtWeekday(d.start_at)} ${fmtTime(d.start_at)} · ${d.qty} Artikel${d.summary ? ` · ${d.summary}` : ''}`;
    hint = 'Ausgeben';
  } else if (it.kind === 'rental') {
    const open = OPEN_RENTAL.includes(d.status);
    const over = open && toDate(d.end_at) < new Date();
    icon = <span className="sr-ico"><FileText size={18} /></span>;
    title = <>{customerName(d)} <span className="sr-no">{d.contract_no}</span></>;
    sub = `${open ? 'Rückgabe bis' : 'Bis'} ${fmtWeekday(d.end_at)} ${fmtTime(d.end_at)} · ${d.items} Artikel`;
    side = <span className={`pill ${over ? 'danger' : open ? 'accent' : ''}`}>{over ? 'überfällig' : STATUS[d.status]?.[0] || d.status}</span>;
    hint = open ? 'Rücknahme' : 'Ansehen';
  } else if (it.kind === 'article') {
    icon = <span className="sr-ico sr-cat" style={{ '--c': d.category_color }}><i /></span>;
    title = <>{articleLabel(d) || d.category_name} <span className="sr-no">{d.barcode}</span></>;
    sub = d.category_name;
    side = <span className={`pill ${d.status === 'available' ? 'ok' : d.status === 'rented' ? 'accent' : 'warn'}`}>{STATUS[d.status]?.[0] || d.status}</span>;
    hint = d.status === 'available' ? 'Verleihen' : d.status === 'rented' ? 'Rücknahme' : 'Ansehen';
  } else {
    icon = <span className="sr-ico sr-new"><UserPlus size={18} /></span>;
    title = d.term ? <>Neuen Kunden „{d.term}“ anlegen</> : 'Neuen Kunden anlegen';
    sub = 'Kunde ist noch nicht im System';
    hint = 'Anlegen';
  }
  return (
    <div className={`sr-item ${sel ? 'sel' : ''} ${it.kind === 'new' ? 'sr-new-row' : ''}`} role="option" aria-selected={sel} onMouseEnter={onHover} onMouseDown={(e) => e.preventDefault()} onClick={onPick}>
      {icon}
      <span className="sr-main">
        <b>{title}</b>
        {sub && <span>{sub}</span>}
      </span>
      {side}
      <span className="sr-hint">{hint} <CornerDownLeft size={14} /></span>
    </div>
  );
}
