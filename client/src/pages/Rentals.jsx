import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Undo2, Printer, RefreshCw, ChevronRight, FileText } from 'lucide-react';
import { useApi, useDebounced } from '../lib/hooks.js';
import { useFKeys, useRowNav } from '../lib/fkeys.jsx';
import { useMenuActions } from '../lib/menuActions.jsx';
import { menuPath } from '../lib/menu.js';
import { fmtMoney, customerName } from '../lib/format.js';
import { toDate, dayDiff, since, useNow } from '../lib/when.js';
import { Badge, StatusBadge, SearchBox, Segmented, TBMenu, EmptyState, Kbd } from '../components/ui.jsx';
import { RangeChip, Who, listStamp } from '../components/ListKit.jsx';
import { openPrint } from './RentalDetail.jsx';
import { useAuth } from '../lib/auth.jsx';

const OPEN = ['active', 'partial'];
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** Zustand einer Zeile: überfällig (rot), heute fällig (bernstein), offen, erledigt (gedämpft) */
function rowState(r, now) {
  const isOpen = OPEN.includes(r.status);
  const end = toDate(r.end_at);
  const over = isOpen && end < now;
  const today = isOpen && !over && dayDiff(now, end) === 0;
  return { isOpen, over, today, done: !isOpen };
}

