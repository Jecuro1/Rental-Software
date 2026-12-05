import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { UserPlus, Download, PlusCircle, Users, Save, CalendarPlus, RotateCcw } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi, useDebounced } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { useFKeys, useRowNav } from '../lib/fkeys.jsx';
import { customerName, fmtMoney, fmtDate, fmtDateTime } from '../lib/format.js';
import { Card, Badge, SearchBox, StatusBadge, TB, Tabs, useToast, useConfirm } from '../components/ui.jsx';
import { CustomerFields, EMPTY_CUSTOMER } from '../components/CustomerModal.jsx';

export default function Customers() {
  const nav = useNavigate();
  const { id: routeId } = useParams();
  const { can } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const { data, reload: reloadList } = useApi('/customers', { q: dq, limit: 300 }, ['customers']);
  const rows = useMemo(() => data || [], [data]);
  const [sel, setSel] = useState(routeId ? Number(routeId) : null);
  const [isNew, setIsNew] = useState(false);
  const { data: detail, setData: setDetail } = useApi(sel && !isNew ? `/customers/${sel}` : null, null, ['customers', 'rentals', 'reservations']);
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState('');
  const [tab, setTab] = useState('rentals');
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
    if (dirty && !(await confirm({ message: 'Änderungen am Kunden verwerfen?', ok: 'Verwerfen', danger: true }))) return;
    setIsNew(false);
    setSel(id);
    nav(`/kunden/${id}`, { replace: true });
  };

  const newCustomer = async () => {
    if (dirty && !(await confirm({ message: 'Änderungen am Kunden verwerfen?', ok: 'Verwerfen', danger: true }))) return;
    setIsNew(true);
    setForm({ ...EMPTY_CUSTOMER, last_name: q && !/\d/.test(q) ? q : '' });
    setSaved('');
    setTimeout(() => document.querySelector('.cust-frm input')?.focus(), 30);
  };

  const save = async () => {
    if (!form?.last_name) return toast.error('Nachname fehlt');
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
  useFKeys({
    F9: { label: 'Speichern', fn: save, disabled: !form || (!dirty && !isNew) || busy },
    F10: { label: 'Neuer Kunde', fn: newCustomer },
    F11: { label: 'Verleih starten', fn: startRental, disabled: !cid || blocked },
    F12: { label: 'Reservierung', fn: reserve, disabled: !cid || blocked },
  });

  const onSearchKey = (e) => {
    if (e.key === 'Enter' && !rows.length && q) newCustomer();
  };

  const st = detail?.stats;

  return (
    <div className="page fill">
      <div className="toolbar">
        <span className="title"><Users size={18} /> Kunden</span>
        <div className="vsep" />
        {/* gleiche Reihenfolge und Worte wie die Aktionsleiste unten (F9 → F12) */}
        <TB icon={Save} fk="F9" tone="primary" disabled={!form || (!dirty && !isNew) || busy} onClick={save}>Speichern</TB>
        <TB icon={RotateCcw} disabled={!dirty && !isNew} onClick={undo}>Verwerfen</TB>
        <TB icon={UserPlus} fk="F10" onClick={newCustomer}>Neuer Kunde</TB>
        <div className="vsep" />
        <TB icon={PlusCircle} fk="F11" disabled={!cid || blocked} onClick={startRental}>Verleih starten</TB>
        <TB icon={CalendarPlus} fk="F12" disabled={!cid || blocked} onClick={reserve}>Reservierung</TB>
        {can('manager') && (<><div className="vsep" /><TB icon={Download} onClick={() => api.download('/customers/export.csv')}>CSV-Export</TB></>)}
      </div>

      <div className="split cust-split">
        <Card title={`Kundenliste · ${rows.length}${rows.length >= 300 ? '+' : ''}`} icon={Users} className="fill cust-list" pad={false}>
          <div className="list-filter"><SearchBox value={q} onChange={setQ} onKeyDown={onSearchKey} autoFocus placeholder="Name, Telefon, E-Mail, Hotel, Kd.-Nr. …" /></div>
          <table className="table">
            <thead><tr><th>Kd.-Nr.</th><th>Name<span className="cl-sub-h"> · Hotel, Ort</span></th><th>Telefon</th><th>Hotel</th><th>Ort</th><th className="num" title="Laufende (offene) Verträge – Anzahl">Laufend</th></tr></thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className={`clickable ${sel === c.id && !isNew ? 'sel' : ''} ${c.blocked ? 'row-danger' : ''}`} onClick={() => select(c.id)} onDoubleClick={() => !c.blocked && nav(`/?customer=${c.id}`)}>
                  <td className="mono">{c.customer_no}</td>
                  <td className="strong cl-name">
                    {customerName(c)}{c.blocked ? ' ⛔' : ''}
                    {/* bei schmalem Bildschirm entfallen die Spalten Hotel/Ort – die Angaben stehen dann hier unter dem Namen */}
                    {(c.hotel || c.city) && <span className="cl-sub" title={[c.hotel, c.city].filter(Boolean).join(' · ')}>{[c.hotel, c.city].filter(Boolean).join(' · ')}</span>}
                  </td>
                  <td className="nowrap">{c.phone || ''}</td>
                  <td className="ellipsis" style={{ maxWidth: 130 }} title={c.hotel || undefined}>{c.hotel || ''}</td>
                  <td className="ellipsis" style={{ maxWidth: 110 }} title={c.city || undefined}>{c.city || ''}</td>
                  <td className="num">{c.open_rentals > 0 ? <span title={`${c.open_rentals} laufende Verträge`}><Badge color="blue">{c.open_rentals}</Badge></span> : ''}</td>
                </tr>
              ))}
              {!rows.length && <tr className="empty-row"><td colSpan={6}>{q ? <>Kein Kunde gefunden – <button className="link-btn" onClick={newCustomer}>„{q}“ neu anlegen (Enter)</button></> : 'Noch keine Kunden'}</td></tr>}
            </tbody>
          </table>
        </Card>

        <div className="cust-detail">
          <Card title={isNew ? 'Neuer Kunde' : form ? <span>Kunde <span className="mono">{form.customer_no}</span> · {customerName(form)}</span> : 'Kunde'} icon={Users}
            actions={<>
              {dirty && <Badge color="amber">geändert</Badge>}
              {blocked && <Badge color="red">gesperrt</Badge>}
              {form?.discount_percent > 0 && <Badge color="green">−{form.discount_percent} % Stammrabatt</Badge>}
            </>}>
            {form ? (
              <form onSubmit={(e) => { e.preventDefault(); save(); }}>
                <CustomerFields c={form} set={setForm} autoFocus={false} />
                <button type="submit" hidden />
              </form>
            ) : (
              <div className="muted center" style={{ padding: 30 }}>Kunde links wählen oder mit <span className="kbd">F10</span> neu anlegen.</div>
            )}
          </Card>

          {!isNew && detail && (
            <Card className="fill cust-hist" pad={false}
              title={<Tabs value={tab} onChange={setTab} tabs={[['rentals', 'Verträge', detail.rentals.length], ['reservations', 'Reservierungen', detail.reservations.length]]} />}
              actions={st && <span className="muted small">{st.rentals} Verleihe · Umsatz <b>{fmtMoney(st.revenue)}</b> · Kunde seit {fmtDate(detail.created_at)}</span>}>
              {tab === 'rentals' ? (
                <table className="table">
                  <thead><tr><th>Vertrag</th><th>Status</th><th>Ausgabe</th><th>Rückgabe</th><th className="num">Artikel</th><th className="num">Gesamt</th><th className="num">Offen</th></tr></thead>
                  <tbody>
                    {detail.rentals.map((r) => (
                      <tr key={r.id} className="clickable" onDoubleClick={() => nav(`/vertraege/${r.id}`)} onClick={() => nav(`/vertraege/${r.id}`)}>
                        <td className="mono">{r.contract_no}</td>
                        <td><StatusBadge status={r.status} /></td>
                        <td>{fmtDateTime(r.start_at)}</td>
                        <td>{fmtDateTime(r.end_at)}</td>
                        <td className="num">{r.items}</td>
                        <td className="num strong">{fmtMoney(r.total)}</td>
                        <td className={`num ${r.total - r.paid > 0.009 ? 'red strong' : 'muted'}`}>{r.total - r.paid > 0.009 ? fmtMoney(r.total - r.paid) : '–'}</td>
                      </tr>
                    ))}
                    {!detail.rentals.length && <tr className="empty-row"><td colSpan={7}>Noch keine Verträge</td></tr>}
                  </tbody>
                </table>
              ) : (
                <table className="table">
                  <thead><tr><th>Reservierung</th><th>Status</th><th>Von</th><th>Bis</th><th className="num">Geschätzt</th></tr></thead>
                  <tbody>
                    {detail.reservations.map((r) => (
                      <tr key={r.id} className="clickable" onClick={() => nav(`/reservierungen?id=${r.id}`)}>
                        <td className="mono">{r.reservation_no}</td>
                        <td><StatusBadge status={r.status} /></td>
                        <td>{fmtDateTime(r.start_at)}</td>
                        <td>{fmtDateTime(r.end_at)}</td>
                        <td className="num">{fmtMoney(r.estimated_total)}</td>
                      </tr>
                    ))}
                    {!detail.reservations.length && <tr className="empty-row"><td colSpan={5}>Keine Reservierungen</td></tr>}
                  </tbody>
                </table>
              )}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
