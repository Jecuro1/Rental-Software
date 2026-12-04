import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { UserPlus, Search, Download } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi, useDebounced } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { customerName, fmtDate } from '../lib/format.js';
import { Button, Card, Spinner, Empty, Badge } from '../components/ui.jsx';
import CustomerModal from '../components/CustomerModal.jsx';

export default function Customers() {
  const nav = useNavigate();
  const { can } = useAuth();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const { data, loading } = useApi('/customers', { q: dq, limit: 200 }, ['customers']);
  const [modal, setModal] = useState(false);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Kunden</h1>
          <p>Kundenstamm mit Körperdaten, Historie und DSGVO-Funktionen.</p>
        </div>
        <div className="row gap">
          {can('manager') && <Button icon={Download} onClick={() => api.download('/customers/export.csv')}>CSV-Export</Button>}
          <Button variant="primary" icon={UserPlus} onClick={() => setModal(true)}>Neuer Kunde</Button>
        </div>
      </div>
      <div className="scan mb" style={{ maxWidth: 520 }}>
        <Search size={18} />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, Telefon, E-Mail, Hotel, Kundennr. …" />
      </div>
      <Card pad={false}>
        {loading && !data ? (
          <Spinner />
        ) : !data?.length ? (
          <Empty title="Keine Kunden gefunden" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th>Nr.</th><th>Name</th><th>Kontakt</th><th>Unterkunft</th><th>Ort</th><th>Körperdaten</th><th>Status</th><th>Zuletzt</th></tr>
              </thead>
              <tbody>
                {data.map((c) => (
                  <tr key={c.id} className="clickable" onClick={() => nav(`/kunden/${c.id}`)}>
                    <td className="mono">{c.customer_no}</td>
                    <td className="strong">{customerName(c)}{c.company && <div className="muted small">{c.company}</div>}</td>
                    <td className="small">{c.phone}<div className="muted">{c.email}</div></td>
                    <td>{c.hotel}</td>
                    <td>{[c.zip, c.city].filter(Boolean).join(' ')} <span className="muted">{c.country}</span></td>
                    <td className="small muted">{[c.height_cm && `${c.height_cm} cm`, c.weight_kg && `${c.weight_kg} kg`, c.shoe_size && `Schuh ${c.shoe_size}`].filter(Boolean).join(' · ')}</td>
                    <td>
                      {c.blocked ? <Badge color="red">gesperrt</Badge> : null}
                      {c.open_rentals > 0 && <Badge color="blue">{c.open_rentals} offen</Badge>}
                      {c.discount_percent > 0 && <Badge color="green">−{c.discount_percent}%</Badge>}
                    </td>
                    <td className="muted small">{fmtDate(c.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <CustomerModal open={modal} onClose={() => setModal(false)} onSaved={(c) => nav(`/kunden/${c.id}`)} />
    </>
  );
}
