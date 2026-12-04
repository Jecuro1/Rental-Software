import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PlusCircle, Search } from 'lucide-react';
import { useApi, useDebounced } from '../lib/hooks.js';
import { fmtMoney, fmtDateTime, customerName } from '../lib/format.js';
import { Button, Card, Input, Tabs, StatusBadge, Spinner, Empty, Badge } from '../components/ui.jsx';

const FILTERS = [
  ['open', 'Offen'],
  ['due_today', 'Heute fällig'],
  ['overdue', 'Überfällig'],
  ['unpaid', 'Unbezahlt'],
  ['closed', 'Abgeschlossen'],
  ['all', 'Alle']
];

export default function Rentals() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const filter = params.get('filter') || 'open';
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const { data, loading } = useApi('/rentals', { filter, q: dq }, ['rentals']);
  const now = new Date();

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Verträge</h1>
          <p>Alle Verleihvorgänge – live aktualisiert über alle Arbeitsplätze.</p>
        </div>
        <Button variant="primary" icon={PlusCircle} onClick={() => nav('/verleih/neu')}>Neuer Verleih</Button>
      </div>
      <div className="row gap mb wrap">
        <Tabs tabs={FILTERS} value={filter} onChange={(f) => setParams({ filter: f })} />
        <div className="scan grow" style={{ height: 38, maxWidth: 380 }}>
          <Search size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Vertragsnr., Name, Telefon, Hotel …" />
        </div>
      </div>
      <Card pad={false}>
        {loading && !data ? (
          <Spinner />
        ) : !data?.length ? (
          <Empty title="Keine Verträge" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Vertrag</th><th>Kunde</th><th>Von</th><th>Bis</th><th>Artikel</th><th>Status</th><th className="right">Gesamt</th><th className="right">Offen</th>
                </tr>
              </thead>
              <tbody>
                {data.map((r) => {
                  const over = ['active', 'partial'].includes(r.status) && new Date(r.end_at.replace(' ', 'T')) < now;
                  const bal = r.total - r.paid;
                  return (
                    <tr key={r.id} className={`clickable ${over ? 'row-danger' : ''}`} onClick={() => nav(`/vertraege/${r.id}`)}>
                      <td className="mono">{r.contract_no}</td>
                      <td>
                        <div className="strong">{customerName(r)}</div>
                        <div className="muted small">{[r.phone, r.hotel].filter(Boolean).join(' · ')}</div>
                      </td>
                      <td className="nowrap">{fmtDateTime(r.start_at)}</td>
                      <td className="nowrap">
                        {fmtDateTime(r.end_at)} {over && <Badge color="red">überfällig</Badge>}
                      </td>
                      <td>{r.items_out > 0 && r.items_out < r.items ? `${r.items_out}/${r.items} offen` : r.items} <span className="muted small">· {r.persons} P.</span></td>
                      <td><StatusBadge status={r.status} /></td>
                      <td className="right">{fmtMoney(r.total)}</td>
                      <td className={`right ${bal > 0.009 ? 'red strong' : 'muted'}`}>{bal > 0.009 ? fmtMoney(bal) : '–'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
