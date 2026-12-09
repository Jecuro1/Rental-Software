import { FileText, CalendarDays } from 'lucide-react';
import { fmtMoney, fmtDate } from '../../lib/format.js';
import { toDate } from '../../lib/when.js';
import { Badge, StatusBadge, EmptyState } from '../ui.jsx';

/** Verlauf eines Kunden: Verträge und Reservierungen, offene Beträge rot, Erledigtes gedämpft */
export default function HistoryList({ rows, now, onOpen }) {
  const span = (h) => `${fmtDate(h.start).slice(0, 6)} – ${fmtDate(h.end)}`;
  return (
    <div className="lst-scroll cc-hist">
      <table className="table t2 lst-table">
        <thead><tr><th className="col-grow">Vorgang</th><th>Status</th><th className="num">Betrag</th></tr></thead>
        <tbody>
          {rows.map((h) => {
            const isOpen = h.kind === 'rental' ? ['active', 'partial'].includes(h.status) : ['open', 'confirmed'].includes(h.status);
            const over = h.kind === 'rental' && isOpen && toDate(h.end) < now;
            return (
              <tr key={h.key} className={`clickable ${over ? 'is-over' : ''} ${isOpen ? '' : 'row-muted'}`} onClick={() => onOpen(h)} title={h.kind === 'rental' ? 'Vertrag öffnen' : 'Reservierung öffnen'}>
                <td className="cl-flex">
                  <div className="who">
                    <span className="hist-ico">{h.kind === 'rental' ? <FileText size={16} /> : <CalendarDays size={16} />}</span>
                    <div className="who-t">
                      <b className="c2-main mono">{h.no}</b>
                      <span className="c2-sub">{h.kind === 'rental' ? 'Vertrag' : 'Reservierung'} · {span(h)}{h.items ? ` · ${h.items} Artikel` : ''}</span>
                    </div>
                  </div>
                </td>
                <td className="nowrap">{over ? <Badge color="red" dot>Überfällig</Badge> : <StatusBadge status={h.status} />}</td>
                <td className="num nowrap">
                  <span className="c2-main">{fmtMoney(h.total)}</span>
                  <span className={`c2-sub ${h.open > 0.009 ? 'red' : ''}`}>{h.kind === 'res' ? 'geschätzt' : h.open > 0.009 ? `${fmtMoney(h.open)} offen` : h.status === 'cancelled' ? 'storniert' : 'bezahlt'}</span>
                </td>
              </tr>
            );
          })}
          {!rows.length && <tr className="empty-row"><td colSpan={3}><EmptyState icon={FileText} title="Noch keine Verträge oder Reservierungen" /></td></tr>}
        </tbody>
      </table>
    </div>
  );
}
