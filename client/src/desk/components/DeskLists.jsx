/**
 * Listen-Dialoge der Schnellknöpfe (SPEC §8.1, DESIGN §2.13):
 * - T1 „Reservierungen“: offene/bestätigte Reservierungen bis morgen, Umschalter „Nur <Kunde>“, Übernehmen (takeOver, §4.4)
 * - T2 „Rückgaben“: offene Verleihe (Live), Bis heute (≤ heute, also auch überfällige) / Überfällig / Alle, Tippen filtert,
 *   Laden = Kunde laden + Verleih anheften
 * Beide Tabellen mit festen Spalten (colgroup): Name/Artikel teilen sich den Rest, Beträge stehen immer sichtbar rechts – nie
 * waagerecht scrollen. Telefon/Hotel als gedämpfte zweite Zeile unter dem Namen, „Artikel“ bricht auf höchstens zwei Zeilen um.
 * - T9 „Kundenverlauf“: Verlauf (HistoryList), Verleihe/Umsatz, offene Reservierungen, „Akte öffnen“
 * Tastatur in den Listen: Tippen im Suchfeld filtert, ↑/↓ (Bild ↑/↓ je 10) wählen, Enter bzw. Doppelklick übernimmt.
 * Ein Scan ins Suchfeld wird erkannt (useScanGuard) und wartet bis nach dem Dialog (onScan → Warteschlange, §4.10).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarCheck, Undo2, FolderOpen } from 'lucide-react';
import { useApi } from '../../lib/hooks.js';
import { fmtMoney, fmtTime, customerName } from '../../lib/format.js';
import { toDate, isoDay, shortDay, useNow } from '../../lib/when.js';
import { Modal, Segmented, SearchBox, EmptyState, Spinner, useScanGuard } from '../../components/ui.jsx';
import HistoryList, { historyRows } from '../../components/rental/HistoryList.jsx';

const OPEN_RES = ['open', 'confirmed'];
const when = (v) => `${shortDay(toDate(v))} ${fmtTime(v)}`;
const norm = (v) => String(v ?? '').toLowerCase();

/** Liste mit Auswahl: ↑/↓/Bild/Enter aus dem Suchfeld, gewählte Zeile in Sicht */
function useListKeys(list, sel, setSel, onEnter, onScan) {
  const guard = useScanGuard();
  const tableRef = useRef(null);
  const cur = Math.min(sel, Math.max(0, list.length - 1));
  const onKeyDown = (e) => {
    const hit = guard(e);
    if (hit) {
      e.preventDefault();
      onScan?.(hit.code, hit.before);
      return;
    }
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[e.key];
    if (step) {
      e.preventDefault();
      setSel(Math.max(0, Math.min(list.length - 1, cur + step)));
      setTimeout(() => tableRef.current?.querySelector('tr.sel')?.scrollIntoView({ block: 'nearest' }), 0);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (list[cur]) onEnter(list[cur]);
    }
  };
  return { cur, onKeyDown, tableRef };
}

