import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { UserPlus, Download, PlusCircle, Users, Save, CalendarPlus, FileText, CalendarDays } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi, useDebounced, useMedia } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { useFKeys, useRowNav } from '../lib/fkeys.jsx';
import { customerName, fmtMoney, fmtDate, fmtPct, parsePct } from '../lib/format.js';
import { toDate, useNow } from '../lib/when.js';
import { Badge, SearchBox, StatusBadge, Tabs, Segmented, TBMenu, Kbd, Avatar, EmptyState, useToast, useConfirm } from '../components/ui.jsx';
import { CustomerFields, EMPTY_CUSTOMER, customerBody, discountProblem } from '../components/CustomerModal.jsx';
import { Who, DATE_HINT } from '../components/ListKit.jsx';

const LIMIT = 300;
/** Teile der Kundenakte, die nicht ins Formular gehören (Verlauf, Statistik) */
const HIST_KEYS = ['rentals', 'reservations', 'service_orders', 'depot', 'stats'];
const formOf = (d) => Object.fromEntries(Object.entries(d).filter(([k]) => !HIST_KEYS.includes(k)));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export default function Customers() {
  const nav = useNavigate();
  const now = useNow();
  const { id: routeId } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  // breite Bildschirme: Formular und Verlauf nebeneinander, sonst Reiter
  const wide = useMedia('(min-width: 1680px) and (min-height: 860px)');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('all');
  const dq = useDebounced(q);
  const { data, loading: listLoading, reload: reloadList } = useApi('/customers', { q: dq, limit: LIMIT }, ['customers']);
  const all = useMemo(() => data || [], [data]);
  const rows = useMemo(() => all.filter((c) => (filter === 'open' ? c.open_rentals > 0 : filter === 'blocked' ? c.blocked : true)), [all, filter]);
  const [sel, setSel] = useState(routeId ? Number(routeId) : null);
  const [isNew, setIsNew] = useState(false);
  const { data: detail, setData: setDetail } = useApi(sel && !isNew ? `/customers/${sel}` : null, null, ['customers', 'rentals', 'reservations']);
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState('');
  const [tab, setTab] = useState('base');
  const tabFor = useRef(null); // Kunde, für den der Startreiter schon gewählt wurde
  const [busy, setBusy] = useState(false);
  const [badDate, setBadDate] = useState(false); // Geburtsdatum unlesbar → Speichern meldet „Datum prüfen“
  const [fieldsKey, setFieldsKey] = useState(0); // neu aufbauen = getippten Datums-Text verwerfen (Wert selbst ist unverändert)

  useEffect(() => {
    if (routeId && Number(routeId) !== sel) {
      setIsNew(false);
      setSel(Number(routeId));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeId]);

  useEffect(() => {
    if (!sel && !isNew && rows.length && !routeId) setSel(rows[0].id);
  }, [rows, sel, isNew, routeId]);

  const dirty = form && JSON.stringify(form) !== saved;
  // unlesbares Geburtsdatum zählt als offene Eingabe: Kopf zeigt Verwerfen/Speichern, Wechsel fragt nach
  const editing = dirty || badDate;

  /*
   * Formular aus der Akte befüllen – beim ersten Laden, bei einem anderen Kunden und solange nichts geändert ist.
   * Die Akte lädt live neu (jeder Verleih, jede Rückgabe, jede Kundenänderung an einer anderen Kasse): Sind Eingaben
   * offen, bleiben sie stehen; nur unberührte Felder übernehmen den neuen Stand, „Verwerfen“ führt zum neuesten Stand.
   * Verlauf und Statistik lesen direkt aus der Akte und bleiben immer aktuell.
   */
  const loadedId = useRef(null);
  useEffect(() => {
    if (!detail || isNew || detail.id !== sel) return; // Akte des vorher gewählten Kunden, der neue lädt noch
    const c = formOf(detail);
    if (!dirty || c.id !== loadedId.current || form?.id !== c.id) {
      loadedId.current = c.id;
      setForm(c);
      setSaved(JSON.stringify(c));
      return;
    }
    const prev = JSON.parse(saved);
    setForm(Object.fromEntries(Object.keys({ ...c, ...form }).map((k) => [k, same(form[k], prev[k]) ? c[k] : form[k]])));
    setSaved(JSON.stringify(c));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, isNew]);

  const select = async (id) => {
    if (id === sel && !isNew) return;
    if (editing && !(await confirm({ title: 'Änderungen verwerfen?', message: 'Die Änderungen am Kunden sind noch nicht gespeichert.', ok: 'Verwerfen', danger: true }))) return;
    if (badDate) setFieldsKey((k) => k + 1);
    setIsNew(false);
    setSel(id);
    nav(`/kunden/${id}`, { replace: true });
  };

  const newCustomer = async () => {
    if (editing && !(await confirm({ title: 'Änderungen verwerfen?', message: 'Die Änderungen am Kunden sind noch nicht gespeichert.', ok: 'Verwerfen', danger: true }))) return;
    if (badDate) setFieldsKey((k) => k + 1);
    setIsNew(true);
    setTab('base');
    tabFor.current = null;
    setForm({ ...EMPTY_CUSTOMER, last_name: q && !/\d/.test(q) ? q : '' });
    setSaved('');
    setTimeout(() => document.querySelector('.cust-frm input')?.focus(), 30);
  };

  /*
   * Auswahl folgt der Suche: Wer Suchbegriff oder Filter ändert, sieht rechts den ersten Treffer – sonst stünde links
   * „Gruber“ und rechts würde still ein anderer Kunde bearbeitet und gespeichert.
   * Gewechselt wird nur, wenn sich Suche/Filter seit der letzten Auswahl geändert haben (pickedFor). Unberührt bleiben:
   * Kundenakte per Direktlink (Theke „Akte“, Vertrag, Strg+K – auch wenn der Kunde nicht unter den 300 zuletzt
   * geänderten ist), ein gerade angelegter Kunde, Neuladen im Hintergrund und ungespeicherte Änderungen.
   */
  const pickedFor = useRef(`${dq}|${filter}`);
  const enterPending = useRef(false); // Enter im Suchfeld, während die Treffer noch laden
  useEffect(() => {
    if (!data || dq !== q) return; // Treffer gehören noch nicht zum getippten Begriff
    const k = `${dq}|${filter}`;
    if (enterPending.current) {
      enterPending.current = false;
      pickedFor.current = k;
      if (!rows.length) {
        if (q.trim()) newCustomer();
      } else if (isNew || !rows.some((r) => r.id === sel)) select(rows[0].id);
      return;
    }
    if (k === pickedFor.current || isNew || editing) return;
    pickedFor.current = k;
    if ((dq || filter !== 'all') && rows.length && !rows.some((r) => r.id === sel)) {
      setSel(rows[0].id);
      nav(`/kunden/${rows[0].id}`, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, filter, editing, isNew]);

  const save = async () => {
    if (badDate) {
      // Grund nennen und ins Feld springen (F9 direkt im Feld: kurz verlassen, damit der Rahmen das Feld markiert)
      setTab('base');
      setTimeout(() => {
        const el = document.querySelector('.cust-card .cc-form input.date-de');
        if (!el) return;
        if (document.activeElement === el) el.blur();
        el.focus();
        el.select();
      }, 0);
      return toast.error(DATE_HINT);
    }
    if (!form?.last_name) {
      setTab('base');
      return toast.error('Nachname fehlt');
    }
    if (discountProblem(form.discount_percent)) {
      setTab('base');
      return toast.error(discountProblem(form.discount_percent));
    }
    // Absicherung: Suche aktiv, der Kunde im Formular steht aber nicht unter den Treffern (z. B. während ungespeicherter
    // Änderungen gesucht) → nachfragen, damit nichts unbemerkt beim falschen Kunden landet
    if (!isNew && q.trim() && q === dq && data && !rows.some((r) => r.id === form.id)
      && !(await confirm({ title: 'Kunde nicht unter den Treffern', message: `${customerName(form)} passt nicht zur Suche „${q.trim()}“. Trotzdem bei diesem Kunden speichern?`, ok: 'Trotzdem speichern', focusCancel: true }))) return;
    setBusy(true);
    try {
      // gespeicherter Stand wird sofort zum Ausgangsstand (nicht erst über das Neuladen der Akte – das lässt offene Eingaben stehen)
      if (isNew) {
        const c = await api.post('/customers', customerBody(form));
        toast(`Kunde ${c.customer_no} angelegt`);
        loadedId.current = c.id;
        setForm(c);
        setSaved(JSON.stringify(c));
        setIsNew(false);
        setSel(c.id);
        nav(`/kunden/${c.id}`, { replace: true });
      } else {
        const c = await api.put(`/customers/${form.id}`, customerBody(form));
        const clean = formOf({ ...detail, ...c });
        setForm(clean);
        setSaved(JSON.stringify(clean));
        setDetail({ ...detail, ...c });
        toast('Kunde gespeichert');
      }
      pickedFor.current = `${dq}|${filter}`; // gespeicherter Kunde bleibt gewählt, auch wenn er nicht zur Suche passt
      reloadList();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const undo = () => {
    if (badDate) setFieldsKey((k) => k + 1); // auch ein nur getipptes, unlesbares Datum verwerfen
    if (isNew) {
      setIsNew(false);
      setForm(null);
    } else setForm(JSON.parse(saved));
  };
  const cid = !isNew && form?.id;
  const blocked = !!form?.blocked;
  const startRental = () => nav(`/?customer=${cid}`);
  const reserve = () => nav(`/reservierungen?neu=1&customer=${cid}`);

  useRowNav(rows, sel, (id) => select(id), null);
  // F9 Speichern · F10 Neu · F11 Nebenaktion · F12 Abbrechen (wie in allen Listen)
  useFKeys({
    // unlesbares Datum sperrt F9 nicht still – save() nennt den Grund und springt ins Feld
    F9: { label: 'Speichern', fn: save, disabled: !form || (!editing && !isNew) || busy },
    F10: { label: 'Neuer Kunde', fn: newCustomer },
    F11: { label: 'Verleih starten', fn: startRental, disabled: !cid || blocked || editing },
    F12: { label: isNew ? 'Abbrechen' : 'Änderungen verwerfen', fn: undo, disabled: !editing && !isNew }
  });

  // Enter im Suchfeld: gewählten Treffer behalten, sonst den ersten öffnen; keine Treffer → „{q}“ neu anlegen.
  // Laden die Treffer noch (Tippen + sofort Enter), erledigt das der Auswahl-Effekt, sobald sie da sind.
  const onSearchKey = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (!q.trim()) return; // ohne Suchbegriff bleibt der geöffnete Kunde (z. B. Akte per Direktlink)
    if (q !== dq || listLoading) {
      enterPending.current = true;
      return;
    }
    if (!rows.length) newCustomer();
    else if (isNew || !rows.some((r) => r.id === sel)) select(rows[0].id);
  };

  const st = detail?.stats;
  // Verlauf: Verträge und Reservierungen zusammen, neueste zuerst
  const hist = useMemo(() => {
    if (!detail) return [];
    return [
      ...detail.rentals.map((r) => ({ key: `v${r.id}`, kind: 'rental', go: `/vertraege/${r.id}`, no: r.contract_no, start: r.start_at, end: r.end_at, status: r.status, total: r.total, open: r.status === 'cancelled' ? 0 : r.total - r.paid, items: r.items })),
      ...detail.reservations.map((r) => ({ key: `r${r.id}`, kind: 'res', go: `/reservierungen?id=${r.id}`, no: r.reservation_no, start: r.start_at, end: r.end_at, status: r.status, total: r.estimated_total }))
    ].sort((a, b) => String(b.start).localeCompare(String(a.start)));
  }, [detail]);
  const running = detail?.rentals.filter((r) => ['active', 'partial'].includes(r.status)).length || 0;
  const overdue = detail?.rentals.filter((r) => ['active', 'partial'].includes(r.status) && toDate(r.end_at) < now).length || 0;
  const openRes = detail?.reservations.filter((r) => ['open', 'confirmed'].includes(r.status)).length || 0;
  /*
   * Startreiter (nur schmale Bildschirme mit Reitern): Hat der Kunde offene/überfällige Verträge oder offene Reservierungen,
   * zuerst der Verlauf – sonst stünden sie hinter „Stammdaten“ versteckt. Einmal je Kunde, nicht bei jedem Neuladen im
   * Hintergrund (sonst würde der gewählte Reiter weggerissen).
   */
  useEffect(() => {
    if (!detail || isNew || detail.id !== sel || tabFor.current === detail.id) return;
    tabFor.current = detail.id;
    setTab(running > 0 || openRes > 0 ? 'hist' : 'base');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail, isNew, sel]);
  const counts = { all: all.length, open: all.filter((c) => c.open_rentals > 0).length, blocked: all.filter((c) => c.blocked).length };
  const full = all.length < LIMIT; // Anzahlen nur, wenn die Liste vollständig geladen ist

  const histView = (
    <HistoryList rows={hist} now={now} onOpen={(h) => nav(h.go)} />
  );
  const facts = st && (
    <span className="cc-facts">{st.rentals} {st.rentals === 1 ? 'Verleih' : 'Verleihe'} · Umsatz <b>{fmtMoney(st.revenue)}</b> · Kunde seit {fmtDate(detail.created_at)}</span>
  );

  return (
    <div className="page fill">
      <div className="toolbar">
        <span className="title">Kunden</span>
        <Segmented value={filter} onChange={setFilter} items={[
          ['all', 'Alle', full ? counts.all : null],
          ['open', 'Offener Verleih', full ? counts.open : null],
          ['blocked', 'Gesperrt', full ? counts.blocked : null, 'red']
        ]} />
        <div className="tb-spacer" />
        <TBMenu items={[can('manager') && ['Kundenliste als CSV', Download, () => api.download('/customers/export.csv')]]} />
        <button type="button" className="btn btn-head" onClick={newCustomer}><UserPlus size={17} /> Neuer Kunde <Kbd>F10</Kbd></button>
      </div>

      <div className="cust-grid">
        <section className="card lst cust-list">
          <div className="lst-head">
            <SearchBox value={q} onChange={setQ} onKeyDown={onSearchKey} autoFocus placeholder="Name, Telefon, E-Mail, Hotel, Kd.-Nr. …" />
          </div>
          <div className="lst-scroll">
            <table className="table t2 lst-table">
              <thead><tr><th className="col-grow">Kunde</th><th className="num">Offen</th></tr></thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} className={`clickable ${sel === c.id && !isNew ? 'sel' : ''} ${c.blocked ? 'is-over' : ''}`} onClick={() => select(c.id)} onDoubleClick={() => !c.blocked && nav(`/?customer=${c.id}`)}>
                    <td className="cl-flex">
                      <Who name={customerName(c)} sub={[c.blocked && 'gesperrt', c.phone, c.hotel || c.city].filter(Boolean).join(' · ')} />
                    </td>
                    <td className="num">{c.open_rentals > 0 ? <span title={c.open_rentals === 1 ? '1 offener Vertrag' : `${c.open_rentals} offene Verträge`}><Badge color="blue">{c.open_rentals}</Badge></span> : ''}</td>
                  </tr>
                ))}
                {!rows.length && (
                  <tr className="empty-row">
                    <td colSpan={2}>
                      {q ? <EmptyState icon={Users} title="Kein Kunde gefunden"><button type="button" className="link-btn" onClick={newCustomer}>„{q}“ neu anlegen (Enter)</button></EmptyState>
                        : <EmptyState icon={Users} title={filter === 'all' ? 'Noch keine Kunden' : 'Keine Kunden in dieser Ansicht'}>{filter === 'all' ? 'Mit F10 den ersten Kunden anlegen' : 'Oben „Alle“ wählen'}</EmptyState>}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card cust-card">
          {form ? (
            <>
              <header className="cc-head">
                <Avatar name={isNew ? customerName(form) || 'Neu' : customerName(form)} size={46} />
                <div className="cc-who">
                  <b>{isNew ? customerName(form) || 'Neuer Kunde' : customerName(form)}</b>
                  {/* Ort steht schon in der Liste links und im Formular – hier nur Nummer und Telefon (bei 1366 sonst „Mü…“) */}
                  {(() => {
                    const sub = isNew ? 'wird beim Speichern angelegt' : [form.customer_no, form.phone].filter(Boolean).join(' · ');
                    return <span title={sub || undefined}>{sub}</span>;
                  })()}
                </div>
                <div className="cc-tags">
                  {blocked && <Badge color="red">gesperrt</Badge>}
                  {running > 0 && !isNew && (() => {
                    // überfällig rot wie überall sonst; bei Reitern führt der Chip zum Verlauf
                    const [color, text] = overdue > 0 ? ['red', `${overdue} überfällig`] : ['blue', `${running} offen`];
                    const title = `${running === 1 ? '1 offener Vertrag' : `${running} offene Verträge`}${overdue > 0 ? `, davon ${overdue} überfällig` : ''}`;
                    return wide ? <span title={title}><Badge color={color} dot={overdue > 0}>{text}</Badge></span> : (
                      <button type="button" className={`badge badge-${color} cc-chip-btn`} title={`${title} – Verlauf zeigen`} onClick={() => setTab('hist')}>
                        {overdue > 0 && <i className="dot" />}{text}
                      </button>
                    );
                  })()}
                  {parsePct(form.discount_percent) > 0 && <Badge color="green">−{fmtPct(parsePct(form.discount_percent))} % Stammrabatt</Badge>}
                </div>
                <div className="cc-acts">
                  {editing || isNew ? (
                    <>
                      <button type="button" className="btn btn-ghost" onClick={undo}>{isNew ? 'Abbrechen' : 'Verwerfen'} <Kbd>F12</Kbd></button>
                      <button type="button" className="btn btn-primary" disabled={busy} title={badDate ? DATE_HINT : undefined} onClick={save}><Save size={17} /> Speichern <Kbd>F9</Kbd></button>
                    </>
                  ) : cid && !blocked ? (
                    <>
                      <button type="button" className="btn btn-soft" onClick={reserve}><CalendarPlus size={17} /> Reservieren</button>
                      <button type="button" className="btn btn-primary" onClick={startRental}><PlusCircle size={17} /> Verleih starten <Kbd>F11</Kbd></button>
                    </>
                  ) : null}
                </div>
              </header>

              <form className={`cc-main ${wide ? 'is-wide' : ''}`} onSubmit={(e) => { e.preventDefault(); save(); }}>
                <button type="submit" hidden />
                {wide ? (
                  <>
                    <div className="cc-form scroll-fade">
                      <CustomerFields key={fieldsKey} c={form} set={setForm} autoFocus={false} onBadDate={setBadDate} />
                    </div>
                    {!isNew && (
                      <div className="cc-side">
                        <div className="cc-side-head"><h3>Verlauf <span>{hist.length}</span></h3>{facts}</div>
                        {histView}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="cc-tabs">
                      <Tabs value={isNew && tab === 'hist' ? 'base' : tab} onChange={setTab} tabs={[
                        ['base', 'Stammdaten'],
                        ['body', 'Körperdaten'],
                        ...(isNew ? [] : [['hist', 'Verlauf', hist.length]])
                      ]} />
                      {tab === 'hist' && !isNew && facts}
                    </div>
                    {tab === 'hist' && !isNew ? histView : (
                      <div className="cc-form scroll-fade">
                        <CustomerFields key={fieldsKey} c={form} set={setForm} autoFocus={false} part={tab === 'body' ? 'body' : 'base'} onBadDate={setBadDate} />
                      </div>
                    )}
                  </>
                )}
              </form>
            </>
          ) : (
            <EmptyState icon={Users} title="Kein Kunde gewählt">Links einen Kunden wählen oder mit F10 neu anlegen</EmptyState>
          )}
        </section>
      </div>
    </div>
  );
}

/** Verlauf eines Kunden: Verträge und Reservierungen, offene Beträge rot, Erledigtes gedämpft */
function HistoryList({ rows, now, onOpen }) {
  const span = (h) => `${fmtDate(h.start).slice(0, 6)} – ${fmtDate(h.end)}`;
  return (
    <div className="lst-scroll cc-hist">
      <table className="table t2 lst-table">
        <thead><tr><th className="col-grow">Vorgang</th><th>Status</th><th className="num">Betrag</th></tr></thead>
        <tbody>
          {rows.map((h) => {
            const isOpen = h.kind === 'rental' ? ['active', 'partial'].includes(h.status) : ['open', 'confirmed'].includes(h.status);
            const over = h.kind === 'rental' && isOpen && toDate(h.end) < now;
            return (
              <tr key={h.key} className={`clickable ${over ? 'is-over' : ''} ${isOpen ? '' : 'row-muted'}`} onClick={() => onOpen(h)} title={h.kind === 'rental' ? 'Vertrag öffnen' : 'Reservierung öffnen'}>
                <td className="cl-flex">
                  <div className="who">
                    <span className="hist-ico">{h.kind === 'rental' ? <FileText size={16} /> : <CalendarDays size={16} />}</span>
                    <div className="who-t">
                      <b className="c2-main mono">{h.no}</b>
                      <span className="c2-sub">{h.kind === 'rental' ? 'Vertrag' : 'Reservierung'} · {span(h)}{h.items ? ` · ${h.items} Artikel` : ''}</span>
                    </div>
                  </div>
                </td>
                <td className="nowrap">{over ? <Badge color="red" dot>Überfällig</Badge> : <StatusBadge status={h.status} />}</td>
                <td className="num nowrap">
                  <span className="c2-main">{fmtMoney(h.total)}</span>
                  <span className={`c2-sub ${h.open > 0.009 ? 'red' : ''}`}>{h.kind === 'res' ? 'geschätzt' : h.open > 0.009 ? `${fmtMoney(h.open)} offen` : h.status === 'cancelled' ? 'storniert' : 'bezahlt'}</span>
                </td>
              </tr>
            );
          })}
          {!rows.length && <tr className="empty-row"><td colSpan={3}><EmptyState icon={FileText} title="Noch keine Verträge oder Reservierungen" /></td></tr>}
        </tbody>
      </table>
    </div>
  );
}
