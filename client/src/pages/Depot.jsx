import { useState } from 'react';
import { Warehouse, Plus } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtMoney, fmtDate, customerName, toDateInput } from '../lib/format.js';
import { Button, Card, Field, Input, Modal, Badge, Spinner, useToast } from '../components/ui.jsx';
import CustomerPicker from '../components/CustomerPicker.jsx';
import PaymentBox from '../components/PaymentBox.jsx';

export default function Depot() {
  const toast = useToast();
  const { can } = useAuth();
  const { data } = useApi('/depot', null, ['depot']);
  const [slot, setSlot] = useState(null);
  const [form, setForm] = useState({});
  const [create, setCreate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  if (!data) return <Spinner />;
  const used = data.filter((s) => s.booking_id).length;
  const ql = q.toLowerCase();
  const visible = data.filter((s) => !ql || s.code.toLowerCase().includes(ql) || `${s.first_name || ''} ${s.last_name || ''}`.toLowerCase().includes(ql));

  const book = async (payment) => {
    if (!form.customer) return toast.error('Kunde wählen');
    setBusy(true);
    try {
      await api.post('/depot/book', { slot_id: slot.id, customer_id: form.customer.id, items: form.items, price: form.price, start_at: form.start_at, end_at: form.end_at || null, payment });
      toast(`Fach ${slot.code} vergeben`);
      setSlot(null);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  const end = async (payment) => {
    setBusy(true);
    try {
      await api.post(`/depot/${slot.booking_id}/end`, { payment });
      toast(`Fach ${slot.code} frei`);
      setSlot(null);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Skidepot</h1>
          <p>{used} von {data.length} Fächern belegt</p>
        </div>
        <div className="row gap">
          <Input placeholder="Fach oder Name suchen …" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: 240 }} />
          {can('manager') && <Button icon={Plus} onClick={() => setCreate({ prefix: 'D', from: data.length + 1, to: data.length + 10, season_price: 120, day_price: 6 })}>Fächer anlegen</Button>}
        </div>
      </div>
      <div className="depot-grid">
        {visible.map((s) => (
          <div key={s.id} className={`slot ${s.booking_id ? 'used' : ''}`} onClick={() => { setSlot(s); setForm({ price: s.season_price, start_at: toDateInput(new Date()) }); }}>
            <b>{s.code}</b>
            {s.booking_id ? (
              <>
                <span className="small strong">{customerName(s)}</span>
                <span className="muted small">{s.items}</span>
              </>
            ) : (
              <span className="muted small">frei · {fmtMoney(s.season_price)}</span>
            )}
          </div>
        ))}
      </div>

      <Modal open={!!slot} onClose={() => setSlot(null)} title={`Fach ${slot?.code}`} width={620}>
        {slot?.booking_id ? (
          <div className="col gap">
            <div className="strong" style={{ fontSize: 16 }}>{customerName(slot)}</div>
            <div className="muted">{slot.phone} · seit {fmtDate(slot.start_at)} {slot.end_at && `bis ${fmtDate(slot.end_at)}`}</div>
            <div>Inhalt: {slot.items || '–'}</div>
            <div>Preis {fmtMoney(slot.price)} · bezahlt {fmtMoney(slot.paid)}</div>
            <Card title="Auschecken / Fach freigeben">
              {slot.price - slot.paid > 0.009 ? (
                <PaymentBox due={Math.round((slot.price - slot.paid) * 100) / 100} busy={busy} onPay={end} />
              ) : (
                <Button variant="primary" loading={busy} onClick={() => end(null)}>Ausrüstung ausgegeben – Fach freigeben</Button>
              )}
            </Card>
          </div>
        ) : (
          <div className="col gap">
            <Field label="Kunde"><CustomerPicker value={form.customer} onChange={(c) => setForm({ ...form, customer: c })} autoFocus /></Field>
            <Field label="Inhalt"><Input value={form.items || ''} onChange={(e) => setForm({ ...form, items: e.target.value })} placeholder="z.B. 2 Paar Ski, 2 Paar Schuhe" /></Field>
            <div className="grid g3">
              <Field label="Von"><Input type="date" value={form.start_at} onChange={(e) => setForm({ ...form, start_at: e.target.value })} /></Field>
              <Field label="Bis (optional)"><Input type="date" value={form.end_at || ''} onChange={(e) => setForm({ ...form, end_at: e.target.value })} /></Field>
              <Field label="Preis €" hint={`Saison ${fmtMoney(slot?.season_price)} · Tag ${fmtMoney(slot?.day_price)}`}><Input type="number" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></Field>
            </div>
            <Card title="Bezahlen & vergeben">
              <PaymentBox due={Number(form.price) || 0} busy={busy} onPay={book} />
              <Button className="mt" variant="ghost" onClick={() => book(null)}>Ohne Zahlung vergeben</Button>
            </Card>
          </div>
        )}
      </Modal>

      <Modal open={!!create} onClose={() => setCreate(false)} title="Depotfächer anlegen" width={520}
        footer={<Button variant="primary" icon={Warehouse} onClick={async () => { await api.post('/depot/slots', create); setCreate(false); toast('Fächer angelegt'); }}>Anlegen</Button>}>
        {create && (
          <div className="grid g3">
            <Field label="Präfix"><Input value={create.prefix} onChange={(e) => setCreate({ ...create, prefix: e.target.value })} /></Field>
            <Field label="Von Nr."><Input type="number" value={create.from} onChange={(e) => setCreate({ ...create, from: e.target.value })} /></Field>
            <Field label="Bis Nr."><Input type="number" value={create.to} onChange={(e) => setCreate({ ...create, to: e.target.value })} /></Field>
            <Field label="Saisonpreis"><Input type="number" value={create.season_price} onChange={(e) => setCreate({ ...create, season_price: e.target.value })} /></Field>
            <Field label="Tagespreis"><Input type="number" value={create.day_price} onChange={(e) => setCreate({ ...create, day_price: e.target.value })} /></Field>
          </div>
        )}
      </Modal>
      {used === data.length && <Badge color="red">Depot voll</Badge>}
    </>
  );
}
