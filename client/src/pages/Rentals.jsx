import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PlusCircle, Undo2, FileText, Printer, FolderOpen, RefreshCw } from 'lucide-react';
import { useApi, useDebounced } from '../lib/hooks.js';
import { useFKeys, useRowNav } from '../lib/fkeys.jsx';
import { fmtMoney, fmtDateTime, customerName, fmtDate } from '../lib/format.js';
import { StatusBadge, Badge, SearchBox, Segmented, TB, Card, Input } from '../components/ui.jsx';
import { openPrint } from './RentalDetail.jsx';

const isoToday = () => new Date().toLocaleDateString('sv-SE');

export default function Rentals() {
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const filter = params.get('filter') || 'open';
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const dq = useDebounced(q);
  const { data, loading, reload } = useApi('/rentals', { filter: filter === 'all' ? '' : filter, q: dq, from, to, limit: 500 }, ['rentals']);
  const { data: dash } = useApi('/dashboard', null, ['rentals', 'payments']);
  const k = dash?.kpi || {};
  const [sel, setSel] = useState(null);
  const rows = useMemo(() => data || [], [data]);
  const cur = rows.find((r) => r.id === sel);
  const now = new Date();

  useEffect(() => {
    if (rows.length && !rows.some((r) => r.id === sel)) setSel(rows[0].id);
  }, [rows, sel]);

  const open = (r) => r && nav(`/vertraege/${r.id}`);
  const curOpen = cur && ['active', 'partial'].includes(cur.status);
  useRowNav(rows, sel, setSel, open);
  useFKeys({
    F9: { label: 'Öffnen', fn: () => open(cur), disabled: !cur, go: true },
    F10: { label: 'Rückgabe', fn: () => nav(`/rueckgabe?vertrag=${cur.id}`), disabled: !curOpen },
    F11: { label: 'Drucken', fn: () => openPrint(`/print/contract/${cur.id}`), disabled: !cur },
    F12: { label: 'Neuer Verleih', fn: () => nav('/') },
  });

  const sum = rows.reduce((s, r) => ({ total: s.total + r.total, open: s.open + Math.max(0, r.total - r.paid), items: s.items + r.items }), { total: 0, open: 0, items: 0 });

  return (
    <div className="page fill">
      <div className="toolbar">
        <span className="title"><FileText size={18} /> Verträge</span>
        <div className="vsep" />
        <TB icon={PlusCircle} fk="F12" tone="go" onClick={() => nav('/')}>Neu</TB>
        <TB icon={FolderOpen} fk="F9" disabled={!cur} onClick={() => open(cur)}>Öffnen</TB>
        <TB icon={Undo2} fk="F10" disabled={!curOpen} onClick={() => nav(`/rueckgabe?vertrag=${cur.id}`)}>Rückgabe</TB>
        <TB icon={Printer} fk="F11" disabled={!cur} onClick={() => openPrint(`/print/contract/${cur.id}`)}>Drucken</TB>
        <TB icon={RefreshCw} onClick={reload}>Aktualisieren</TB>
        <div className="vsep" />
        <Segmented value={filter} onChange={(f) => setParams({ filter: f })} items={[
          ['open', 'Offen', k.open_rentals],
          ['due_today', 'Heute fällig', k.due_today],
          ['overdue', 'Überfällig', k.overdue, 'red'],
          ['unpaid', 'Unbezahlt'],
          ['closed', 'Abgeschlossen'],
          ['all', 'Alle'],
        ]} />
      </div>
      <div className="toolbar">
        <SearchBox value={q} onChange={setQ} placeholder="Name, Vertrags-Nr., Telefon, Hotel …  (↑ ↓ wählen, Enter öffnet)" autoFocus />
        <span className="muted small">Ausgabe von</span>
        <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 140 }} />
        <span className="muted small">bis</span>
        <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 140 }} />
        {(from || to) && <button className="link-btn" onClick={() => { setFrom(''); setTo(''); }}>Zeitraum löschen</button>}
      </div>

      <Card className="fill" pad={false}>
        <table className="table">
          <thead>
            <tr>
              <th>Vertrag</th><th>Status</th><th>Kunde</th><th>Telefon</th><th>Hotel</th><th>Ausgabe</th><th>Rückgabe bis</th>
              <th className="num">Tage</th><th className="num">Pers.</th><th className="num">Artikel</th><th className="num">Gesamt</th><th className="num">Offen</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const isOpen = ['active', 'partial'].includes(r.status);
              const over = isOpen && new Date(r.end_at.replace(' ', 'T')) < now;
              const today = isOpen && !over && r.end_at.slice(0, 10) === isoToday();
              const bal = r.total - r.paid;
              return (
                <tr key={r.id} className={`clickable ${sel === r.id ? 'sel' : ''} ${over ? 'row-danger' : ''} ${r.status === 'cancelled' || r.status === 'closed' ? 'row-muted' : ''}`}
                  onClick={() => setSel(r.id)} onDoubleClick={() => open(r)}>
                  <td className="mono">{r.contract_no}</td>
                  <td>
                    <StatusBadge status={r.status} />
                    {over && <> <Badge color="red">überfällig</Badge></>}
                    {today && <> <Badge color="amber">heute</Badge></>}
                  </td>
                  <td className="strong">{customerName(r)}</td>
                  <td className="nowrap">{r.phone || ''}</td>
                  <td className="ellipsis" style={{ maxWidth: 160 }}>{r.hotel || ''}</td>
                  <td className="nowrap">{fmtDate(r.start_at)}</td>
                  <td className="nowrap">{fmtDateTime(r.end_at)}</td>
                  <td className="num">{r.days}</td>
                  <td className="num">{r.persons}</td>
                  <td className="num">{r.items_out > 0 && r.items_out < r.items ? `${r.items_out}/${r.items}` : r.items}</td>
                  <td className="num strong">{fmtMoney(r.total)}</td>
                  <td className={`num ${bal > 0.009 ? 'red strong' : 'muted'}`}>{bal > 0.009 ? fmtMoney(bal) : '–'}</td>
                </tr>
              );
            })}
            {!rows.length && <tr className="empty-row"><td colSpan={12}>{loading ? 'Lade …' : 'Keine Verträge in dieser Ansicht'}</td></tr>}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr>
                <td colSpan={9}>{rows.length} Verträge{rows.length >= 500 ? ' (max. 500 – Suche eingrenzen)' : ''}</td>
                <td className="num">{sum.items}</td>
                <td className="num">{fmtMoney(sum.total)}</td>
                <td className={`num ${sum.open > 0.009 ? 'red' : ''}`}>{fmtMoney(sum.open)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </Card>
    </div>
  );
}
