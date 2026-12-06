import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarPlus, CalendarDays, Plus, Trash2, PlayCircle, BarChart3, Pencil, UserX, XCircle, CheckCircle2, FileText } from 'lucide-react';
import { useFKeys, useRowNav } from '../lib/fkeys.jsx';
import { useLive } from '../lib/live.jsx';
import { api } from '../lib/api.js';
import { useApi, useDebounced } from '../lib/hooks.js';
import { fmtMoney, fmtDateTime, fmtTime, fmtWeekday, customerName, toInput, addDays, daysBetween, toDateInput, SKIER_TYPES, PAY_METHODS } from '../lib/format.js';
import { useAuth } from '../lib/auth.jsx';
import { Button, Card, Input, Select, Modal, StatusBadge, useToast, useConfirm, SearchBox, Segmented, TB, EmptyState } from '../components/ui.jsx';
import CustomerPicker from '../components/CustomerPicker.jsx';

const DAY_FILTERS = [['today', 'Heute'], ['tomorrow', 'Morgen'], ['week', '7 Tage'], ['open', 'Alle offenen'], ['all', 'Alle inkl. erledigt']];

export default function Reservations() {
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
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
    if (filter === 'today') return list.filter((r) => d(r) <= todayKey);
    if (filter === 'tomorrow') return list.filter((r) => d(r) === tomorrowKey);
    if (filter === 'week') return list.filter((r) => d(r) <= weekKey);
    return list;
  }, [data, filter, todayKey, tomorrowKey, weekKey]);
  const counts = useMemo(() => {
    const list = data || [];
    const d = (r) => r.start_at.slice(0, 10);
    const active = (r) => ['open', 'confirmed'].includes(r.status);
    // „Heute“ zeigt heutige und überfällige Abholungen – angezeigt getrennt: heute (wie die Statusleiste) + rot überfällig
    return {
      today: list.filter((r) => d(r) === todayKey && active(r)).length,
      late: list.filter((r) => d(r) < todayKey && active(r)).length,
      tomorrow: list.filter((r) => d(r) === tomorrowKey).length
    };
  }, [data, todayKey, tomorrowKey]);

  useEffect(() => {
    if (rows.length && !rows.some((r) => r.id === sel) && !params.get('id')) setSel(rows[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  const active = cur && ['open', 'confirmed'].includes(cur.status);
  const setStatus = async (status, msg) => {
    if (!(await confirm({ message: msg, danger: status !== 'confirmed' }))) return;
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

  useRowNav(rows, sel, setSel, (r) => ['open', 'confirmed'].includes(r.status) && nav(`/?reservation=${r.id}`));
  useFKeys({
    F9: { label: 'Ausgeben', fn: issue, disabled: !active },
    F10: { label: 'Neue Reservierung', fn: () => setEdit({}) },
    F11: { label: 'Bearbeiten', fn: editCur, disabled: !active },
    F12: { label: showAvail ? 'Verfügbarkeit aus' : 'Verfügbarkeit ein', fn: () => setShowAvail((v) => !v) },
  });

  return (
    <div className="page fill">
      <div className="toolbar">
        <span className="title"><CalendarDays size={18} /> Reservierungen</span>
        <div className="vsep" />
        <TB icon={CalendarPlus} fk="F10" onClick={() => setEdit({})}>Neue Reservierung</TB>
        <TB icon={Pencil} fk="F11" disabled={!active} onClick={editCur}>Bearbeiten</TB>
        <TB icon={CheckCircle2} disabled={!cur || cur.status !== 'open'} onClick={() => setStatus('confirmed', 'Reservierung bestätigen?')}>Bestätigen</TB>
        <TB icon={UserX} disabled={!active} onClick={() => setStatus('no_show', 'Als „nicht erschienen“ markieren?')}>Nicht erschienen</TB>
        <TB icon={XCircle} tone="danger" disabled={!active} onClick={() => setStatus('cancelled', 'Reservierung stornieren?')}>Storno</TB>
        <div className="vsep" />
        <TB icon={BarChart3} fk="F12" className={showAvail ? 'on' : ''} onClick={() => setShowAvail(!showAvail)}>Verfügbarkeit</TB>
      </div>

      <div className={`res-grid ${showAvail ? 'with-avail' : ''}`}>
        <Card className="fill res-list" pad={false} title={`Abholungen · ${rows.length}`} icon={CalendarDays}
          actions={<Segmented value={filter} onChange={setFilter} items={DAY_FILTERS.map(([v, l]) => v === 'today'
            ? [v, l, counts.today, null, counts.late > 0 && <span className="n red">+{counts.late}</span>, counts.late > 0 ? `${counts.today} heute, ${counts.late} überfällig (Abholung vor heute)` : undefined]
            : [v, l, v === 'tomorrow' ? counts.tomorrow : null])} />}>
          <div className="list-filter"><SearchBox value={q} onChange={setQ} placeholder="Name, Res.-Nr., Hotel …  (↑ ↓ wählen, Enter = Ausgeben)" /></div>
          <table className="table t2">
            <thead>
              <tr><th>Abholung</th><th>Kunde</th><th>Positionen</th><th>Status</th><th className="num">Betrag</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const d = r.start_at.slice(0, 10);
                const isActive = ['open', 'confirmed'].includes(r.status);
                const late = isActive && d < todayKey;
                return (
                  <tr key={r.id} className={`clickable ${sel === r.id ? 'sel' : ''} ${!isActive ? 'row-muted' : late ? 'row-late' : ''}`} onClick={() => setSel(r.id)} onDoubleClick={() => isActive && nav(`/?reservation=${r.id}`)}>
                    <td className="nowrap" title={late ? 'Abholung überfällig' : undefined}>
                      <span className="c2-main">{d === todayKey ? <b>heute {fmtTime(r.start_at)}</b> : d === tomorrowKey ? <>morgen {fmtTime(r.start_at)}</> : fmtWeekday(r.start_at) + ' ' + fmtTime(r.start_at)}</span>
                      <span className="c2-sub">bis {fmtDateTime(r.end_at)}</span>
                    </td>
                    <td>
                      <b className="c2-main">{customerName(r)}</b>
                      <span className="c2-sub">{[r.reservation_no, r.hotel, r.source].filter(Boolean).join(' · ')}</span>
                    </td>
                    <td style={{ maxWidth: 0, width: '100%', minWidth: 160 }} title={r.summary}>
                      <span className="c2-main">{r.summary || '–'}</span>
                      <span className="c2-sub">{r.qty} Artikel</span>
                    </td>
                    <td className="nowrap"><StatusBadge status={r.status} /></td>
                    <td className="num nowrap">
                      <span className="c2-main">{fmtMoney(r.estimated_total)}</span>
                      {r.prepaid > 0 && <span className="c2-sub green">{fmtMoney(r.prepaid)} angezahlt</span>}
                    </td>
                  </tr>
                );
              })}
              {!rows.length && <tr className="empty-row"><td colSpan={5}>{loading ? 'Lade …' : <EmptyState icon={CalendarDays} title="Keine Reservierungen in diesem Zeitraum">Mit F10 eine neue Reservierung anlegen</EmptyState>}</td></tr>}
            </tbody>
          </table>
        </Card>

        <Card className="fill res-detail" title={cur ? <span className="mono" title="Reservierung">{cur.reservation_no}</span> : 'Reservierung'} icon={CalendarPlus}
          actions={cur && <StatusBadge status={cur.status} />}>
          {!cur ? (
            <EmptyState icon={CalendarPlus} title="Keine Reservierung gewählt">Links eine Reservierung wählen oder mit F10 neu anlegen</EmptyState>
          ) : (
            <>
              <div className="frm one">
                <label>Kunde</label><div className="val"><button className="link-btn" onClick={() => nav(`/kunden/${cur.customer.id}`)}>{customerName(cur.customer)}</button></div>
                <label>Telefon</label><div className="val">{cur.customer.phone || '–'}</div>
                <label>Hotel</label><div className="val">{cur.customer.hotel || '–'}</div>
                <label>Abholung</label><div className="val">{fmtWeekday(cur.start_at)} {fmtTime(cur.start_at)}</div>
                <label>Rückgabe</label><div className="val">{fmtWeekday(cur.end_at)} {fmtTime(cur.end_at)} <span className="muted small">({daysBetween(cur.start_at, cur.end_at)} Tg.)</span></div>
                <label>Quelle</label><div className="val">{cur.source}</div>
                {cur.notes && <><label>Notiz</label><div className="val amber">{cur.notes}</div></>}
              </div>
              <table className="table mt">
                <thead><tr><th>Person</th><th>Kategorie</th><th className="num">Stk.</th></tr></thead>
                <tbody>
                  {cur.lines.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <span className="c2-main">{l.person_name || '–'}</span>
                        {(l.height_cm || l.weight_kg || l.shoe_size) && <span className="c2-sub">{[l.height_cm && `${l.height_cm} cm`, l.weight_kg && `${l.weight_kg} kg`, l.shoe_size && `Schuh ${l.shoe_size}`].filter(Boolean).join(' · ')}</span>}
                      </td>
                      <td className="nowrap"><span className="cat-chip" style={{ '--c': l.category_color }}>{l.category_name}</span></td>
                      <td className="num strong">{l.quantity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <table className="sum-tab mt">
                <tbody>
                  <tr><td>Geschätzter Preis</td><td>{fmtMoney(cur.estimated_total)}</td></tr>
                  <tr><td>Anzahlung</td><td className={cur.prepaid > 0 ? 'green' : 'muted'}>{fmtMoney(cur.prepaid || 0)}</td></tr>
                </tbody>
              </table>
              <div className="grow" />
              {active && <Button variant="primary" size="lg" className="mt w100" icon={PlayCircle} onClick={issue} title="Ausgeben (F9)">Ausgeben</Button>}
              {cur.rental_id && <Button size="lg" className="mt w100" icon={FileText} onClick={() => nav(`/vertraege/${cur.rental_id}`)}>Vertrag öffnen</Button>}
            </>
          )}
        </Card>

        {showAvail && <AvailabilityStrip />}
      </div>
      <ReservationModal value={edit} onClose={() => setEdit(null)} onSaved={() => { reload(); reloadCur(); }} />
    </div>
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
    <Card title={<>Verfügbarkeit <span className="muted head-sub">frei je Tag{rows?.[0] ? ` · ${rows[0].cats.length} Kategorien` : ''}</span></>} icon={BarChart3} pad={false} className="fill res-avail"
      actions={<><span className="legend-chip red"><i />ausgebucht</span><span className="legend-chip amber"><i />knapp</span></>}>
      {!rows ? <div className="muted center" style={{ padding: 20 }}>Lade …</div> : (
        <table className="table avail-table">
          <thead>
            <tr>
              <th>Kategorie</th>
              {rows.map((r, i) => {
                const we = [0, 6].includes(r.day.getDay());
                return <th key={i} className={`num ${we ? 'we' : ''}`}>{r.day.toLocaleDateString('de-AT', { weekday: 'short' })} {r.day.getDate()}.</th>;
              })}
            </tr>
          </thead>
          <tbody>
            {rows[0].cats.map((c) => (
              <tr key={c.id}>
                <td className="nowrap"><span className="cat-chip" style={{ '--c': c.color }}>{c.name}</span></td>
                {rows.map((r, i) => {
                  const x = r.cats.find((y) => y.id === c.id);
                  const pct = x.total ? x.free / x.total : 0;
                  const cls = x.free <= 0 ? 'av-red' : pct < 0.25 ? 'av-amber' : '';
                  return (
                    <td key={i} className={`num ${cls}`} title={`${x.free} frei / ${x.reserved} reserviert / ${x.rented} verliehen / ${x.total} gesamt`}>
                      {x.free}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}

export function ReservationModal({ value, onClose, onSaved }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { settings } = useAuth();
  const { data: cats } = useApi(value ? '/categories' : null);
  const [r, setR] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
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

  if (!r) return null;
  const setLine = (i, patch) => setR({ ...r, lines: r.lines.map((l, k) => (k === i ? { ...l, ...patch } : l)) });

  const save = async (force = false) => {
    if (!r.customer) return toast.error('Kunde wählen');
    const lines = r.lines.filter((l) => l.category_id);
    if (!lines.length) return toast.error('Mindestens eine Position');
    setBusy(true);
    try {
      const body = { customer_id: r.customer.id, start_at: r.start_at, end_at: r.end_at, source: r.source, notes: r.notes, lines, force, prepaid: Number(r.prepaid) || 0, prepaid_method: r.prepaid_method };
      const res = r.id ? await api.put(`/reservations/${r.id}`, body) : await api.post('/reservations', body);
      toast(`Reservierung ${res.reservation_no} gespeichert`);
      onSaved?.();
      onClose();
    } catch (e) {
      if (e.status === 409 && e.data?.short) {
        if (await confirm({ title: 'Nicht ausreichend verfügbar', message: e.data.short.join(' · ') + ' – trotzdem speichern (Überbuchung)?', ok: 'Trotzdem speichern', danger: true })) {
          setBusy(false);
          return save(true);
        }
      } else toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={r.id ? 'Reservierung bearbeiten' : 'Neue Reservierung'}
      width={900}
      footer={<><Button onClick={onClose}>Abbrechen</Button><Button variant="primary" loading={busy} onClick={() => save()}>Speichern</Button></>}
    >
      <div className="frm">
        <label>Kunde</label><div className="span3"><CustomerPicker value={r.customer} onChange={(c) => setR({ ...r, customer: c })} autoFocus /></div>
        <label>Abholung</label><Input type="datetime-local" value={r.start_at} onChange={(e) => setR({ ...r, start_at: e.target.value })} />
        <label>Rückgabe</label><Input type="datetime-local" value={r.end_at} onChange={(e) => setR({ ...r, end_at: e.target.value })} />
        <label>Quelle</label><Select value={r.source} onChange={(e) => setR({ ...r, source: e.target.value })} options={['Theke', 'Telefon', 'E-Mail', 'Hotel', 'Skischule', 'Online'].map((x) => [x, x])} />
        <label>Dauer</label><div className="val">{daysBetween(r.start_at, r.end_at)} Tage</div>
      </div>
      <div className="frm-sec mt">Positionen</div>
      <table className="table">
        <thead><tr><th>Person</th><th>Kategorie</th><th className="num">Stk.</th><th className="num">Größe</th><th className="num">Gewicht</th><th className="num">Schuh</th><th>Typ</th><th /></tr></thead>
        <tbody>
          {r.lines.map((l, i) => (
            <tr key={i}>
              <td className="cell-in"><Input value={l.person_name || ''} onChange={(e) => setLine(i, { person_name: e.target.value })} placeholder="Name" /></td>
              <td className="cell-in"><Select placeholder="–" value={l.category_id || ''} onChange={(e) => setLine(i, { category_id: Number(e.target.value) })} options={(cats || []).filter((c) => c.active).map((c) => [c.id, c.name])} /></td>
              <td className="cell-in" style={{ width: 60 }}><Input type="number" min="1" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} /></td>
              <td className="cell-in" style={{ width: 75 }}><Input type="number" value={l.height_cm || ''} onChange={(e) => setLine(i, { height_cm: e.target.value })} placeholder="cm" /></td>
              <td className="cell-in" style={{ width: 65 }}><Input type="number" value={l.weight_kg || ''} onChange={(e) => setLine(i, { weight_kg: e.target.value })} placeholder="kg" /></td>
              <td className="cell-in" style={{ width: 65 }}><Input type="number" step="0.5" value={l.shoe_size || ''} onChange={(e) => setLine(i, { shoe_size: e.target.value })} placeholder="EU" /></td>
              <td className="cell-in" style={{ width: 70 }}><Select value={l.skier_type || ''} placeholder="–" onChange={(e) => setLine(i, { skier_type: e.target.value })} options={SKIER_TYPES.map(([v]) => [v, v])} /></td>
              <td style={{ width: 30 }}><button className="icon-btn" onClick={() => setR({ ...r, lines: r.lines.filter((_, k) => k !== i) })}><Trash2 size={15} /></button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <Button size="sm" className="mt" icon={Plus} onClick={() => setR({ ...r, lines: [...r.lines, { person_name: r.lines.at(-1)?.person_name || '', category_id: '', quantity: 1 }] })}>Position hinzufügen</Button>
      <div className="frm mt">
        <label>Notiz</label><Input className="span3" value={r.notes} onChange={(e) => setR({ ...r, notes: e.target.value })} />
        {!r.id && <><label>Anzahlung</label><span className="money-in"><i>€</i><Input type="number" className="right" value={r.prepaid} onChange={(e) => setR({ ...r, prepaid: e.target.value })} /></span></>}
        {!r.id && <><label>Zahlart</label><Select value={r.prepaid_method} onChange={(e) => setR({ ...r, prepaid_method: e.target.value })} options={PAY_METHODS} /></>}
      </div>
    </Modal>
  );
}
