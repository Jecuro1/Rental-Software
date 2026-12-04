import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Pencil, PlusCircle, CalendarPlus, Trash2, Wrench, Phone, Mail, Hotel, MapPin } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { customerName, fmtDate, fmtDateTime, fmtMoney, SKIER_TYPES } from '../lib/format.js';
import { Button, Card, Spinner, StatusBadge, Badge, Empty, useToast, useConfirm, Avatar, FilterChips, Menu } from '../components/ui.jsx';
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
  const [tab, setTab] = useState('overview');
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
  const openRentals = c.rentals.filter((r) => ['active', 'partial'].includes(r.status));
  const unpaid = c.rentals.filter((r) => r.status !== 'cancelled').reduce((s, r) => s + Math.max(0, r.total - r.paid), 0);

  const tabs = [
    ['overview', 'Übersicht'],
    ['rentals', 'Verträge', c.rentals.length],
    ['reservations', 'Reservierungen', c.reservations.length],
    ['service', 'Service', c.service_orders.length],
    ['depot', 'Skidepot', c.depot.length]
  ];

  const rentalRow = (r) => (
    <div key={r.id} className="row-card" onClick={() => nav(`/vertraege/${r.id}`)}>
      <div className="row-main">
        <div className="row-title">{fmtDate(r.start_at)} – {fmtDate(r.end_at)} <StatusBadge status={r.status} /></div>
        <div className="row-sub"><span className="mono">{r.contract_no}</span> · {r.items} Artikel</div>
      </div>
      <div className="row-meta">
        <b>{fmtMoney(r.total)}</b>
        {r.total - r.paid > 0.009 && <span className="red strong small">offen {fmtMoney(r.total - r.paid)}</span>}
      </div>
    </div>
  );

  return (
    <>
      <Button variant="ghost" size="sm" icon={ArrowLeft} onClick={() => nav(-1)}>Zurück</Button>
      <Card className="mt">
        <div className="row gap-l wrap" style={{ alignItems: 'center' }}>
          <Avatar name={customerName(c)} size={72} />
          <div className="grow">
            <h1 className="row gap" style={{ margin: 0 }}>
              {customerName(c)} {c.blocked ? <Badge color="red">gesperrt</Badge> : null}
              {c.discount_percent > 0 && <Badge color="green">Stammrabatt −{c.discount_percent} %</Badge>}
            </h1>
            <div className="row gap-l wrap muted mt-s">
              <span className="mono">{c.customer_no}</span>
              {c.phone && <a className="row gap-s" href={`tel:${c.phone}`}><Phone size={15} />{c.phone}</a>}
              {c.email && <a className="row gap-s" href={`mailto:${c.email}`}><Mail size={15} />{c.email}</a>}
              {c.hotel && <span className="row gap-s"><Hotel size={15} />{c.hotel}</span>}
              {(c.city || c.country) && <span className="row gap-s"><MapPin size={15} />{[c.city, c.country].filter(Boolean).join(', ')}</span>}
            </div>
          </div>
          <div className="row gap wrap">
            <Button icon={Pencil} onClick={() => setEdit(true)}>Bearbeiten</Button>
            <Menu
              items={[
                ['Reservieren', CalendarPlus, () => setResv({ customer: c })],
                ['Serviceauftrag', Wrench, () => nav(`/werkstatt?customer=${c.id}`)],
                can('manager') && ['Kunde löschen', Trash2, del, true]
              ]}
            />
            {!c.blocked && <Button variant="primary" size="lg" icon={PlusCircle} onClick={() => nav(`/verleih/neu?customer=${c.id}`)}>Verleih starten</Button>}
          </div>
        </div>
        <div className="stat-row mt-l">
          <Stat label="Verträge" value={c.stats.rentals} />
          <Stat label="Umsatz gesamt" value={fmtMoney(c.stats.revenue)} />
          <Stat label="Gerade ausgeliehen" value={openRentals.length} tone={openRentals.length ? 'blue' : null} />
          <Stat label="Offener Betrag" value={fmtMoney(unpaid)} tone={unpaid > 0.009 ? 'red' : null} />
          <Stat label="Kunde seit" value={fmtDate(c.created_at)} />
        </div>
      </Card>

      <div className="mt-l mb">
        <FilterChips items={tabs} value={tab} onChange={setTab} />
      </div>

      {tab === 'overview' && (
        <>
          {openRentals.length > 0 && (
            <>
              <div className="group-label">Gerade ausgeliehen</div>
              <div className="rows mb-l">{openRentals.map(rentalRow)}</div>
            </>
          )}
          <div className="grid g3">
            <Card title="Körperdaten">
              <dl className="col gap-s" style={{ margin: 0 }}>
                <Row k="Größe" v={c.height_cm && `${c.height_cm} cm`} />
                <Row k="Gewicht" v={c.weight_kg && `${c.weight_kg} kg`} />
                <Row k="Schuhgröße" v={c.shoe_size} />
                <Row k="Sohlenlänge" v={c.sole_length_mm && `${c.sole_length_mm} mm`} />
                <Row k="Fahrertyp" v={typeLabel} />
              </dl>
            </Card>
            <Card title="Kontakt">
              <dl className="col gap-s" style={{ margin: 0 }}>
                <Row k="Adresse" v={[c.street, [c.zip, c.city].filter(Boolean).join(' '), c.country].filter(Boolean).join(', ')} />
                <Row k="Geburtsdatum" v={c.birth_date && fmtDate(c.birth_date)} />
                <Row k="Ausweis" v={c.id_document} />
                <Row k="Firma" v={c.company} />
                <Row k="DSGVO" v={c.gdpr_consent ? 'Einwilligung erteilt' : 'keine Einwilligung'} />
              </dl>
            </Card>
            <Card title="Notizen">{c.notes ? <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{c.notes}</p> : <span className="muted">Keine Notizen</span>}</Card>
          </div>
        </>
      )}

      {tab === 'rentals' && (c.rentals.length ? <div className="rows">{c.rentals.map(rentalRow)}</div> : <Card><Empty title="Noch keine Verträge" /></Card>)}

      {tab === 'reservations' && (
        c.reservations.length ? (
          <div className="rows">
            {c.reservations.map((r) => (
              <div key={r.id} className="row-card" onClick={() => ['open', 'confirmed'].includes(r.status) && nav(`/verleih/neu?reservation=${r.id}`)}>
                <div className="row-main">
                  <div className="row-title">{fmtDateTime(r.start_at)} – {fmtDate(r.end_at)} <StatusBadge status={r.status} /></div>
                  <div className="row-sub mono">{r.reservation_no}</div>
                </div>
                {['open', 'confirmed'].includes(r.status) && <Button variant="primary">Ausgeben</Button>}
              </div>
            ))}
          </div>
        ) : <Card><Empty title="Keine Reservierungen" /></Card>
      )}

      {tab === 'service' && (
        c.service_orders.length ? (
          <div className="rows">
            {c.service_orders.map((o) => (
              <div key={o.id} className="row-card" onClick={() => nav('/werkstatt')}>
                <div className="row-main">
                  <div className="row-title">{o.equipment || 'Serviceauftrag'} <StatusBadge status={o.status} /></div>
                  <div className="row-sub"><span className="mono">{o.order_no}</span> · {fmtDate(o.created_at)}</div>
                </div>
                {o.total != null && <div className="row-meta"><b>{fmtMoney(o.total)}</b></div>}
              </div>
            ))}
          </div>
        ) : <Card><Empty title="Keine Serviceaufträge" /></Card>
      )}

      {tab === 'depot' && (
        c.depot.length ? (
          <div className="rows">
            {c.depot.map((d) => (
              <div key={d.id} className="row-card" onClick={() => nav('/depot')}>
                <div className="avatar-c" style={{ width: 46, height: 46, background: 'var(--primary-soft)', color: 'var(--primary)', borderRadius: 12 }}>{d.code}</div>
                <div className="row-main">
                  <div className="row-title">Fach {d.code} <Badge color={d.status === 'active' ? 'blue' : 'gray'}>{d.status === 'active' ? 'belegt' : 'beendet'}</Badge></div>
                  <div className="row-sub">seit {fmtDate(d.start_at)} · {d.items}</div>
                </div>
              </div>
            ))}
          </div>
        ) : <Card><Empty title="Kein Skidepot" /></Card>
      )}

      <CustomerModal open={edit} customer={c} onClose={() => setEdit(false)} onSaved={reload} />
      <ReservationModal value={resv} onClose={() => setResv(null)} onSaved={reload} />
    </>
  );
}

function Stat({ label, value, tone }) {
  return (
    <div className="stat-box">
      <div className="muted small">{label}</div>
      <b className={tone || ''}>{value}</b>
    </div>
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