export default function Rentals() {
  const nav = useNavigate();
  const now = useNow();
  const [params, setParams] = useSearchParams();
  const filter = params.get('filter') || 'open';
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [rangeOpen, setRangeOpen] = useState(false);
  const dq = useDebounced(q);
  const { data, loading, reload } = useApi('/rentals', { filter: filter === 'all' ? '' : filter, q: dq, from, to, limit: 500 }, ['rentals']);
  // „Alle“: offene Verträge zusätzlich laden, damit sie nie vom Limit (500) verdrängt werden – der Server stellt
  // abgeschlossene (end_at-Sortierung NULL) vor die offenen
  const { data: openAll } = useApi(filter === 'all' ? '/rentals' : null, { filter: 'open', q: dq, from, to, limit: 500 }, ['rentals']);
  const { data: dash } = useApi('/dashboard', null, ['rentals', 'payments']);
  const k = dash?.kpi || {};
  // „Heute fällig“ = heute zurück und noch NICHT überfällig (wie das Abzeichen in der Zeile) – der Server zählt auch
  // schon überfällige mit; deshalb hier selbst zählen und filtern, damit Zahl, Zeilen und Abzeichen zusammenpassen
  const { data: dueToday } = useApi('/rentals', { filter: 'due_today', limit: 500 }, ['rentals']);
  const dueTodayN = dueToday ? dueToday.filter((r) => !rowState(r, now).over).length : undefined;
  const [sel, setSel] = useState(null);
  const rows = useMemo(() => {
    let list = data || [];
    if (filter === 'due_today') list = list.filter((r) => !rowState(r, now).over);
    if (filter === 'all' && openAll?.length) {
      const seen = new Set(list.map((r) => r.id));
      list = [...list, ...openAll.filter((r) => !seen.has(r.id))];
    }
    // Reihenfolge: überfällig → heute fällig → offen (nach Rückgabe) → erledigt (neueste Ausgabe zuerst)
    const rank = (r) => { const st = rowState(r, now); return st.over ? 0 : st.today ? 1 : st.isOpen ? 2 : 3; };
    return [...list].sort((a, b) => rank(a) - rank(b)
      || (rank(a) < 3 ? String(a.end_at).localeCompare(String(b.end_at)) : String(b.start_at).localeCompare(String(a.start_at))));
  }, [data, openAll, filter, now]);
  const cur = rows.find((r) => r.id === sel);

  useEffect(() => {
    if (rows.length && !rows.some((r) => r.id === sel)) setSel(rows[0].id);
  }, [rows, sel]);

  const open = (r) => r && nav(`/vertraege/${r.id}`);
  const giveBack = (r) => r && nav(`/?vertrag=${r.id}`);
  const print = (r) => r && openPrint(`/print/contract/${r.id}`);
  const curOpen = cur && OPEN.includes(cur.status);
  useRowNav(rows, sel, setSel, open);
  // F9 Hauptaktion · F10 Neu · F11 Nebenaktion · F12 Schalter (wie in allen Listen)
  useFKeys({
    F9: { label: 'Öffnen', fn: () => open(cur), disabled: !cur },
    F10: { label: 'Neuer Verleih', fn: () => nav('/') },
    F11: { label: 'Rücknehmen', fn: () => giveBack(cur), disabled: !curOpen },
    F12: { label: 'Zeitraum', fn: () => setRangeOpen((v) => !v) }
  });
  // Menüleiste (MENUE-SPEC §5.3): Drucken des gewählten Verleihs
  const { settings } = useAuth();
  const pick = (q) => (cur ? { on: true, fn: () => openPrint(`/print/contract/${cur.id}${q}`) } : { on: false, reason: 'Verleih wählen' });
  useMenuActions({
    'druck.verleihschein': pick(''),
    'druck.duplikat': pick('?copy=1'),
    'druck.beides': pick('?doc=rechnung'),
    'druck.rechnung': pick('?doc=rechnung&nurBelege=1'),
    'druck.bon': pick('?doc=rechnung&nurBelege=1&format=bon'),
    'druck.bindung': String(settings.print_binding_text || '').trim() ? pick('?zusatz=bindung') : { on: false, reason: `Bindungs-Text fehlt (${menuPath('texte')})` }
  });

  const sum = rows.reduce((s, r) => ({ total: s.total + (r.status === 'cancelled' ? 0 : r.total), open: s.open + Math.max(0, r.total - r.paid), items: s.items + r.items }), { total: 0, open: 0, items: 0 });

  return (
    <div className="page fill">
      <div className="toolbar">
        <span className="title">Verleihe</span>
        <Segmented value={filter} onChange={(f) => setParams({ filter: f })} items={[
          ['open', 'Offen', k.open_rentals],
          ['due_today', 'Heute fällig', dueTodayN],
          ['overdue', 'Überfällig', k.overdue, 'red'],
          ['unpaid', 'Unbezahlt', k.unpaid_count],
          ['closed', 'Abgeschlossen'],
          ['all', 'Alle']
        ]} />
        <div className="tb-spacer" />
        <TBMenu items={[
          ['Verleihschein drucken', Printer, () => print(cur), !cur],
          ['Liste aktualisieren', RefreshCw, reload]
        ]} />
        <button type="button" className="btn btn-head" onClick={() => nav('/')}><Plus size={17} /> Neuer Verleih <Kbd>F10</Kbd></button>
      </div>

      <section className="card lst">
        <div className="lst-head">
          <SearchBox value={q} onChange={setQ} placeholder="Name, Verleih-Nr., Telefon, Hotel …" autoFocus />
          <RangeChip from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t); }} open={rangeOpen} setOpen={setRangeOpen} title="Ausgabe im Zeitraum" />
          {/* Anzahl steht in der Summenzeile – hier nur Laden und das Limit */}
          {(loading && !data) || rows.length >= 500 ? <span className="lst-count">{loading && !data ? 'Lade …' : 'max. 500 – Suche eingrenzen'}</span> : null}
        </div>
        <div className="lst-scroll has-foot">
          <table className="table t2 lst-table">
            <thead>
              <tr>
                <th style={{ width: '30%' }}>Kunde · Verleih</th>
                <th>Status</th>
                <th>Zeitraum</th>
                <th>Umfang</th>
                <th className="num">Betrag</th>
                <th className="ra-col"><span className="sr-only">Aktion</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const st = rowState(r, now);
                const bal = r.total - r.paid;
                const end = toDate(r.end_at);
                // abgeschlossen, aber Kaution nicht zurückgegeben → bleibt sichtbar (nicht gedämpft)
                const depOpen = r.status === 'closed' && r.deposit > 0 && !r.deposit_returned;
                return (
                  <tr key={r.id} className={`clickable ${sel === r.id ? 'sel' : ''} ${st.over ? 'is-over' : ''} ${st.done && !depOpen ? 'row-muted' : ''}`}
                    onClick={() => setSel(r.id)} onDoubleClick={() => open(r)}>
                    <td className="cl-flex">
                      <Who name={customerName(r)} sub={[r.contract_no, r.phone, r.hotel].filter(Boolean).join(' · ')} />
                    </td>
                    <td className="nowrap">
                      {st.over ? <Badge color="red" dot>Überfällig</Badge> : st.today ? <Badge color="amber" dot>Heute fällig</Badge> : depOpen ? <span title={`Abgeschlossen – Kaution ${fmtMoney(r.deposit)} noch nicht zurückgegeben`}><Badge color="amber" dot>Kaution offen</Badge></span> : <StatusBadge status={r.status} />}
                    </td>
                    <td className="nowrap">
                      <span className="c2-main">{listStamp(r.start_at, now)} → {listStamp(r.end_at, now)}</span>
                      <span className={`c2-sub ${st.over ? 'red' : st.today ? 'amber' : ''}`}>
                        {plural(r.days, 'Tag', 'Tage')}{st.over ? ` · überfällig ${since(end, now)}` : st.today ? ` · Rückgabe heute ${listStamp(r.end_at, now).slice(-5)}` : ''}
                      </span>
                    </td>
                    <td className="nowrap">
                      <span className="c2-main">{r.status === 'partial' ? `${r.items - r.items_out} von ${r.items} zurück` : plural(r.items, 'Artikel', 'Artikel')}</span>
                      <span className="c2-sub">{plural(r.persons, 'Person', 'Personen')}</span>
                    </td>
                    <td className="num nowrap">
                      <span className="c2-main strong">{fmtMoney(r.total)}</span>
                      <span className={`c2-sub ${bal > 0.009 ? 'red' : bal < -0.009 ? 'amber' : ''}`}>
                        {r.status === 'cancelled' ? 'storniert' : bal > 0.009 ? `${fmtMoney(bal)} offen` : bal < -0.009 ? `${fmtMoney(-bal)} Guthaben` : 'bezahlt'}
                      </span>
                    </td>
                    <td className="ra-col">
                      {st.isOpen ? (
                        <button type="button" className="btn btn-sm ra" title="Rücknehmen (F11)" onClick={(e) => { e.stopPropagation(); giveBack(r); }}><Undo2 size={15} /> Rücknehmen</button>
                      ) : (
                        <button type="button" className="btn btn-sm ra" title="Verleih öffnen (Enter)" onClick={(e) => { e.stopPropagation(); open(r); }}>Öffnen <ChevronRight size={15} /></button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!rows.length && (
                <tr className="empty-row">
                  <td colSpan={6}>{loading ? 'Lade …' : <EmptyState icon={FileText} title="Keine Verleihe in dieser Ansicht">{q || from || to ? 'Suche oder Zeitraum anpassen' : 'Oben einen anderen Filter wählen'}</EmptyState>}</td>
                </tr>
              )}
            </tbody>
            {rows.length > 0 && (
              <tfoot>
                <tr>
                  <td colSpan={3}>
                    <span className="c2-main">{plural(rows.length, 'Verleih', 'Verleihe')}</span>
                    <span className="c2-sub lst-keys">↑ ↓ wählen · Enter öffnet · F11 Rücknehmen</span>
                  </td>
                  <td className="nowrap">{plural(sum.items, 'Artikel', 'Artikel')}</td>
                  <td className="num nowrap">
                    <span className="c2-main">{fmtMoney(sum.total)}</span>
                    <span className={`c2-sub ${sum.open > 0.009 ? 'red' : ''}`}>{sum.open > 0.009 ? `${fmtMoney(sum.open)} offen` : 'alles bezahlt'}</span>
                  </td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>
    </div>
  );
}
