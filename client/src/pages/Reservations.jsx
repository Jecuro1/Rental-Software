import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarPlus, CalendarDays, Plus, Trash2, PackageCheck, BarChart3, Pencil, UserX, XCircle, CheckCircle2, FileText, AlertTriangle } from 'lucide-react';
import { useFKeys, useRowNav } from '../lib/fkeys.jsx';
import { useMenuActions } from '../lib/menuActions.jsx';
import { useLive } from '../lib/live.jsx';
import { api } from '../lib/api.js';
import { useApi, useDebounced } from '../lib/hooks.js';
import { fmtMoney, fmtTime, customerName, toInput, addDays, daysBetween, toDateInput, parseNum, numOrEmpty, numText, SKIER_TYPES, PAY_METHODS } from '../lib/format.js';
import { toDate, dayWord, dayTime, since, useNow } from '../lib/when.js';
import { useAuth } from '../lib/auth.jsx';
import { activePay } from '../lib/station.js';
import { Button, Field, Input, Select, Modal, StatusBadge, CategoryChip, useToast, useConfirm, SearchBox, Segmented, TBMenu, Kbd, EmptyState, MoneyInput } from '../components/ui.jsx';
import { Who, DateTimeField, DATE_HINT } from '../components/ListKit.jsx';
import CustomerPicker from '../components/CustomerPicker.jsx';

const ACTIVE = ['open', 'confirmed'];
/** „1 Tag“ / „3 Tage“ – wie im Verleih */
const daysLabel = (n) => `${n} ${n === 1 ? 'Tag' : 'Tage'}`;
/** Abholzeit vorbei, noch nicht abgeholt (offen/bestätigt) */
const isLate = (r, now) => ACTIVE.includes(r.status) && toDate(r.start_at) < now;
/** Abholung/Rückgabe vertauscht (Felder im Format JJJJ-MM-TTTHH:mm, gleich lassen ist erlaubt – wie der Server) */
const PERIOD_HINT = 'Rückgabe liegt vor der Abholung';
// „Heute“ = Abholung heute, Zeit noch nicht vorbei; verspätete Abholungen (Abholzeit vorbei, noch offen) haben ein eigenes Segment –
// Regel wie „Überfällig“/„Heute fällig“ bei Verträgen und wie „Abholung verspätet“ auf der Theke und „Verspätet“ in der Suche
const DAY_FILTERS = [['today', 'Heute'], ['late', 'Verspätet'], ['tomorrow', 'Morgen'], ['week', '7 Tage'], ['open', 'Alle offenen'], ['all', 'Alle inkl. erledigt']];

