import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Undo2, FileText, Printer, FolderOpen, RefreshCw } from 'lucide-react';
import { useApi, useDebounced } from '../lib/hooks.js';
import { useFKeys, useRowNav } from '../lib/fkeys.jsx';
import { fmtMoney, fmtDateTime, customerName } from '../lib/format.js';
import { StatusBadge, Badge, SearchBox, Segmented, TB, Card, Input, EmptyState } from '../components/ui.jsx';
import { openPrint } from './RentalDetail.jsx';

const isoToday = () => new Date().toLocaleDateString('sv-SE');
/** Kartentitel je Filter (nur Anzeige) */
const LIST_TITLE = { open: 'Offene Verträge', due_today: 'Heute fällig', overdue: 'Überfällig', unpaid: 'Unbezahlt', closed: 'Abgeschlossen', all: 'Alle Verträge' };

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
    F9: { label: 'Öffnen', fn: () => open(cur), disabled: !cur },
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
        {/* gleiche Reihenfolge und Worte wie die Aktionsleiste unten (F9 → F12) */}
        <TB icon={FolderOpen} fk="F9" disabled={!cur} onClick={() => open(cur)}>Öffnen</TB>
        <TB icon={Undo2} fk="F10" disabled={!curOpen} onClick={() => nav(`/rueckgabe?vertrag=${cur.id}`)}>Rückgabe</TB>
        <TB icon={Printer} fk="F11" disabled={!cur} onClick={() => openPrint(`/print/contract/${cur.id}`)}>Drucken</TB>
        <TB icon={Plus} fk="F12" onClick={() => nav('/')}>Neuer Verleih</TB>
        <div className="vsep" />
        <Segmented value={filter} onChange={(f) => setParams({ filter: f })} items={[
          ['open', 'Offen', k.open_rentals],
          ['due_today', 'Heute fällig', k.due_today],
          ['overdue', 'Überfällig', k.overdue, 'red'],
          ['unpaid', 'Unbezahlt', k.unpaid_count],
          ['closed', 'Abgeschlossen'],
          ['all', 'Alle'],
        ]} />
        <div className="tb-spacer" />
        <TB icon={RefreshCw} className="icon-only" title="Liste aktualisieren" onClick={reload}>Aktualisieren</TB>
      </div>
      <Card className="fill rentals-list" pad={false} icon={FileText} title={`${LIST_TITLE[filter] || 'Verträge'} · ${rows.length}`}
        actions={
          <div className="date-range">
            <span className="muted small">Ausgabe von</span>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 140 }} />
            <span className="muted small">bis</span>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 140 }} />
            {(from || to) && <button className="link-btn" onClick={() => { setFrom(''); setTo(''); }}>Zeitraum löschen</button>}
          </div>
        }>
        <div className="list-filter filter-row">
          <SearchBox value={q} onChange={setQ} placeholder="Name, Vertrags-Nr., Telefon, Hotel …  (↑ ↓ wählen, Enter öffnet)" autoFocus />
        </div>
        <table className="table t2">
          <thead>
            <tr>
              <th>Kunde · Vertrag</th><th>Zeitraum</th><th>Umfang</th><th>Status</th><th className="num">Gesamt</th><th className="num">Offen</th>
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
                  <td>
                    <b className="c2-main">{customerName(r)}</b>
                    <span className="c2-sub">{[r.contract_no, r.phone, r.hotel].filter(Boolean).join(' · ')}</span>
                  </td>
                  <td className="nowrap">
                    <span className="c2-main">{fmtDateTime(r.start_at)} – {fmtDateTime(r.end_at)}</span>
                    <span className="c2-sub">{r.days} {r.days === 1 ? 'Tag' : 'Tage'}</span>
                  </td>
                  <td className="nowrap">
                    <span className="c2-main">{r.items_out > 0 && r.items_out < r.items ? `${r.items_out} von ${r.items} Artikel offen` : `${r.items} Artikel`}</span>
                    <span className="c2-sub">{r.persons} {r.persons === 1 ? 'Person' : 'Personen'}</span>
                  </td>
                  <td className="nowrap">
                    <StatusBadge status={r.status} />
                    {over && <> <Badge color="red">überfällig</Badge></>}
                    {today && <> <Badge color="amber">heute</Badge></>}
                  </td>
                  <td className="num strong">{fmtMoney(r.total)}</td>
                  <td className={`num ${bal > 0.009 ? 'red strong' : 'muted'}`}>{bal > 0.009 ? fmtMoney(bal) : '–'}</td>
                </tr>
              );
            })}
            {!rows.length && <tr className="empty-row"><td colSpan={6}>{loading ? 'Lade …' : <EmptyState icon={FileText} title="Keine Verträge in dieser Ansicht">Filter oben ändern oder die Suche leeren</EmptyState>}</td></tr>}
          </tbody>
          {rows.length > 0 && (
            <tfoot>
              <tr>
                <td colSpan={2}>{rows.length} Verträge{rows.length >= 500 ? ' (max. 500 – Suche eingrenzen)' : ''}</td>
                <td className="nowrap">{sum.items} Artikel</td>
                <td />
                <td className="num">{fmtMoney(sum.total)}</td>
                <td className={`num ${sum.open > 0.009 ? 'red' : 'muted'}`}>{sum.open > 0.009 ? fmtMoney(sum.open) : '–'}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </Card>
    </div>
  );
}
