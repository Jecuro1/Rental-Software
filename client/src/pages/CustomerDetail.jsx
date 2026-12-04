import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Pencil, PlusCircle, CalendarPlus, Trash2, Wrench } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { customerName, fmtDate, fmtDateTime, fmtMoney, SKIER_TYPES } from '../lib/format.js';
import { Button, Card, Spinner, StatusBadge, Badge, Empty, useToast, useConfirm } from '../components/ui.jsx';
import CustomerModal from '../components/CustomerModal.jsx';
import { ReservationModal } from './Reservations.jsx';

export default function CustomerDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const toast = useToast();
  const confirm = useConfirm();
  const { can } = useAuth();
  const { data: c, reload } = useApi(`/customers/${id}`, null, ['customers', 'rentals', 'reservations', 'service', 'depot']);
  const [edit, setEdit] = useState(false);
  const [resv, setResv] = useState(null);
  if (!c) return <Spinner />;

  const del = async () => {
    if (!(await confirm({ message: 'Kunde löschen? Kunden mit Historie werden DSGVO-konform anonymisiert.', danger: true, ok: 'Löschen' }))) return;
    try {
      const r = await api.del(`/customers/${c.id}`);
      toast(r.anonymized ? 'Kunde anonymisiert' : 'Kunde gelöscht');
      nav('/kunden');
    } catch (e) {
      toast.error(e);
    }
  };

  const typeLabel = Object.fromEntries(SKIER_TYPES)[c.skier_type];

  return (
    <>
      <div className="page-head">
        <div>
          <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={() => nav(-1)}>Zurück</Button>
          <h1 className="row gap" style={{ marginTop: 6 }}>
            {customerName(c)} {c.blocked ? <Badge color="red">gesperrt</Badge> : null}
          </h1>
          <p>{c.customer_no} · Kunde seit {fmtDate(c.created_at)} · {c.stats.rentals} Verträge · Umsatz {fmtMoney(c.stats.revenue)}</p>
        </div>
        <div className="row gap wrap">
          <Button icon={Pencil} onClick={() => setEdit(true)}>Bearbeiten</Button>
          <Button icon={Wrench} onClick={() => nav(`/werkstatt?customer=${c.id}`)}>Serviceauftrag</Button>
          <Button icon={CalendarPlus} onClick={() => setResv({ customer: c })}>Reservieren</Button>
          <Button variant="primary" icon={PlusCircle} onClick={() => nav(`/verleih/neu?customer=${c.id}`)}>Verleih starten</Button>
          {can('manager') && <Button variant="danger" icon={Trash2} onClick={del} />}
        </div>
      </div>
      <div className="grid g3">
        <Card title="Kontakt">
          <dl className="col gap-s" style={{ margin: 0 }}>
            <Row k="Telefon" v={c.phone} />
            <Row k="E-Mail" v={c.email} />
            <Row k="Adresse" v={[c.street, [c.zip, c.city].filter(Boolean).join(' '), c.country].filter(Boolean).join(', ')} />
            <Row k="Unterkunft" v={c.hotel} />
            <Row k="Geburtsdatum" v={c.birth_date && fmtDate(c.birth_date)} />
            <Row k="Ausweis" v={c.id_document} />
            <Row k="DSGVO" v={c.gdpr_consent ? 'Einwilligung erteilt' : 'keine Einwilligung'} />
          </dl>
        </Card>
        <Card title="Körperdaten">
          <dl className="col gap-s" style={{ margin: 0 }}>
            <Row k="Größe" v={c.height_cm && `${c.height_cm} cm`} />
            <Row k="Gewicht" v={c.weight_kg && `${c.weight_kg} kg`} />
            <Row k="Schuhgröße" v={c.shoe_size} />
            <Row k="Sohlenlänge" v={c.sole_length_mm && `${c.sole_length_mm} mm`} />
            <Row k="Fahrertyp" v={typeLabel} />
            <Row k="Stammrabatt" v={c.discount_percent ? `${c.discount_percent} %` : null} />
          </dl>
        </Card>
        <Card title="Notizen">{c.notes ? <p style={{ whiteSpace: 'pre-wrap' }}>{c.notes}</p> : <span className="muted">–</span>}</Card>
      </div>

      <Card title="Verträge" className="mt-l" pad={false}>
        {!c.rentals.length && <Empty title="Noch keine Verträge" />}
        {c.rentals.map((r) => (
          <div key={r.id} className="list-item clickable" onClick={() => nav(`/vertraege/${r.id}`)}>
            <span className="mono">{r.contract_no}</span>
            <span className="grow">{fmtDateTime(r.start_at)} – {fmtDateTime(r.end_at)} · {r.items} Artikel</span>
            <StatusBadge status={r.status} />
            <b style={{ width: 100, textAlign: 'right' }}>{fmtMoney(r.total)}</b>
            {r.total - r.paid > 0.009 && <Badge color="red">offen {fmtMoney(r.total - r.paid)}</Badge>}
          </div>
        ))}
      </Card>

      <div className="grid g3 mt-l">
        <Card title="Reservierungen" pad={false}>
          {!c.reservations.length && <Empty title="Keine" />}
          {c.reservations.map((r) => (
            <div key={r.id} className="list-item"><span className="mono">{r.reservation_no}</span><span className="grow small">{fmtDate(r.start_at)} – {fmtDate(r.end_at)}</span><StatusBadge status={r.status} /></div>
          ))}
        </Card>
        <Card title="Service" pad={false}>
          {!c.service_orders.length && <Empty title="Keine" />}
          {c.service_orders.map((o) => (
            <div key={o.id} className="list-item"><span className="mono">{o.order_no}</span><span className="grow small">{o.equipment}</span><StatusBadge status={o.status} /></div>
          ))}
        </Card>
        <Card title="Skidepot" pad={false}>
          {!c.depot.length && <Empty title="Keine" />}
          {c.depot.map((d) => (
            <div key={d.id} className="list-item"><b>{d.code}</b><span className="grow small">{fmtDate(d.start_at)} {d.items}</span><Badge color={d.status === 'active' ? 'blue' : 'gray'}>{d.status === 'active' ? 'belegt' : 'beendet'}</Badge></div>
          ))}
        </Card>
      </div>
      <CustomerModal open={edit} customer={c} onClose={() => setEdit(false)} onSaved={reload} />
      <ReservationModal value={resv} onClose={() => setResv(null)} onSaved={reload} />
    </>
  );
}

function Row({ k, v }) {
  return (
    <div className="row between gap">
      <dt className="muted">{k}</dt>
      <dd style={{ margin: 0, textAlign: 'right' }}>{v || '–'}</dd>
    </div>
  );
}
