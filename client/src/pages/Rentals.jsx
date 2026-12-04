import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PlusCircle, Undo2, FileText } from 'lucide-react';
import { useApi, useDebounced } from '../lib/hooks.js';
import { fmtMoney, fmtDateTime, customerName, fmtDate } from '../lib/format.js';
import { Button, StatusBadge, Spinner, Empty, Badge, PageHeader, SearchBox, FilterChips, Avatar, Card } from '../components/ui.jsx';

export default function Rentals() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const filter = params.get('filter') || 'open';
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const { data, loading } = useApi('/rentals', { filter, q: dq }, ['rentals']);
  const { data: dash } = useApi('/dashboard', null, ['rentals', 'payments']);
  const k = dash?.kpi || {};
  const now = new Date();

  const filters = [
    ['open', 'Offen', k.open_rentals],
    ['due_today', 'Heute fällig', k.due_today, k.due_today ? 'amber' : null],
    ['overdue', 'Überfällig', k.overdue, k.overdue ? 'red' : null],
    ['unpaid', 'Unbezahlt', null],
    ['closed', 'Abgeschlossen', null],
    ['all', 'Alle', null]
  ];

  return (
    <>
      <PageHeader title="Verträge" sub="Alle Verleihvorgänge – live über alle Kassen.">
        <Button variant="primary" size="lg" icon={PlusCircle} onClick={() => nav('/verleih/neu')}>Neuer Verleih</Button>
      </PageHeader>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Name, Vertragsnr., Telefon, Hotel …" autoFocus />
        <FilterChips items={filters} value={filter} onChange={(f) => setParams({ filter: f })} />
      </div>
      {loading && !data ? (
        <Spinner />
      ) : !data?.length ? (
        <Card><Empty icon={FileText} title="Keine Verträge">{q ? 'Suchbegriff ändern oder anderen Filter wählen.' : 'In dieser Ansicht gibt es nichts.'}</Empty></Card>
      ) : (
        <div className="rows">
          {data.map((r) => {
            const isOpen = ['active', 'partial'].includes(r.status);
            const over = isOpen && new Date(r.end_at.replace(' ', 'T')) < now;
            const today = isOpen && !over && r.end_at.slice(0, 10) === fmtIso(now);
            const bal = r.total - r.paid;
            return (
              <div key={r.id} className={`row-card ${over ? 'danger' : today ? 'warn' : ''} ${r.status === 'cancelled' ? 'muted-row' : ''}`} onClick={() => nav(`/vertraege/${r.id}`)}>
                <Avatar name={customerName(r)} />
                <div className="row-main">
                  <div className="row-title">
                    {customerName(r)} <StatusBadge status={r.status} />
                    {over && <Badge color="red" dot>überfällig</Badge>}
                    {today && <Badge color="amber">heute fällig</Badge>}
                  </div>
                  <div className="row-sub">
                    <span className="mono">{r.contract_no}</span> · {fmtDate(r.start_at)} – {fmtDateTime(r.end_at)} · {r.days} {r.days === 1 ? 'Tag' : 'Tage'} ·{' '}
                    {r.items_out > 0 && r.items_out < r.items ? `${r.items_out} von ${r.items} Artikeln offen` : `${r.items} Artikel`} · {r.persons} {r.persons === 1 ? 'Person' : 'Personen'}
                    {r.hotel ? ' · ' + r.hotel : ''}
                  </div>
                </div>
                <div className="row-meta">
                  <b>{fmtMoney(r.total)}</b>
                  {bal > 0.009 ? <span className="red strong small">offen {fmtMoney(bal)}</span> : <span className="green small">bezahlt</span>}
                </div>
                {isOpen && (
                  <Button icon={Undo2} onClick={(e) => { e.stopPropagation(); nav(`/rueckgabe?vertrag=${r.id}`); }} title="Zur Rückgabe">Rückgabe</Button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function fmtIso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
