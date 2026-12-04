import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarPlus, Plus, Trash2, PlayCircle, BarChart3, Pencil, UserX, XCircle, MoreHorizontal } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi, useDebounced } from '../lib/hooks.js';
import { fmtMoney, fmtDateTime, fmtTime, customerName, toInput, addDays, daysBetween, toDateInput, SKIER_TYPES, PAY_METHODS } from '../lib/format.js';
import { useAuth } from '../lib/auth.jsx';
import { Button, Card, Field, Input, Select, Modal, StatusBadge, Spinner, Empty, Badge, useToast, useConfirm, PageHeader, SearchBox, FilterChips, Menu } from '../components/ui.jsx';
import CustomerPicker from '../components/CustomerPicker.jsx';

export default function Reservations() {
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState('upcoming');
  const [q, setQ] = useState('');
  const [showAvail, setShowAvail] = useState(false);
  const dq = useDebounced(q);
  const params = tab === 'upcoming' ? { q: dq } : tab === 'today' ? { q: dq, from: toDateInput(new Date()), to: toDateInput(new Date()) } : { q: dq, all: 1 };
  const { data, loading, reload } = useApi('/reservations', params, ['reservations']);
  const [edit, setEdit] = useState(null);

  const setStatus = async (r, status, msg) => {
    if (!(await confirm({ message: msg, danger: status !== 'confirmed' }))) return;
    try {
      await api.put(`/reservations/${r.id}`, { status });
      toast('Reservierung aktualisiert');
      reload();
    } catch (e) {
      toast.error(e);
    }
  };

  // nach Abholtag gruppieren
  const groups = [];
  for (const r of data || []) {
    const key = r.start_at.slice(0, 10);
    let g = groups.at(-1);
    if (!g || g.key !== key) groups.push((g = { key, rows: [] }));
    g.rows.push(r);
  }
  const todayKey = toDateInput(new Date());
  const tomorrowKey = toDateInput(addDays(new Date(), 1));
  const dayLabel = (k) => {
    const d = new Date(k + 'T12:00');
    const base = d.toLocaleDateString('de-AT', { weekday: 'long', day: 'numeric', month: 'long' });
    if (k === todayKey) return `Heute · ${base}`;
    if (k === tomorrowKey) return `Morgen · ${base}`;
    if (k < todayKey) return `Vergangen · ${base}`;
    return base;
  };

  return (
    <>
      <PageHeader title="Reservierungen" sub="Bei Abholung: „Ausgeben“ – alles wird in den Verleih übernommen.">
        <Button icon={BarChart3} onClick={() => setShowAvail(!showAvail)}>{showAvail ? 'Verfügbarkeit ausblenden' : 'Verfügbarkeit'}</Button>
        <Button variant="primary" size="lg" icon={CalendarPlus} onClick={() => setEdit({})}>Neue Reservierung</Button>
      </PageHeader>

      {showAvail && <div className="mb-l"><AvailabilityStrip /></div>}

      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Name, Nr., Hotel …" />
        <FilterChips items={[['upcoming', 'Offen & bestätigt'], ['today', 'Heute'], ['all', 'Alle']]} value={tab} onChange={setTab} />
      </div>

      {loading && !data ? (
        <Spinner />
      ) : !data?.length ? (
        <Card><Empty icon={CalendarPlus} title="Keine Reservierungen">
          <Button variant="primary" icon={CalendarPlus} className="mt" onClick={() => setEdit({})}>Neue Reservierung</Button>
        </Empty></Card>
      ) : (
        groups.map((g, gi) => (
          <div key={g.key} style={gi ? { marginTop: 24 } : null}>
            <div className={`group-label ${g.key === todayKey ? 'blue' : ''}`}>{dayLabel(g.key)} <span className="chip-count">{g.rows.length}</span></div>
            <div className="rows">
              {g.rows.map((r) => {
                const active = ['open', 'confirmed'].includes(r.status);
                return (
                  <div key={r.id} className={`row-card ${active ? '' : 'muted-row'}`} onClick={async () => active ? setEdit(await api.get(`/reservations/${r.id}`)) : r.rental_id && nav(`/vertraege/${r.rental_id}`)}>
                    <div className="time-box">{fmtTime(r.start_at)}</div>
                    <div className="row-main">
                      <div className="row-title">{customerName(r)} <StatusBadge status={r.status} /> <Badge>{r.source}</Badge></div>
                      <div className="row-sub">{r.summary || '–'}</div>
                      <div className="row-sub">
                        <span className="mono">{r.reservation_no}</span> · bis {fmtDateTime(r.end_at)}
                        {r.hotel ? ' · ' + r.hotel : ''}{r.phone ? ' · ' + r.phone : ''}
                      </div>
                    </div>
                    <div className="row-meta">
                      <b>{fmtMoney(r.estimated_total)}</b>
                      {r.prepaid > 0 && <span className="green small">Anzahlung {fmtMoney(r.prepaid)}</span>}
                    </div>
                    {active && (
                      <div className="row-actions" onClick={(e) => e.stopPropagation()}>
                        <Menu label="" icon={MoreHorizontal} items={[
                          ['Bearbeiten', Pencil, async () => setEdit(await api.get(`/reservations/${r.id}`))],
                          ['Nicht erschienen', UserX, () => setStatus(r, 'no_show', 'Als „nicht erschienen“ markieren?'), true],
                          ['Stornieren', XCircle, () => setStatus(r, 'cancelled', 'Reservierung stornieren?'), true]
                        ]} />
                        <Button variant="primary" size="lg" icon={PlayCircle} onClick={() => nav(`/verleih/neu?reservation=${r.id}`)}>Ausgeben</Button>
                      </div>
                    )}
                    {r.rental_id && <Button variant="ghost" onClick={(e) => { e.stopPropagation(); nav(`/vertraege/${r.rental_id}`); }}>Vertrag</Button>}
                  </div>
                );
              })}
            </div>
          </div>
        ))
      )}
      <ReservationModal value={edit} onClose={() => setEdit(null)} onSaved={reload} />
    </>
  );
}