export default function Reservations() {
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const now = useNow();
  const [params, setParams] = useSearchParams();
  const [filter, setFilter] = useState('week');
  const [q, setQ] = useState('');
  const [showAvail, setShowAvail] = useState(false);
  const dq = useDebounced(q);
  const { data, loading, reload } = useApi('/reservations', filter === 'all' ? { q: dq, all: 1 } : { q: dq }, ['reservations']);
  const [edit, setEdit] = useState(null);
  const [sel, setSel] = useState(null);
  const { data: cur, reload: reloadCur } = useApi(sel ? `/reservations/${sel}` : null, null, ['reservations']);

  // Aufruf aus Kundenakte: ?neu=1&customer=ID  bzw. ?id=ID
  useEffect(() => {
    const cid = params.get('customer');
    const id = params.get('id');
    if (params.get('neu')) {
      if (cid) api.get(`/customers/${cid}`).then((c) => setEdit({ customer: c }));
      else setEdit({});
      setParams({}, { replace: true });
    } else if (id) {
      setFilter('all');
      setSel(Number(id));
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const todayKey = toDateInput(new Date());
  const tomorrowKey = toDateInput(addDays(new Date(), 1));
  const weekKey = toDateInput(addDays(new Date(), 7));
  const rows = useMemo(() => {
    const list = data || [];
    const d = (r) => r.start_at.slice(0, 10);
    if (filter === 'today') return list.filter((r) => d(r) === todayKey && !isLate(r, now));
    if (filter === 'late') return list.filter((r) => isLate(r, now));
    if (filter === 'tomorrow') return list.filter((r) => d(r) === tomorrowKey);
    if (filter === 'week') return list.filter((r) => d(r) <= weekKey);
    return list;
  }, [data, filter, todayKey, tomorrowKey, weekKey, now]);
  const counts = useMemo(() => {
    const list = data || [];
    const d = (r) => r.start_at.slice(0, 10);
    const active = (r) => ACTIVE.includes(r.status);
    return {
      today: list.filter((r) => d(r) === todayKey && active(r) && !isLate(r, now)).length,
      late: list.filter((r) => isLate(r, now)).length,
      tomorrow: list.filter((r) => d(r) === tomorrowKey).length
    };
  }, [data, todayKey, tomorrowKey, now]);

  useEffect(() => {
    if (rows.length && !rows.some((r) => r.id === sel) && !params.get('id')) setSel(rows[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  const active = cur && ACTIVE.includes(cur.status);
  const setStatus = async (status, title, ok, message) => {
    if (!(await confirm({ title, message, ok, danger: status !== 'confirmed' }))) return;
    try {
      await api.put(`/reservations/${cur.id}`, { status });
      toast('Reservierung aktualisiert');
      reload();
      reloadCur();
    } catch (e) {
      toast.error(e);
    }
  };
  const issue = () => nav(`/?reservation=${cur.id}`);
  const editCur = () => setEdit(cur);

  useRowNav(rows, sel, setSel, (r) => ACTIVE.includes(r.status) && nav(`/?reservation=${r.id}`));
  // F9 Hauptaktion · F10 Neu · F11 Nebenaktion · F12 Schalter (wie in allen Listen)
  useFKeys({
    F9: { label: 'Ausgeben', fn: issue, disabled: !active },
    F10: { label: 'Neue Reservierung', fn: () => setEdit({}) },
    F11: { label: 'Bearbeiten', fn: editCur, disabled: !active },
    F12: { label: showAvail ? 'Verfügbarkeit aus' : 'Verfügbarkeit ein', fn: () => setShowAvail((v) => !v) }
  });
  // Menüleiste (MENUE-SPEC §5.3): Verfügbarkeit einschalten (nicht umschalten – das Menü sagt „prüfen“)
  useMenuActions({ 'reservierung.verfuegbarkeit': { on: true, fn: () => setShowAvail(true) } });

  return (
    <div className="page fill">
      <div className="toolbar">
        <span className="title">Reservierungen</span>
        <Segmented value={filter} onChange={setFilter} items={DAY_FILTERS
          .filter(([v]) => v !== 'late' || counts.late > 0 || filter === 'late')
          .map(([v, l]) => [v, l, v === 'today' ? counts.today : v === 'late' ? counts.late : v === 'tomorrow' ? counts.tomorrow : null, v === 'late' ? 'amber' : null, null, v === 'late' ? 'Abholzeit vorbei, noch nicht abgeholt' : undefined])} />
        <div className="tb-spacer" />
        <button type="button" className={`btn btn-quiet ${showAvail ? 'on' : ''}`} aria-pressed={showAvail} onClick={() => setShowAvail(!showAvail)} title="Freie Artikel der nächsten 14 Tage ein- oder ausblenden">
          <BarChart3 size={17} /> Verfügbarkeit <Kbd>F12</Kbd>
        </button>
        <button type="button" className="btn btn-head" onClick={() => setEdit({})}><CalendarPlus size={17} /> Neue Reservierung <Kbd>F10</Kbd></button>
      </div>

      <div className={`res-grid ${showAvail ? 'with-avail' : ''}`}>
        <section className="card lst res-list">
          <div className="lst-head">
            <SearchBox value={q} onChange={setQ} placeholder="Name, Res.-Nr., Hotel …" autoFocus />
            <span className="lst-count">{loading && !data ? 'Lade …' : `${rows.length} ${rows.length === 1 ? 'Abholung' : 'Abholungen'}`}</span>
          </div>
          <div className="lst-scroll">
            <table className="table t2 lst-table">
              <thead>
                <tr><th>Abholung</th><th style={{ width: '28%' }}>Kunde</th><th style={{ width: '26%' }}>Positionen</th><th>Status</th><th className="num">Betrag</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const isActive = ACTIVE.includes(r.status);
                  const late = isActive && isLate(r, now);
                  return (
                    <tr key={r.id} className={`clickable ${sel === r.id ? 'sel' : ''} ${!isActive ? 'row-muted' : late ? 'is-late' : ''}`} onClick={() => setSel(r.id)} onDoubleClick={() => isActive && nav(`/?reservation=${r.id}`)}>
                      <td className="nowrap">
                        <span className={`c2-main ${late ? 'amber' : ''}`}><b>{dayWord(r.start_at, now)}</b> {fmtTime(r.start_at)}</span>
                        <span className={`c2-sub ${late ? 'amber' : ''}`}>{late ? `verspätet ${since(toDate(r.start_at), now)}` : `bis ${dayTime(r.end_at, now)}`}</span>
                      </td>
                      <td className="cl-flex">
                        <Who name={customerName(r)} sub={[r.reservation_no, r.source === 'Theke' ? 'Laden' : r.source, r.hotel].filter(Boolean).join(' · ')} />
                      </td>
                      <td className="cl-flex" title={r.summary}>
                        <span className="c2-main">{r.summary || '–'}</span>
                        <span className="c2-sub">{r.qty} Artikel · {daysLabel(daysBetween(r.start_at, r.end_at))}</span>
                      </td>
                      <td className="nowrap"><StatusBadge status={r.status} /></td>
                      <td className="num nowrap">
                        <span className="c2-main">{fmtMoney(r.estimated_total)}</span>
                        <span className={`c2-sub ${r.prepaid > 0 ? 'green' : ''}`}>{r.prepaid > 0 ? `${fmtMoney(r.prepaid)} angezahlt` : 'geschätzt'}</span>
                      </td>
                    </tr>
                  );
                })}
                {!rows.length && <tr className="empty-row"><td colSpan={5}>{loading ? 'Lade …' : <EmptyState icon={CalendarDays} title="Keine Reservierungen in diesem Zeitraum">Oben „Alle offenen“ wählen oder mit F10 eine neue anlegen</EmptyState>}</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card res-detail">
          {!cur ? (
            <EmptyState icon={CalendarPlus} title="Keine Reservierung gewählt">Links eine Reservierung wählen oder mit F10 neu anlegen</EmptyState>
          ) : (
            <ReservationCard r={cur} now={now} active={active} onCustomer={() => nav(`/kunden/${cur.customer.id}`)} onIssue={issue} onEdit={editCur}
              onRental={() => nav(`/vertraege/${cur.rental_id}`)} setStatus={setStatus} />
          )}
        </section>

        {showAvail && <AvailabilityStrip />}
      </div>
      <ReservationModal value={edit} onClose={() => setEdit(null)} onSaved={() => { reload(); reloadCur(); }} />
    </div>
  );
}

/** Rechte Spalte: Kunde, Zeitraum, Positionen je Person, Beträge – unten EINE Hauptaktion */
function ReservationCard({ r, now, active, onCustomer, onIssue, onEdit, onRental, setStatus }) {
  const late = active && isLate(r, now);
  // Positionen nach Person gruppiert (ohne Namen: „Ohne Namen“)
  const groups = [];
  for (const l of r.lines) {
    const name = l.person_name || '';
    let g = groups.find((x) => x.name === name);
    if (!g) groups.push((g = { name, lines: [] }));
    g.lines.push(l);
  }
  return (
    <>
      <header className="rc-head">
        <span className="rc-no">{r.reservation_no}</span>
        <StatusBadge status={r.status} />
      </header>
      <div className="rc-body scroll-fade">
        <button type="button" className="rc-cust" onClick={onCustomer} title="Kundenakte öffnen">
          <Who name={customerName(r.customer)} sub={[r.customer.phone, r.customer.hotel].filter(Boolean).join(' · ') || 'keine Kontaktdaten'} size={40} />
        </button>
        <dl className="rc-facts">
          <dt>Abholung</dt><dd className={late ? 'amber' : ''}>{dayTime(r.start_at, now)}{late && <small className="rc-late">verspätet {since(toDate(r.start_at), now)}</small>}</dd>
          <dt>Rückgabe</dt><dd>{dayTime(r.end_at, now)} <small>· {daysLabel(daysBetween(r.start_at, r.end_at))}</small></dd>
          <dt>Quelle</dt><dd>{(r.source === 'Theke' ? 'Laden' : r.source) || '–'}</dd>
          {r.notes && <><dt>Notiz</dt><dd className="amber">{r.notes}</dd></>}
        </dl>
        <div className="rc-sec">Positionen</div>
        <div className="rc-lines">
          {groups.map((g) => (
            <div key={g.name} className="rc-person">
              <span className="rc-pname">{g.name || 'Ohne Namen'}</span>
              <div>
                {g.lines.map((l) => (
                  <div key={l.id} className="rc-line" title={[l.height_cm && `${l.height_cm} cm`, l.weight_kg && `${numText(l.weight_kg)} kg`, l.shoe_size && `Schuh ${numText(l.shoe_size)}`].filter(Boolean).join(' · ') || undefined}>
                    <CategoryChip name={l.category_name} color={l.category_color} />
                    <b>×{l.quantity}</b>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="rc-sum">
          <div><span>Geschätzter Preis</span><b>{fmtMoney(r.estimated_total)}</b></div>
          <div><span>Anzahlung</span><b className={r.prepaid > 0 ? 'green' : 'dim'}>{fmtMoney(r.prepaid || 0)}</b></div>
        </div>
      </div>
      <footer className="rc-foot">
        {active && <button type="button" className="btn-cta" onClick={onIssue}><PackageCheck size={20} /><span>Ausgeben</span><kbd>F9</kbd></button>}
        {r.rental_id && <button type="button" className="btn btn-soft btn-next" onClick={onRental}><FileText size={17} /> Verleih öffnen</button>}
        {active && (
          <div className="rc-more">
            <button type="button" className="btn btn-soft" onClick={onEdit}><Pencil size={16} /> Bearbeiten <Kbd>F11</Kbd></button>
            <TBMenu up items={[
              r.status === 'open' && ['Bestätigen', CheckCircle2, () => setStatus('confirmed', 'Reservierung bestätigen?', 'Bestätigen')],
              ['Nicht erschienen', UserX, () => setStatus('no_show', 'Nicht erschienen?', 'Markieren', 'Die Reservierung wird als „nicht erschienen“ abgelegt.')],
              ['Stornieren', XCircle, () => setStatus('cancelled', 'Reservierung stornieren?', 'Stornieren', 'Die reservierten Artikel werden wieder frei.'), false, true]
            ]} />
          </div>
        )}
      </footer>
    </>
  );
}

/** Verfügbarkeit der nächsten 14 Tage je Kategorie */
export function AvailabilityStrip() {
  const [rows, setRows] = useState(null);
  const load = () => {
    const days = [...Array(14)].map((_, i) => addDays(new Date(), i, 12));
    Promise.all(days.map((d) => api.get('/availability', { start: toInput(d), end: toInput(d) }))).then((res) =>
      setRows(days.map((d, i) => ({ day: d, cats: res[i] })))
    );
  };
  useEffect(load, []);
  useLive(['rentals', 'reservations', 'articles'], load);
  return (
    <section className="card res-avail">
      <div className="lst-head av-head">
        <h3>Verfügbarkeit <span>frei je Tag{rows?.[0] ? ` · ${rows[0].cats.length} Kategorien` : ''}</span></h3>
        <span className="lst-count av-legend"><span className="pill ok">frei</span><span className="pill warn">knapp</span><span className="pill danger">ausgebucht</span></span>
      </div>
      {!rows ? <div className="muted center" style={{ padding: 20 }}>Lade …</div> : (
        <div className="lst-scroll">
          <table className="table avail-table">
            <thead>
              <tr>
                <th>Kategorie</th>
                {rows.map((r, i) => {
                  const we = [0, 6].includes(r.day.getDay());
                  // erste Spalte = heute (hinterlegt, Akzentfarbe), Wochenenden nur am Kürzel fett – neutral, nicht in Akzentfarbe
                  return (
                    <th key={i} className={`num ${we ? 'we' : ''} ${i === 0 ? 'av-today' : ''}`}>
                      <small>{i === 0 ? 'heute' : r.day.toLocaleDateString('de-AT', { weekday: 'short' })}</small>
                      {r.day.toLocaleDateString('de-AT', { day: '2-digit', month: '2-digit' })}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rows[0].cats.map((c) => (
                <tr key={c.id}>
                  <td className="nowrap"><CategoryChip name={c.name} color={c.color} /></td>
                  {rows.map((r, i) => {
                    const x = r.cats.find((y) => y.id === c.id);
                    const pct = x.total ? x.free / x.total : 0;
                    const cls = x.free <= 0 ? 'av-red' : pct < 0.25 ? 'av-amber' : 'av-ok';
                    return (
                      <td key={i} className={`num ${cls} ${i === 0 ? 'av-today' : ''}`} title={`${x.free} frei / ${x.reserved} reserviert / ${x.rented} verliehen / ${x.total} gesamt`}>
                        {x.free}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function ReservationModal({ value, onClose, onSaved }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { settings } = useAuth();
  const { data: cats } = useApi(value ? '/categories' : null);
  const [r, setR] = useState(null);
  const [busy, setBusy] = useState(false);
  // sofort wirksame Sperre: ein Doppelklick auf „Speichern“ legt nur EINE Reservierung an
  const busyRef = useRef(false);
  // unlesbares Datum in Abholung/Rückgabe: Speichern gesperrt (sonst würde still das alte Datum gespeichert)
  const [badDate, setBadDate] = useState({});
  const dateBad = !!(badDate.start || badDate.end);
  // Rückgabe vor der Abholung: Speichern gesperrt wie im Verleih – der Server prüft das beim Bearbeiten nicht
  const badPeriod = !dateBad && !!(r?.start_at && r?.end_at) && r.end_at < r.start_at;
  const periodOk = !!r && !dateBad && !badPeriod && !!(r.start_at && r.end_at);
  // Verfügbarkeit im gewählten Zeitraum (gleiche Rechnung wie die Prüfung beim Speichern; die eigene Reservierung
  // zählt beim Bearbeiten nicht gegen sich selbst) – damit am Telefon sofort klar ist, ob „zwei Ski Premium“ frei sind
  const [avail, setAvail] = useState(null);
  const [availTick, setAvailTick] = useState(0);
  const availKey = useDebounced(periodOk ? `${r.start_at}|${r.end_at}|${r.id || 0}` : '', 250);
  useEffect(() => {
    if (!availKey) {
      setAvail(null);
      return;
    }
    const [start, end, exclude] = availKey.split('|');
    let live = true;
    api.get('/availability', { start, end, exclude }).then((list) => live && setAvail({ key: availKey, list }), () => live && setAvail(null));
    return () => {
      live = false;
    };
  }, [availKey, availTick]);
  useLive(['rentals', 'reservations', 'articles'], () => setAvailTick((t) => t + 1));

  // Geschätzter Preis schon im Dialog („Was kostet das?“): Stückpreis je Kategorie aus /quote – dieselbe Rechnung
  // (priceFor über die Miettage), mit der der Server beim Speichern den geschätzten Betrag ablegt; Menge rechnet der Client
  const catIds = r ? [...new Set(r.lines.filter((l) => l.category_id).map((l) => Number(l.category_id)))].sort((a, b) => a - b) : [];
  const quoteNow = periodOk && catIds.length ? `${r.start_at}|${r.end_at}|${catIds.join(',')}` : '';
  const quoteKey = useDebounced(quoteNow, 250);
  const [quote, setQuote] = useState(null);
  const [quoteTick, setQuoteTick] = useState(0);
  useEffect(() => {
    if (!quoteKey) return;
    const [start_at, end_at, ids] = quoteKey.split('|');
    let live = true;
    api.post('/quote', { category_ids: ids.split(',').map(Number), start_at, end_at }).then((q) => live && setQuote({ key: quoteKey, prices: q.prices }), () => live && setQuote(null));
    return () => {
      live = false;
    };
  }, [quoteKey, quoteTick]);
  useLive(['prices', 'categories'], () => setQuoteTick((t) => t + 1));

  useEffect(() => {
    setBadDate({});
    if (!value) return setR(null);
    const hour = Number(settings.return_hour ?? 17);
    setR({
      id: value.id,
      customer: value.customer || null,
      start_at: toInput(value.start_at || addDays(new Date(), 1, 9)),
      end_at: toInput(value.end_at || addDays(new Date(), 3, hour)),
      source: value.source || 'Telefon',
      notes: value.notes || '',
      prepaid: '',
      prepaid_method: 'karte',
      lines: value.lines?.length ? value.lines.map((l) => ({ ...l })) : [{ person_name: '', category_id: '', quantity: 1 }]
    });
  }, [value, settings.return_hour]);

  // F9 speichert auch im Dialog wie im Kundendialog (die Masken-F-Tasten ruhen bei offenem Dialog, lib/fkeys.jsx – dort ist
  // die Taste schon preventDefault) – immer mit dem neuesten Stand; nicht, solange darüber ein Dialog liegt (Neuer Kunde,
  // Rückfrage Überbuchung). Enter speichert bewusst nicht: mitten in der Positionserfassung ginge sonst Halbes raus.
  const saveRef = useRef(null);
  const shown = !!r;
  useEffect(() => {
    if (!shown) return;
    const onKey = (e) => {
      if (e.key !== 'F9' || e.repeat || e.ctrlKey || e.altKey || e.metaKey || document.querySelectorAll('.modal-backdrop').length > 1) return;
      e.preventDefault();
      saveRef.current?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shown]);

  if (!r) return null;
  const setLine = (i, patch) => setR({ ...r, lines: r.lines.map((l, k) => (k === i ? { ...l, ...patch } : l)) });
  // frei je Kategorie und Bedarf über ALLE Zeilen (zwei Personen mit je 1× Ski Premium = 2) – wie der Server zählt
  const freeOf = Object.fromEntries((avail?.list || []).map((a) => [a.id, Math.max(0, a.free)]));
  const need = {};
  for (const l of r.lines) if (l.category_id) need[l.category_id] = (need[l.category_id] || 0) + (Number(l.quantity) || 1);
  const short = avail && !dateBad ? Object.entries(need).filter(([cid, n]) => freeOf[cid] != null && n > freeOf[cid]).map(([cid]) => Number(cid)) : [];
  const catName = (id) => (cats || []).find((c) => c.id === id)?.name || '';
  // Summe wie der Server beim Speichern: Stückpreis × Menge (mindestens 1). Noch nicht neu gerechnet (Zeitraum geändert)
  // → letzter Wert gedämpft, solange er alle Kategorien enthält; ohne Kategorie oder bei ungültigem Zeitraum „–“
  const qPrices = quoteNow && quote && catIds.every((cid) => quote.prices?.[cid] != null) ? quote.prices : null;
  const est = qPrices ? r.lines.reduce((s, l) => s + (l.category_id ? qPrices[Number(l.category_id)] * Math.max(1, Number(l.quantity) || 1) : 0), 0) : null;
  const estFresh = !!qPrices && quote.key === quoteNow;

  const save = async (force = false) => {
    if (busyRef.current) return;
    if (dateBad) return toast.error(DATE_HINT);
    if (badPeriod) return toast.error(PERIOD_HINT);
    if (!r.customer) return toast.error('Kunde wählen');
    // Maße mit Komma („72,5“) als Zahl senden
    const lines = r.lines.filter((l) => l.category_id).map((l) => ({ ...l, weight_kg: numOrEmpty(l.weight_kg), shoe_size: numOrEmpty(l.shoe_size) }));
    if (!lines.length) return toast.error('Mindestens eine Position');
    busyRef.current = true;
    setBusy(true);
    // Überbuchung bestätigt: erst nach dem Freigeben der Sperre neu speichern (sonst sperrte sie sich selbst)
    let again = false;
    try {
      const body = { customer_id: r.customer.id, start_at: r.start_at, end_at: r.end_at, source: r.source, notes: r.notes, lines, force, prepaid: parseNum(r.prepaid), prepaid_method: r.prepaid_method };
      const res = r.id ? await api.put(`/reservations/${r.id}`, body) : await api.post('/reservations', body);
      toast(`Reservierung ${res.reservation_no} gespeichert`);
      onSaved?.();
      onClose();
    } catch (e) {
      if (e.status === 409 && e.data?.short) {
        again = await confirm({ title: 'Nicht ausreichend verfügbar', message: e.data.short.join(' · ') + ' – trotzdem speichern (Überbuchung)?', ok: 'Trotzdem speichern', danger: true });
      } else toast.error(e);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
    if (again) return save(true);
  };
  saveRef.current = () => save();

  return (
    <Modal
      open
      onClose={onClose}
      title={r.id ? 'Reservierung bearbeiten' : 'Neue Reservierung'}
      width={900}
      footer={<>
        {dateBad || badPeriod
          ? <span className="foot-note warn">{dateBad ? DATE_HINT : PERIOD_HINT}</span>
          : <span className="foot-note res-est" title="Stückpreis je Kategorie für den Zeitraum × Menge – wird beim Speichern so abgelegt">Geschätzt <b className={estFresh ? '' : 'dim'}>{est == null ? '–' : fmtMoney(est)}</b></span>}
        <div className="grow" /><Button variant="ghost" onClick={onClose}>Abbrechen</Button><Button variant="primary" loading={busy} disabled={dateBad || badPeriod} onClick={() => save()} title="Speichern (F9)">Speichern <Kbd>F9</Kbd></Button>
      </>}
    >
      <div className="form-grid g4 res-top">
        <div className="field span4"><span className="field-label">Kunde</span><CustomerPicker value={r.customer} onChange={(c) => setR({ ...r, customer: c })} autoFocus /></div>
        <div className="field"><span className="field-label">Abholung</span><DateTimeField label="Abholung" value={r.start_at} onChange={(v) => setR({ ...r, start_at: v })} onBad={(b) => setBadDate((x) => ({ ...x, start: b }))} /></div>
        <div className="field"><span className="field-label">Rückgabe</span><DateTimeField label="Rückgabe" value={r.end_at} onChange={(v) => setR({ ...r, end_at: v })} onBad={(b) => setBadDate((x) => ({ ...x, end: b }))} /></div>
        <Field label="Quelle"><Select value={r.source === 'Theke' ? 'Laden' : r.source} onChange={(e) => setR({ ...r, source: e.target.value })} options={['Laden', 'Telefon', 'E-Mail', 'Hotel', 'Skischule', 'Online'].map((x) => [x, x])} /></Field>
        <div className="field"><span className="field-label">Dauer</span><div className="field-val">{dateBad || badPeriod ? '–' : daysLabel(daysBetween(r.start_at, r.end_at))}</div></div>
      </div>
      <div className="frm-sec mt">Positionen</div>
      <table className="table res-lines">
        <thead><tr><th>Person</th><th className="res-cat">Kategorie</th><th className="num">Stk.</th><th className="num">Größe</th><th className="num">Gewicht</th><th className="num">Schuh</th><th>Typ</th><th /></tr></thead>
        <tbody>
          {r.lines.map((l, i) => (
            <tr key={i}>
              <td className="cell-in"><Input value={l.person_name || ''} onChange={(e) => setLine(i, { person_name: e.target.value })} placeholder="Name" /></td>
              <td className="cell-in"><Select placeholder="wählen" value={l.category_id || ''} onChange={(e) => setLine(i, { category_id: Number(e.target.value) })} options={(cats || []).filter((c) => c.active).map((c) => [c.id, freeOf[c.id] == null ? c.name : `${c.name} (${freeOf[c.id] ? `${freeOf[c.id]} frei` : 'keine frei'})`])} /></td>
              <td className="cell-in" style={{ width: 60 }}><Input type="number" min="1" value={l.quantity} className={short.includes(l.category_id) ? 'short' : ''} title={short.includes(l.category_id) ? `nur ${freeOf[l.category_id]} frei` : undefined} onChange={(e) => setLine(i, { quantity: e.target.value })} /></td>
              <td className="cell-in" style={{ width: 75 }}><Input type="number" value={l.height_cm || ''} onChange={(e) => setLine(i, { height_cm: e.target.value })} placeholder="cm" /></td>
              <td className="cell-in" style={{ width: 65 }}><Input inputMode="decimal" value={numText(l.weight_kg || '')} onChange={(e) => setLine(i, { weight_kg: e.target.value })} placeholder="kg" /></td>
              <td className="cell-in" style={{ width: 65 }}><Input inputMode="decimal" value={numText(l.shoe_size || '')} onChange={(e) => setLine(i, { shoe_size: e.target.value })} placeholder="EU" /></td>
              <td className="cell-in" style={{ width: 70 }}><Select value={l.skier_type || ''} placeholder="–" onChange={(e) => setLine(i, { skier_type: e.target.value })} title={SKIER_TYPES.find(([v]) => v === String(l.skier_type))?.[1]} options={SKIER_TYPES.map(([v, t]) => [v, t.split(' ')[1]])} /></td>
              <td style={{ width: 30 }}><button className="icon-btn" onClick={() => setR({ ...r, lines: r.lines.filter((_, k) => k !== i) })}><Trash2 size={15} /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="res-lines-foot mt">
        <Button size="sm" variant="quiet" icon={Plus} onClick={() => setR({ ...r, lines: [...r.lines, { person_name: r.lines.at(-1)?.person_name || '', category_id: '', quantity: 1 }] })}>Position hinzufügen</Button>
        {/* nur bei Fehlmenge sichtbar, gleicher Wortlaut wie die Rückfrage beim Speichern – gesperrt wird nichts (Überbuchung bleibt möglich) */}
        {short.length > 0 && (
          <span className="res-short" role="status"><AlertTriangle size={15} /> {short.map((cid) => `${catName(cid)}: ${need[cid]} benötigt, ${freeOf[cid]} frei`).join(' · ')}</span>
        )}
      </div>
      <div className="form-grid g4 mt">
        <Field label="Notiz" span={r.id ? 4 : 2}><Input value={r.notes} onChange={(e) => setR({ ...r, notes: e.target.value })} /></Field>
        {!r.id && <Field label="Anzahlung"><MoneyInput value={r.prepaid} ariaLabel="Anzahlung" onChange={(v) => setR({ ...r, prepaid: v })} /></Field>}
        {!r.id && <Field label="Zahlart"><Select value={r.prepaid_method} onChange={(e) => setR({ ...r, prepaid_method: e.target.value })} options={PAY_METHODS.filter(([k]) => k === r.prepaid_method || activePay(settings).includes(k))} /></Field>}
      </div>
    </Modal>
  );
}
