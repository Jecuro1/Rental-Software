import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { UserPlus, Download, PlusCircle, Users, Phone, Hotel, Mail } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi, useDebounced } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { customerName } from '../lib/format.js';
import { Button, Card, Spinner, Empty, Badge, PageHeader, SearchBox, Avatar, Menu } from '../components/ui.jsx';
import CustomerModal from '../components/CustomerModal.jsx';

export default function Customers() {
  const nav = useNavigate();
  const { can } = useAuth();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const { data, loading } = useApi('/customers', { q: dq, limit: 200 }, ['customers']);
  const [modal, setModal] = useState(false);

  const onKey = (e) => {
    if (e.key === 'Enter' && data?.length === 1) nav(`/kunden/${data[0].id}`);
  };

  return (
    <>
      <PageHeader title="Kunden" sub={data ? `${data.length}${data.length >= 200 ? '+' : ''} ${q ? 'Treffer' : 'Kunden'}` : ' '}>
        {can('manager') && <Menu items={[['CSV-Export', Download, () => api.download('/customers/export.csv')]]} />}
        <Button variant="primary" size="lg" icon={UserPlus} onClick={() => setModal(true)}>Neuer Kunde</Button>
      </PageHeader>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} onKeyDown={onKey} autoFocus placeholder="Name, Telefon, E-Mail, Hotel oder Kundennr. …" />
      </div>
      {loading && !data ? (
        <Spinner />
      ) : !data?.length ? (
        <Card>
          <Empty icon={Users} title="Kein Kunde gefunden">
            <Button variant="primary" icon={UserPlus} className="mt" onClick={() => setModal(true)}>Neuen Kunden anlegen</Button>
          </Empty>
        </Card>
      ) : (
        <div className="rows">
          {data.map((c) => (
            <div key={c.id} className={`row-card ${c.blocked ? 'danger' : ''}`} onClick={() => nav(`/kunden/${c.id}`)}>
              <Avatar name={customerName(c)} size={46} />
              <div className="row-main">
                <div className="row-title">
                  {customerName(c)}
                  {c.blocked ? <Badge color="red">gesperrt</Badge> : null}
                  {c.open_rentals > 0 && <Badge color="blue">{c.open_rentals} Verleih offen</Badge>}
                  {c.discount_percent > 0 && <Badge color="green">−{c.discount_percent} %</Badge>}
                </div>
                <div className="row-sub row gap wrap">
                  <span className="mono">{c.customer_no}</span>
                  {c.phone && <span className="row gap-s"><Phone size={13} />{c.phone}</span>}
                  {c.email && <span className="row gap-s"><Mail size={13} />{c.email}</span>}
                  {c.hotel && <span className="row gap-s"><Hotel size={13} />{c.hotel}</span>}
                  {c.company && <span>{c.company}</span>}
                </div>
              </div>
              <div className="row-meta small muted">
                {[c.height_cm && `${c.height_cm} cm`, c.weight_kg && `${c.weight_kg} kg`, c.shoe_size && `Schuh ${c.shoe_size}`].filter(Boolean).join(' · ')}
                <span>{[c.city, c.country].filter(Boolean).join(', ')}</span>
              </div>
              {!c.blocked && (
                <Button variant="primary" icon={PlusCircle} onClick={(e) => { e.stopPropagation(); nav(`/verleih/neu?customer=${c.id}`); }}>Verleih</Button>
              )}
            </div>
          ))}
        </div>
      )}
      <CustomerModal open={modal} onClose={() => setModal(false)} onSaved={(c) => nav(`/kunden/${c.id}`)} />
    </>
  );
}