/** Verfügbarkeit der nächsten 10 Tage je Kategorie */
function AvailabilityStrip() {
  const [rows, setRows] = useState(null);
  const { data: cats } = useApi('/categories', null, ['categories']);
  const load = () => {
    const days = [...Array(10)].map((_, i) => addDays(new Date(), i, 12));
    Promise.all(days.map((d) => api.get('/availability', { start: toInput(d), end: toInput(d) }))).then((res) =>
      setRows(days.map((d, i) => ({ day: d, cats: res[i] })))
    );
  };
  useEffect(load, []);
  if (!rows || !cats) return null;
  return (
    <Card title="Verfügbarkeit (frei je Tag)" pad={false}>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Kategorie</th>
              {rows.map((r, i) => (
                <th key={i} className="right">{r.day.toLocaleDateString('de-AT', { weekday: 'short', day: '2-digit' })}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows[0].cats.map((c) => (
              <tr key={c.id}>
                <td><span className="cat-chip" style={{ '--c': c.color }}>{c.name}</span></td>
                {rows.map((r, i) => {
                  const x = r.cats.find((y) => y.id === c.id);
                  const pct = x.total ? x.free / x.total : 0;
                  const color = pct <= 0 ? 'var(--red)' : pct < 0.25 ? 'var(--amber)' : 'var(--text)';
                  return (
                    <td key={i} className="right" style={{ color, fontWeight: pct < 0.25 ? 700 : 400 }} title={`${x.free} frei / ${x.reserved} reserviert / ${x.rented} verliehen`}>
                      {x.free}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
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
      <Field label="Kunde"><CustomerPicker value={r.customer} onChange={(c) => setR({ ...r, customer: c })} autoFocus /></Field>
      <div className="grid g4 mt">
        <Field label="Abholung"><Input type="datetime-local" value={r.start_at} onChange={(e) => setR({ ...r, start_at: e.target.value })} /></Field>
        <Field label="Rückgabe"><Input type="datetime-local" value={r.end_at} onChange={(e) => setR({ ...r, end_at: e.target.value })} /></Field>
        <Field label="Quelle"><Select value={r.source} onChange={(e) => setR({ ...r, source: e.target.value })} options={['Theke', 'Telefon', 'E-Mail', 'Hotel', 'Skischule', 'Online'].map((x) => [x, x])} /></Field>
        <Field label="Dauer"><div style={{ paddingTop: 8 }} className="strong">{daysBetween(r.start_at, r.end_at)} Tage</div></Field>
      </div>
      <h3 className="mt-l mb">Positionen</h3>
      {r.lines.map((l, i) => (
        <div key={i} className="row gap mb" style={{ alignItems: 'flex-end' }}>
          <Field label={i ? null : 'Person'} className="grow"><Input value={l.person_name || ''} onChange={(e) => setLine(i, { person_name: e.target.value })} placeholder="Name" /></Field>
          <Field label={i ? null : 'Kategorie'} className="grow"><Select placeholder="–" value={l.category_id || ''} onChange={(e) => setLine(i, { category_id: Number(e.target.value) })} options={(cats || []).filter((c) => c.active).map((c) => [c.id, c.name])} /></Field>
          <Field label={i ? null : 'Anz.'}><Input type="number" min="1" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} style={{ width: 64 }} /></Field>
          <Field label={i ? null : 'cm'}><Input type="number" value={l.height_cm || ''} onChange={(e) => setLine(i, { height_cm: e.target.value })} style={{ width: 70 }} /></Field>
          <Field label={i ? null : 'kg'}><Input type="number" value={l.weight_kg || ''} onChange={(e) => setLine(i, { weight_kg: e.target.value })} style={{ width: 70 }} /></Field>
          <Field label={i ? null : 'Schuh'}><Input type="number" step="0.5" value={l.shoe_size || ''} onChange={(e) => setLine(i, { shoe_size: e.target.value })} style={{ width: 70 }} /></Field>
          <Field label={i ? null : 'Typ'}><Select value={l.skier_type || ''} placeholder="–" onChange={(e) => setLine(i, { skier_type: e.target.value })} options={SKIER_TYPES.map(([v]) => [v, v])} style={{ width: 70 }} /></Field>
          <button className="icon-btn" onClick={() => setR({ ...r, lines: r.lines.filter((_, k) => k !== i) })}><Trash2 size={16} /></button>
        </div>
      ))}
      <Button size="sm" icon={Plus} onClick={() => setR({ ...r, lines: [...r.lines, { person_name: r.lines.at(-1)?.person_name || '', category_id: '', quantity: 1 }] })}>Position</Button>
      <div className="grid g3 mt-l">
        <Field label="Notiz" span={1}><Input value={r.notes} onChange={(e) => setR({ ...r, notes: e.target.value })} /></Field>
        {!r.id && <Field label="Anzahlung €"><Input type="number" value={r.prepaid} onChange={(e) => setR({ ...r, prepaid: e.target.value })} /></Field>}
        {!r.id && <Field label="Zahlart Anzahlung"><Select value={r.prepaid_method} onChange={(e) => setR({ ...r, prepaid_method: e.target.value })} options={PAY_METHODS} /></Field>}
      </div>
    </Modal>
  );
}