/* ------------------------------------------------------------------ T1 Reservierungen */
export function ReservationListDialog({ open, onClose, customer, onTake, onScan }) {
  const now = useNow();
  const tomorrow = isoDay(new Date(now.getTime() + 86400000));
  const { data, loading } = useApi(open ? '/reservations' : null, { to: tomorrow }, ['reservations']);
  const [q, setQ] = useState('');
  const [mine, setMine] = useState(false);
  const [sel, setSel] = useState(0);
  const all = useMemo(() => (data || []).filter((r) => OPEN_RES.includes(r.status)), [data]);
  const hasMine = !!customer && all.some((r) => r.customer_id === customer.id);
  // Vorgabe „Nur <Kunde>“: an, wenn der geladene Kunde welche hat (einmal je Öffnen)
  const initFor = useRef(null);
  useEffect(() => {
    if (!open) {
      initFor.current = null;
      return;
    }
    if (initFor.current != null || !data) return;
    initFor.current = customer?.id ?? 0;
    setMine(hasMine);
    setQ('');
    setSel(0);
  }, [open, data, customer, hasMine]);
  const t = norm(q.trim());
  const list = all
    .filter((r) => !mine || r.customer_id === customer?.id)
    .filter((r) => !t || [r.reservation_no, customerName(r), r.phone, r.hotel].some((v) => norm(v).includes(t)));
  const { cur, onKeyDown, tableRef } = useListKeys(list, sel, setSel, (r) => onTake(r), onScan);
  useEffect(() => setSel(0), [q, mine]);
  const lastName = customer?.last_name || customerName(customer);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Reservierungen"
      width={900}
      className="dk-list-dlg"
      footer={
        <>
          <span className="dk-list-hint">↑↓ wählen · Enter oder Doppelklick übernimmt</span>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Abbrechen</button>
          <button type="button" className="btn btn-primary" disabled={!list[cur]} onClick={() => list[cur] && onTake(list[cur])}>Übernehmen</button>
        </>
      }
    >
      <div className="dk-list-head">
        <SearchBox value={q} onChange={setQ} onKeyDown={onKeyDown} autoFocus placeholder="Nr., Name, Telefon …" />
        {customer ? (
          <Segmented value={mine ? 'mine' : 'all'} onChange={(v) => setMine(v === 'mine')} items={[
            ['all', 'Alle', all.length],
            ['mine', `Nur ${lastName}`, all.filter((r) => r.customer_id === customer.id).length]
          ]} />
        ) : null}
      </div>
      <div className="dk-list-scroll" ref={tableRef}>
        <table className="table t2 dk-list-table">
          <colgroup><col className="dk-c-no" /><col /><col className="dk-c-when" /><col /><col className="dk-c-amt" /></colgroup>
          <thead><tr><th>Nr.</th><th>Name</th><th>Abholung</th><th>Artikel</th><th className="num">Anzahlung</th></tr></thead>
          <tbody>
            {list.map((r, i) => {
              const late = toDate(r.start_at) < now;
              return (
                <tr key={r.id} className={`clickable ${i === cur ? 'sel' : ''}`} onClick={() => setSel(i)} onDoubleClick={() => onTake(r)} title={`${r.reservation_no} übernehmen (Doppelklick)`}>
                  <td className="nowrap"><b>{r.reservation_no}</b></td>
                  <td title={[customerName(r), r.phone].filter(Boolean).join(' · ')}><div className="dk-ell dk-list-ell">{customerName(r)}</div>{r.phone ? <div className="dk-ell dk-list-sub">{r.phone}</div> : null}</td>
                  <td className={`nowrap dk-list-when ${late ? 'dk-list-late' : ''}`}>{when(r.start_at)}{late ? ' · verspätet' : ''}</td>
                  <td><div className="dk-list-clamp" title={r.summary || undefined}>{r.summary || `${r.qty} Artikel`}</div></td>
                  <td className="num nowrap">{Number(r.prepaid) > 0 ? fmtMoney(r.prepaid) : '–'}</td>
                </tr>
              );
            })}
            {!list.length && (
              <tr className="empty-row">
                <td colSpan={5}>
                  {loading && !data ? <Spinner /> : <EmptyState icon={CalendarCheck} compact title={mine ? `Keine offene Reservierung für ${lastName}` : 'Keine offene Reservierung bis morgen'} />}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ T2 Rückgaben */
export function ReturnListDialog({ open, onClose, onLoad, onScan }) {
  const now = useNow();
  const today = isoDay(now);
  const { data, loading } = useApi(open ? '/rentals' : null, { filter: 'open', limit: 1000 }, ['rentals', 'payments']);
  const [q, setQ] = useState('');
  const [seg, setSeg] = useState('due');
  const [sel, setSel] = useState(0);
  useEffect(() => {
    if (open) {
      setQ('');
      setSeg('due');
      setSel(0);
    }
  }, [open]);
  const rows = useMemo(() => {
    const list = [...(data || [])];
    // Überfällige zuerst, dann nach Fälligkeit
    list.sort((a, b) => String(a.end_at).localeCompare(String(b.end_at)) || String(a.contract_no).localeCompare(String(b.contract_no)));
    return list;
  }, [data]);
  const isLate = (r) => toDate(r.end_at) < now;
  const isDue = (r) => String(r.end_at).slice(0, 10) <= today;
  const n = { due: rows.filter(isDue).length, late: rows.filter(isLate).length, all: rows.length };
  const t = norm(q.trim());
  const list = rows
    .filter((r) => (seg === 'due' ? isDue(r) : seg === 'late' ? isLate(r) : true))
    .filter((r) => !t || [r.contract_no, customerName(r), r.hotel, r.phone].some((v) => norm(v).includes(t)));
  const { cur, onKeyDown, tableRef } = useListKeys(list, sel, setSel, (r) => onLoad(r), onScan);
  useEffect(() => setSel(0), [q, seg]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Rückgaben"
      width={900}
      className="dk-list-dlg"
      footer={
        <>
          <span className="dk-list-hint">↑↓ wählen · Enter lädt den Kunden · nichts wird gebucht</span>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Abbrechen</button>
          <button type="button" className="btn btn-primary" disabled={!list[cur]} onClick={() => list[cur] && onLoad(list[cur])}>Kunde laden</button>
        </>
      }
    >
      <div className="dk-list-head">
        <SearchBox value={q} onChange={setQ} onKeyDown={onKeyDown} autoFocus placeholder="Nr., Name, Hotel, Telefon …" />
        <Segmented value={seg} onChange={setSeg} items={[
          ['due', 'Bis heute', n.due, null, null, 'Bis heute fällig: überfällige und heute fällige Verleihe'],
          ['late', 'Überfällig', n.late, 'red'],
          ['all', 'Alle', n.all]
        ]} />
      </div>
      <div className="dk-list-scroll" ref={tableRef}>
        <table className="table t2 dk-list-table">
          <colgroup><col className="dk-c-no" /><col /><col className="dk-c-when" /><col className="dk-c-dev" /><col className="dk-c-bal" /></colgroup>
          <thead><tr><th>Verleih</th><th>Name</th><th>Fällig am</th><th>Geräte</th><th className="num">Betrag offen</th></tr></thead>
          <tbody>
            {list.map((r, i) => {
              const late = isLate(r);
              const bal = Math.round((r.total - r.paid) * 100) / 100;
              return (
                <tr key={r.id} className={`clickable ${i === cur ? 'sel' : ''}`} onClick={() => setSel(i)} onDoubleClick={() => onLoad(r)} title={`${r.contract_no} – Kunde laden (Doppelklick)`}>
                  <td className="nowrap"><b>{r.contract_no}</b></td>
                  <td title={[customerName(r), r.hotel || r.phone].filter(Boolean).join(' · ')}><div className="dk-ell dk-list-ell">{customerName(r)}</div>{r.hotel || r.phone ? <div className="dk-ell dk-list-sub">{r.hotel || r.phone}</div> : null}</td>
                  <td className={`nowrap dk-list-when ${late ? 'dk-list-over' : ''}`}>{when(r.end_at)}{late ? ' · überfällig' : ''}</td>
                  <td className="nowrap">{r.items_out < r.items ? `${r.items_out} von ${r.items} offen` : `${r.items_out} offen`}</td>
                  {/* Saldo des Verleihs; 0 → „bezahlt“ (ein „–“ war neben „Geräte … offen“ missverständlich) */}
                  <td className={`num nowrap ${bal > 0.009 ? '' : 'dk-list-paid'}`}>{bal > 0.009 ? fmtMoney(bal) : bal < -0.009 ? `Guthaben ${fmtMoney(-bal)}` : 'bezahlt'}</td>
                </tr>
              );
            })}
            {!list.length && (
              <tr className="empty-row">
                <td colSpan={5}>
                  {loading && !data ? <Spinner /> : <EmptyState icon={Undo2} compact title={seg === 'late' ? 'Nichts überfällig' : seg === 'due' ? 'Bis heute nichts fällig' : 'Kein offener Verleih'} />}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ T9 Analyse (Kundenverlauf) */
export function AnalyseDialog({ open, onClose, customer, onOpen, onAkte }) {
  const now = useNow();
  const { data: detail, loading } = useApi(open && customer ? `/customers/${customer.id}` : null, null, ['rentals', 'reservations', 'customers', 'payments']);
  const rows = useMemo(() => historyRows(detail), [detail]);
  const st = detail?.stats;
  const openRes = (detail?.reservations || []).filter((r) => OPEN_RES.includes(r.status)).length;
  const running = (detail?.rentals || []).filter((r) => ['active', 'partial'].includes(r.status)).length;
  const unpaid = (detail?.rentals || []).filter((r) => r.status !== 'cancelled' && r.total - r.paid > 0.009).length;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Kundenverlauf"
      width={820}
      className="dk-list-dlg"
      footer={
        <>
          <span className="dk-list-hint">Klick auf einen Verleih zeigt ihn hier im Raster</span>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Schließen</button>
          <button type="button" className="btn btn-soft" onClick={onAkte} title="Kundenakte öffnen – ein offener Vorgang wird geparkt"><FolderOpen size={16} /> Akte öffnen</button>
        </>
      }
    >
      <div className="dk-an-head">
        <b className="dk-an-name">{customerName(customer)}</b>
        {customer?.customer_no ? <span className="dk-an-no">{customer.customer_no}</span> : null}
        <span className="dk-sp" />
        {st ? (
          <span className="dk-an-facts">
            <span><b>{st.rentals}</b> {st.rentals === 1 ? 'Verleih' : 'Verleihe'}</span>
            <span>Umsatz <b>{fmtMoney(st.revenue)}</b></span>
            <span>{running ? <b>{running}</b> : 'keine'} laufend</span>
            <span className={unpaid ? 'warn' : ''}>{unpaid ? <b>{unpaid}</b> : 'keine'} unbezahlt</span>
            <span>{openRes ? <b>{openRes}</b> : 'keine'} {openRes === 1 ? 'offene Reservierung' : 'offene Reservierungen'}</span>
          </span>
        ) : null}
      </div>
      {loading && !detail ? <Spinner /> : <HistoryList rows={rows} now={now} onOpen={onOpen} />}
    </Modal>
  );
}
