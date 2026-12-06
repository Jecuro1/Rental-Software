import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { UserPlus, Download, PlusCircle, Users, Save, CalendarPlus, FileText, CalendarDays } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi, useDebounced, useMedia } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { useFKeys, useRowNav } from '../lib/fkeys.jsx';
import { customerName, fmtMoney, fmtDate } from '../lib/format.js';
import { toDate, useNow } from '../lib/when.js';
import { Badge, SearchBox, StatusBadge, Tabs, Segmented, TBMenu, Kbd, Avatar, EmptyState, useToast, useConfirm } from '../components/ui.jsx';
import { CustomerFields, EMPTY_CUSTOMER } from '../components/CustomerModal.jsx';
import { Who } from '../components/ListKit.jsx';

const LIMIT = 300;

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
  const { data, reload: reloadList } = useApi('/customers', { q: dq, limit: LIMIT }, ['customers']);
  const all = useMemo(() => data || [], [data]);
  const rows = useMemo(() => all.filter((c) => (filter === 'open' ? c.open_rentals > 0 : filter === 'blocked' ? c.blocked : true)), [all, filter]);
  const [sel, setSel] = useState(routeId ? Number(routeId) : null);
  const [isNew, setIsNew] = useState(false);
  const { data: detail, setData: setDetail } = useApi(sel && !isNew ? `/customers/${sel}` : null, null, ['customers', 'rentals', 'reservations']);
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState('');
  const [tab, setTab] = useState('base');
  const [busy, setBusy] = useState(false);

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

  useEffect(() => {
    if (detail && !isNew) {
      const c = Object.fromEntries(Object.entries(detail).filter(([k]) => !['rentals', 'reservations', 'service_orders', 'depot', 'stats'].includes(k)));
      setForm(c);
      setSaved(JSON.stringify(c));
    }
  }, [detail, isNew]);

  const dirty = form && JSON.stringify(form) !== saved;

  const select = async (id) => {
    if (id === sel && !isNew) return;
    if (dirty && !(await confirm({ title: 'Änderungen verwerfen?', message: 'Die Änderungen am Kunden sind noch nicht gespeichert.', ok: 'Verwerfen', danger: true }))) return;
    setIsNew(false);
    setSel(id);
    nav(`/kunden/${id}`, { replace: true });
  };

  const newCustomer = async () => {
    if (dirty && !(await confirm({ title: 'Änderungen verwerfen?', message: 'Die Änderungen am Kunden sind noch nicht gespeichert.', ok: 'Verwerfen', danger: true }))) return;
    setIsNew(true);
    setTab('base');
    setForm({ ...EMPTY_CUSTOMER, last_name: q && !/\d/.test(q) ? q : '' });
    setSaved('');
    setTimeout(() => document.querySelector('.cust-frm input')?.focus(), 30);
  };

  const save = async () => {
    if (!form?.last_name) {
      setTab('base');
      return toast.error('Nachname fehlt');
    }
    setBusy(true);
    try {
      if (isNew) {
        const c = await api.post('/customers', form);
        toast(`Kunde ${c.customer_no} angelegt`);
        setIsNew(false);
        setSel(c.id);
        nav(`/kunden/${c.id}`, { replace: true });
      } else {
        const c = await api.put(`/customers/${form.id}`, form);
        setDetail({ ...detail, ...c });
        toast('Kunde gespeichert');
      }
      reloadList();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const undo = () => (isNew ? (setIsNew(false), setForm(null)) : setForm(JSON.parse(saved)));
  const cid = !isNew && form?.id;
  const blocked = !!form?.blocked;
  const startRental = () => nav(`/?customer=${cid}`);
  const reserve = () => nav(`/reservierungen?neu=1&customer=${cid}`);

  useRowNav(rows, sel, (id) => select(id), null);
  // F9 Speichern · F10 Neu · F11 Nebenaktion · F12 Abbrechen (wie in allen Listen)
  useFKeys({
    F9: { label: 'Speichern', fn: save, disabled: !form || (!dirty && !isNew) || busy },
    F10: { label: 'Neuer Kunde', fn: newCustomer },
    F11: { label: 'Verleih starten', fn: startRental, disabled: !cid || blocked || dirty },
    F12: { label: isNew ? 'Abbrechen' : 'Änderungen verwerfen', fn: undo, disabled: !dirty && !isNew }
  });

  const onSearchKey = (e) => {
    if (e.key === 'Enter' && !rows.length && q) newCustomer();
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
          ['open', 'Laufender Verleih', full ? counts.open : null],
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
              <thead><tr><th className="col-grow">Kunde</th><th className="num">Laufend</th></tr></thead>
              <tbody>
                {rows.map((c) => (
                  <tr key={c.id} className={`clickable ${sel === c.id && !isNew ? 'sel' : ''} ${c.blocked ? 'is-over' : ''}`} onClick={() => select(c.id)} onDoubleClick={() => !c.blocked && nav(`/?customer=${c.id}`)}>
                    <td className="cl-flex">
                      <Who name={customerName(c)} sub={[c.blocked && 'gesperrt', c.phone, c.hotel || c.city].filter(Boolean).join(' · ')} />
                    </td>
                    <td className="num">{c.open_rentals > 0 ? <span title={`${c.open_rentals} laufende Verträge`}><Badge color="blue">{c.open_rentals}</Badge></span> : ''}</td>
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
                  <span>
                    {isNew ? 'wird beim Speichern angelegt' : [form.customer_no, form.phone, form.city].filter(Boolean).join(' · ')}
                  </span>
                </div>
                <div className="cc-tags">
                  {blocked && <Badge color="red">gesperrt</Badge>}
                  {form.discount_percent > 0 && <Badge color="green">−{form.discount_percent} % Stammrabatt</Badge>}
                  {running > 0 && !isNew && <Badge color="blue">{running} laufend</Badge>}
                </div>
                <div className="cc-acts">
                  {dirty || isNew ? (
                    <>
                      <button type="button" className="btn btn-ghost" onClick={undo}>{isNew ? 'Abbrechen' : 'Verwerfen'} <Kbd>F12</Kbd></button>
                      <button type="button" className="btn btn-primary" disabled={busy} onClick={save}><Save size={17} /> Speichern <Kbd>F9</Kbd></button>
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
                      <CustomerFields c={form} set={setForm} autoFocus={false} />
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
                        <CustomerFields c={form} set={setForm} autoFocus={false} part={tab === 'body' ? 'body' : 'base'} />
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
