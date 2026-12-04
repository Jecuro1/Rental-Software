import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Trash2, Clock, Flame } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { fmtMoney, fmtDateTime, customerName, toInput, addDays } from '../lib/format.js';
import { Button, Card, Field, Input, Select, Modal, Badge, Tabs, useToast } from '../components/ui.jsx';
import CustomerPicker from '../components/CustomerPicker.jsx';
import PaymentBox from '../components/PaymentBox.jsx';

const COLS = [
  ['received', 'Angenommen'],
  ['in_progress', 'In Arbeit'],
  ['ready', 'Fertig / abholbereit'],
  ['picked_up', 'Abgeholt (heute)']
];

export default function Workshop() {
  const [params] = useSearchParams();
  const [kind, setKind] = useState('');
  const { data } = useApi('/service-orders', { all: 1, kind }, ['service']);
  const [edit, setEdit] = useState(null);
  const today = new Date().toDateString();

  useEffect(() => {
    const cid = params.get('customer');
    if (cid) api.get(`/customers/${cid}`).then((c) => setEdit({ customer: c }));
  }, [params]);

  const orders = (data || []).filter((o) => o.status !== 'cancelled' && (o.status !== 'picked_up' || new Date(o.done_at || o.created_at).toDateString() === today));

  const move = async (o, status) => {
    await api.put(`/service-orders/${o.id}`, { status });
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Werkstatt</h1>
          <p>Kundenservice (Ski-Service, Bindung, Schuhanpassung) und interne Wartung der Mietflotte. Karten per Drag & Drop verschieben.</p>
        </div>
        <div className="row gap">
          <Tabs tabs={[['', 'Alle'], ['customer', 'Kunden'], ['internal', 'Intern / Mietflotte']]} value={kind} onChange={setKind} />
          <Button variant="primary" icon={Plus} onClick={() => setEdit({})}>Neuer Auftrag</Button>
        </div>
      </div>
      <div className="kanban">
        {COLS.map(([status, label]) => {
          const list = orders.filter((o) => o.status === status);
          return (
            <div
              key={status}
              className="kanban-col"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                const id = Number(e.dataTransfer.getData('id'));
                const o = orders.find((x) => x.id === id);
                if (o && o.status !== status) move(o, status);
              }}
            >
              <h3>{label} <span className="tab-count">{list.length}</span></h3>
              {list.map((o) => {
                const late = o.due_at && new Date(o.due_at.replace(' ', 'T')) < new Date() && !['ready', 'picked_up'].includes(o.status);
                return (
                  <div key={o.id} className={`kanban-card ${o.priority ? 'prio' : ''}`} draggable onDragStart={(e) => e.dataTransfer.setData('id', o.id)} onClick={async () => setEdit(await api.get(`/service-orders/${o.id}`))}>
                    <div className="row between">
                      <span className="mono muted small">{o.order_no}</span>
                      {o.kind === 'internal' ? <Badge color="violet">Mietflotte</Badge> : o.priority ? <Badge color="red"><Flame size={12} /> Express</Badge> : null}
                    </div>
                    <div className="strong" style={{ marginTop: 4 }}>{o.kind === 'internal' ? o.equipment : customerName(o)}</div>
                    {o.kind !== 'internal' && <div className="small">{o.equipment}</div>}
                    <div className="muted small" style={{ marginTop: 4 }}>{o.work || o.notes}</div>
                    <div className="row between small" style={{ marginTop: 8 }}>
                      <span className={late ? 'red' : 'muted'}>{o.due_at ? <><Clock size={12} /> {fmtDateTime(o.due_at)}</> : ''}</span>
                      {o.total > 0 && <b className={o.paid >= o.total ? 'green' : ''}>{fmtMoney(o.total)}</b>}
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      <OrderModal value={edit} onClose={() => setEdit(null)} />
    </>
  );
}

function OrderModal({ value, onClose }) {
  const toast = useToast();
  const { data: types } = useApi(value ? '/service-types' : null);
  const [o, setO] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!value) return setO(null);
    setO({
      ...value,
      kind: value.kind || 'customer',
      customer: value.customer || (value.customer_id ? { id: value.customer_id, first_name: value.first_name, last_name: value.last_name, phone: value.phone } : null),
      due_at: value.due_at ? toInput(value.due_at) : toInput(addDays(new Date(), 1, 9)),
      lines: value.lines || []
    });
  }, [value]);
  if (!o) return null;

  const save = async (extra = {}) => {
    setBusy(true);
    try {
      const body = { ...o, ...extra, customer_id: o.customer?.id };
      if (o.id) await api.put(`/service-orders/${o.id}`, body);
      else await api.post('/service-orders', body);
      toast('Auftrag gespeichert');
      onClose();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  const total = o.lines.reduce((s, l) => s + (Number(l.price) || 0), 0);
  const open = Math.round((total - (o.paid || 0)) * 100) / 100;

  return (
    <Modal open onClose={onClose} title={o.id ? `Auftrag ${o.order_no}` : 'Neuer Serviceauftrag'} width={760}
      footer={<>
        {o.id && <Button variant="danger" onClick={() => save({ status: 'cancelled' })}>Stornieren</Button>}
        <div className="grow" />
        <Button onClick={onClose}>Abbrechen</Button>
        {o.id && o.status !== 'picked_up' && <Button onClick={() => save({ status: o.status === 'received' ? 'in_progress' : o.status === 'in_progress' ? 'ready' : 'picked_up' })}>
          {o.status === 'received' ? 'Starten' : o.status === 'in_progress' ? 'Fertig melden' : 'Abgeholt'}
        </Button>}
        <Button variant="primary" loading={busy} onClick={() => save()}>Speichern</Button>
      </>}>
      {!o.id && (
        <div className="segmented mb">
          <button className={o.kind === 'customer' ? 'active' : ''} onClick={() => setO({ ...o, kind: 'customer' })}>Kundenauftrag</button>
          <button className={o.kind === 'internal' ? 'active' : ''} onClick={() => setO({ ...o, kind: 'internal' })}>Mietflotte (intern)</button>
        </div>
      )}
      {o.kind === 'customer' ? (
        <Field label="Kunde"><CustomerPicker value={o.customer} onChange={(c) => setO({ ...o, customer: c })} /></Field>
      ) : (
        <Field label="Artikel-Barcode"><Input value={o.barcode || ''} onChange={(e) => setO({ ...o, barcode: e.target.value })} disabled={!!o.id} /></Field>
      )}
      <div className="grid g3 mt">
        <Field label="Ausrüstung"><Input value={o.equipment || ''} onChange={(e) => setO({ ...o, equipment: e.target.value })} placeholder="z.B. Atomic Redster 170 cm, rot" /></Field>
        <Field label="Fertig bis"><Input type="datetime-local" value={o.due_at} onChange={(e) => setO({ ...o, due_at: e.target.value })} /></Field>
        <Field label="Priorität"><label className="check" style={{ height: 36 }}><input type="checkbox" checked={!!o.priority} onChange={(e) => setO({ ...o, priority: e.target.checked ? 1 : 0 })} /> Express</label></Field>
      </div>
      <h3 className="mt-l mb">Leistungen</h3>
      <div className="row gap wrap mb">
        {(types || []).filter((t) => t.active).map((t) => (
          <Button key={t.id} size="sm" icon={Plus} onClick={() => setO({ ...o, lines: [...o.lines, { service_type_id: t.id, description: t.name, price: t.price }] })}>
            {t.name} · {fmtMoney(t.price)}
          </Button>
        ))}
      </div>
      {o.lines.map((l, i) => (
        <div key={i} className="row gap mb">
          <input type="checkbox" title="erledigt" checked={!!l.done} onChange={(e) => setO({ ...o, lines: o.lines.map((x, k) => (k === i ? { ...x, done: e.target.checked } : x)) })} />
          <Input value={l.description} onChange={(e) => setO({ ...o, lines: o.lines.map((x, k) => (k === i ? { ...x, description: e.target.value } : x)) })} />
          <Input type="number" value={l.price} onChange={(e) => setO({ ...o, lines: o.lines.map((x, k) => (k === i ? { ...x, price: e.target.value } : x)) })} style={{ width: 100 }} />
          <button className="icon-btn" onClick={() => setO({ ...o, lines: o.lines.filter((_, k) => k !== i) })}><Trash2 size={16} /></button>
        </div>
      ))}
      <Button size="sm" variant="ghost" icon={Plus} onClick={() => setO({ ...o, lines: [...o.lines, { description: '', price: 0 }] })}>Freie Position</Button>
      <Field label="Notizen" className="mt"><textarea className="input" value={o.notes || ''} onChange={(e) => setO({ ...o, notes: e.target.value })} /></Field>
      <div className="row between mt-l">
        <span className="big-num">{fmtMoney(total)}</span>
        {o.id && o.kind === 'customer' && open > 0.009 && (
          <div style={{ width: 340 }}><PaymentBox due={open} busy={busy} onPay={(p) => save({ payment: p })} /></div>
        )}
        {o.id && o.paid > 0 && open <= 0.009 && <Badge color="green">bezahlt</Badge>}
      </div>
    </Modal>
  );
}
