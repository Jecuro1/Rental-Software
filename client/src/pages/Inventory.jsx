import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Download, Tags, ScanLine, Layers, Package, ChevronRight, X, Printer, Settings } from 'lucide-react';
import { useFKeys, useRowNav } from '../lib/fkeys.jsx';
import { useMenuActions } from '../lib/menuActions.jsx';
import { api } from '../lib/api.js';
import { useApi, useDebounced } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { articleLabel, fmtMoney, customerName, numOrEmpty, numText, round2, STATUS } from '../lib/format.js';
import { useNow, toDate, dueText } from '../lib/when.js';
import { Button, Field, Input, Select, Modal, StatusBadge, ScanInput, Barcode, Tabs, useToast, useConfirm, beep, SearchBox, Segmented, TBMenu, Kbd, EmptyState, MoneyInput, Badge, FilterChips } from '../components/ui.jsx';
import { DateField, listStamp, DATE_HINT } from '../components/ListKit.jsx';
import CatIcon, { CatSquare } from '../components/CatIcon.jsx';
import { openPrint } from './RentalDetail.jsx';
import ImageBox, { Thumb } from '../components/ImageBox.jsx';
import { articleImage } from '../lib/images.js';

const ART_STATUS = Object.entries(STATUS).filter(([k]) => ['available', 'rented', 'service', 'defect', 'retired', 'sold'].includes(k)).map(([k, [l]]) => [k, l]);
const isActive = (a) => !['retired', 'sold'].includes(a.status);
/** Filter im Kopf: Aktiv (alles außer Archiv), einzelne Zustände, Archiv = ausgeschieden + verkauft */
const FILTERS = [
  ['', 'Aktiv', isActive],
  ['available', 'Verfügbar', (a) => a.status === 'available'],
  ['rented', 'Verliehen', (a) => a.status === 'rented'],
  ['service', 'Service', (a) => a.status === 'service'],
  ['defect', 'Defekt', (a) => a.status === 'defect', 'red'],
  ['archive', 'Archiv', (a) => !isActive(a), null, 'Ausgeschieden und verkauft']
];
/** Spalten der Artikelliste: per Zahnrad ein/aus und ordnen, pro Benutzer gemerkt (localStorage) */
const COLS = {
  bild: { label: 'Bild', text: () => '', sort: (a) => (articleImage(a) ? 0 : 1), cell: (a) => <Thumb name={articleImage(a)} />, cls: 'cl-img' },
  code: { label: 'Code', text: (a) => a.barcode, cell: (a) => <><b className="c2-main mono">{a.barcode}</b>{a.barcode2 && <span className="c2-sub">{a.barcode2}</span>}</>, cls: 'nowrap' },
  art: { label: 'Artikel', text: (a) => artName(a), cell: (a) => <div className="who"><CatSquare name={a.category_name} color={a.category_color} big /><div className="who-t"><b className="c2-main">{artName(a)}</b><span className="c2-sub">{[a.season, a.location].filter(Boolean).join(' · ')}</span></div></div>, cls: 'cl-flex' },
  gruppe: { label: 'Verleihgruppe', text: (a) => a.category_name, cell: (a) => a.category_name },
  marke: { label: 'Marke', text: (a) => a.brand || '', cell: (a) => a.brand || '–' },
  groesse: { label: 'Länge/Größe', text: (a) => (a.length_cm ? `${a.length_cm} cm` : a.size || ''), sort: (a) => a.length_cm ?? parseFloat(String(a.size || '').replace(',', '.')) ?? 0, cell: (a) => (a.length_cm ? `${a.length_cm} cm` : a.size || '–'), cls: 'nowrap' },
  status: { label: 'Verfügbarkeit', text: (a) => STATUS[a.status]?.[0] || a.status, cell: (a) => <StatusBadge status={a.status} />, cls: 'nowrap' },
  zustand: { label: 'Status', text: (a) => [a.item_state, a.service_lock ? 'Service-Sperre' : ''].filter(Boolean).join(' '), cell: (a) => <>{a.item_state && a.item_state !== 'OK' ? <Badge color={stateColor(a.item_state)} dot>{a.item_state}</Badge> : <span className="dash">OK</span>}{a.service_lock ? <span className="c2-sub amber">Service-Sperre</span> : null}</>, cls: 'nowrap' },
  verleihe: { label: 'Verleihe', num: true, text: (a) => a.rental_count || 0, cell: (a) => a.rental_count || 0 },
  tage: { label: 'Verleihtage', num: true, text: (a) => a.rental_days || 0, cell: (a) => a.rental_days || 0 },
  umsatz: { label: 'Umsatz', num: true, text: (a) => a.revenue || 0, cell: (a) => fmtMoney(a.revenue) },
  serie: { label: 'Seriennummer', text: (a) => a.serial_no || '', cell: (a) => a.serial_no || '–' },
  hersteller: { label: 'Herstellercode', text: (a) => a.manufacturer_code || '', cell: (a) => a.manufacturer_code || '–' },
  saison: { label: 'Saison', text: (a) => a.season || '', cell: (a) => a.season || '–' },
  ort: { label: 'Lagerplatz', text: (a) => a.location || '', cell: (a) => a.location || '–' },
  ek: { label: 'EK', num: true, text: (a) => a.purchase_price || 0, cell: (a) => (a.purchase_price ? fmtMoney(a.purchase_price) : '–') },
  vk: { label: 'VK', num: true, text: (a) => a.sale_price || 0, cell: (a) => (a.sale_price ? fmtMoney(a.sale_price) : '–') },
  service: { label: 'Letzter Service', text: (a) => a.last_service_at || '', cell: (a) => (a.last_service_at ? a.last_service_at.slice(0, 10).split('-').reverse().join('.') : '–'), cls: 'nowrap' },
  mehrfach: { label: 'Mehrfachverleih', text: (a) => (a.multi_rent ? 'ja' : ''), cell: (a) => (a.multi_rent ? 'ja' : '–') },
  anmerkung: { label: 'Anmerkung', text: (a) => a.notes || '', cell: (a) => a.notes || '–' }
};
const DEFAULT_ORDER = Object.keys(COLS);
const DEFAULT_HIDDEN = ['bild', 'serie', 'hersteller', 'saison', 'ort', 'ek', 'vk', 'service', 'mehrfach', 'anmerkung'];
function loadCols(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null');
    if (v?.order) return { order: [...v.order.filter((id) => COLS[id]), ...DEFAULT_ORDER.filter((id) => !v.order.includes(id))], hidden: [...(v.hidden || []).filter((id) => COLS[id]), ...DEFAULT_HIDDEN.filter((id) => !v.order.includes(id))] };
  } catch { /* unlesbar → Standard */ }
  return { order: DEFAULT_ORDER, hidden: DEFAULT_HIDDEN };
}
/** Zusatz-Filter (Chips) über der Liste */
const EXTRA_CHIPS = [
  ['', 'Alle'],
  ['frei', 'frei', (a) => a.status === 'available'],
  ['sperre', 'Service-Sperre', (a) => !!a.service_lock],
  ['zustand', 'Status nicht OK', (a) => a.item_state && a.item_state !== 'OK'],
  ['mehrfach', 'Mehrfachverleih', (a) => !!a.multi_rent],
  ['zweitcode', 'mit Zweitcode', (a) => !!a.barcode2]
];
function exportCsv(rows, cols) {
  const esc = (v) => { const t = String(v ?? ''); return /[";\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const txt = '﻿' + [cols.map((c) => COLS[c].label), ...rows.map((a) => cols.map((c) => COLS[c].text(a)))].map((r) => r.map(esc).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' }));
  const l = document.createElement('a');
  l.href = url;
  l.download = 'verleihartikel.csv';
  l.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function printList(rows, cols) {
  const w = window.open('', '_blank');
  if (!w) return;
  const h = (t) => String(t ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  w.document.write(`<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Verleihartikel</title><style>body{font:12px system-ui,sans-serif}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #ccc;padding:3px 6px;text-align:left}</style></head><body><h3>Verleihartikel (${rows.length})</h3><table><thead><tr>${cols.map((c) => `<th>${h(COLS[c].label)}</th>`).join('')}</tr></thead><tbody>${rows.map((a) => `<tr>${cols.map((c) => `<td>${h(COLS[c].text(a))}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`);
  w.document.close();
  w.focus();
  w.print();
}
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const artName = (a) => [a.brand, a.model].filter(Boolean).join(' ') || a.category_name;
/** frei/gesamt: ruhig, knapp (≤ 25 %) bernstein, nichts frei rot – wie „Jetzt frei“ auf der Theke */
const freeTone = (c) => (!c.total ? '' : !c.available ? 'red' : c.available / c.total <= 0.25 ? 'amber' : '');

export default function Inventory() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const [cat, setCat] = useState('');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const { data: cats } = useApi('/categories', null, ['categories', 'articles']);
  const { data, loading } = useApi('/articles', { category_id: cat, q: dq, all: 1, limit: 5000 }, ['articles']);
  const [edit, setEdit] = useState(null);
  const [bulk, setBulk] = useState(false);
  const [scanMode, setScanMode] = useState(false);
  const [selected, setSelected] = useState(new Set());
  const [cur, setCur] = useState(null);

  useEffect(() => {
    const id = params.get('id');
    if (id) api.get(`/articles/${id}`).then(setEdit);
  }, [params]);

  const counts = useMemo(() => Object.fromEntries(FILTERS.map(([k, , fn]) => [k, (data || []).filter(fn).length])), [data]);
  const [extra, setExtra] = useState('');
  const [brand, setBrand] = useState('');
  const [sort, setSort] = useState({ id: '', dir: 1 });
  const [colCfg, setColCfg] = useState(false);
  const [drag, setDrag] = useState(null);
  const { user } = useAuth();
  const colKey = `alpinrent.artikelSpalten.${user?.id ?? 'x'}`;
  const [colState, setColState] = useState(() => loadCols(colKey));
  useEffect(() => setColState(loadCols(colKey)), [colKey]);
  const { order: colOrder, hidden } = colState;
  const visCols = colOrder.filter((id) => !hidden.includes(id));
  const saveCols = (order, hid) => {
    setColState({ order, hidden: hid });
    try { localStorage.setItem(colKey, JSON.stringify({ order, hidden: hid })); } catch { /* voll */ }
  };
  const toggleCol = (id) => saveCols(colOrder, hidden.includes(id) ? hidden.filter((x) => x !== id) : [...hidden, id]);
  const moveCol = (from, to) => {
    if (from == null || to < 0 || from === to) return;
    const o = [...colOrder];
    const [x] = o.splice(from, 1);
    o.splice(to, 0, x);
    saveCols(o, hidden);
  };
  const base = useMemo(() => (data || []).filter(FILTERS.find(([k]) => k === status)[2]), [data, status]);
  const brandChips = useMemo(() => [...new Set((data || []).map((a) => a.brand).filter(Boolean))].sort(), [data]);
  const rows = useMemo(() => {
    const fn = EXTRA_CHIPS.find(([k]) => k === extra)?.[2] || (() => true);
    const out = base.filter((a) => fn(a) && (!brand || a.brand === brand));
    if (sort.id && COLS[sort.id]) {
      const v = COLS[sort.id].sort || COLS[sort.id].text;
      out.sort((x, y) => {
        const p = v(x), q2 = v(y);
        return (typeof p === 'number' && typeof q2 === 'number' ? p - q2 : String(p ?? '').localeCompare(String(q2 ?? ''), 'de', { numeric: true })) * sort.dir;
      });
    }
    return out;
  }, [base, extra, brand, sort]);
  const groups = useMemo(() => {
    const g = new Map();
    for (const c of cats || []) {
      const k = c.group_name || 'Sonstiges';
      if (!g.has(k)) g.set(k, []);
      g.get(k).push(c);
    }
    return [...g.entries()];
  }, [cats]);

  useEffect(() => {
    if (rows.length && !rows.some((a) => a.id === cur)) setCur(rows[0].id);
  }, [rows, cur]);

  const toggle = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const labelIds = selected.size ? [...selected] : cur ? [cur] : [];
  const printLabels = () => openPrint(`/print/labels?ids=${labelIds.join(',')}`);
  const openArticle = async (a) => a && setEdit(await api.get(`/articles/${a.id}`));
  const newArticle = () => setEdit({ status: 'available', condition: 'gut', category_id: cat || '' });

  useRowNav(rows, cur, setCur, openArticle);
  // F9 Hauptaktion · F10 Neu · F11 Nebenaktion · F12 Schalter (wie in allen Listen)
  useFKeys({
    F9: { label: 'Öffnen', fn: () => openArticle(rows.find((a) => a.id === cur)), disabled: !cur },
    F10: { label: 'Neuer Artikel', fn: newArticle, disabled: !can('manager') },
    F11: { label: 'Etiketten', fn: printLabels, disabled: !labelIds.length },
    F12: { label: 'Lager-Scan', fn: () => setScanMode(true) }
  });
  // Menüleiste (MENUE-SPEC §5.3): dieselben Funktionen wie Knöpfe und F-Tasten dieser Maske
  useMenuActions({
    'artikel.neu': can('manager') ? { on: true, fn: newArticle } : { on: false, reason: 'Nur Leitung' },
    'artikel.serie': can('manager') ? { on: true, fn: () => setBulk(true) } : { on: false, reason: 'Nur Leitung' },
    'artikel.etiketten': labelIds.length ? { on: true, fn: printLabels, sub: labelIds.length === 1 ? '1 Artikel gewählt' : `${labelIds.length} Artikel gewählt` } : { on: false, reason: 'Artikel in der Liste wählen' },
    'artikel.lagerscan': { on: true, fn: () => setScanMode(true) },
    'artikel.defekte': { on: true, fn: () => setStatus('defect') },
    'artikel.service': { on: true, fn: () => setStatus('service') }
  });

  const tot = (cats || []).reduce((s, c) => ({ total: s.total + c.total, available: s.available + c.available }), { total: 0, available: 0 });
  const catObj = (cats || []).find((c) => c.id == cat);
  const allSel = rows.length > 0 && rows.every((a) => selected.has(a.id));

  return (
    <div className="page fill">
      <div className="toolbar">
        <span className="title">Artikel</span>
        <Segmented value={status} onChange={setStatus} items={FILTERS.map(([k, l, , tone, title]) => [k, l, data ? counts[k] : null, tone, null, title])} />
        <div className="tb-spacer" />
        <button type="button" className="btn btn-quiet" onClick={() => setScanMode(true)} title="Status per Scanner setzen (Lager, Werkstatt)">
          <ScanLine size={17} /> Lager-Scan <Kbd>F12</Kbd>
        </button>
        <TBMenu items={[
          [selected.size ? `${selected.size} Etiketten drucken` : 'Etikett drucken', Tags, printLabels, !labelIds.length],
          can('manager') && ['Serienanlage', Layers, () => setBulk(true)],
          can('manager') && ['Artikelliste als CSV', Download, () => api.download('/articles/export.csv')]
        ]} />
        {can('manager') && <button type="button" className="btn btn-head" onClick={newArticle}><Plus size={17} /> Neuer Artikel <Kbd>F10</Kbd></button>}
      </div>

      <div className="inv-grid">
        <nav className="card inv-cats" aria-label="Kategorien">
          <div className="cat-list scroll-fade">
            <button type="button" className={!cat ? 'active' : ''} onClick={() => setCat('')}>
              <span className="cl-ico"><Package size={17} /></span>
              <span className="grow">Alle Kategorien</span>
              <span className="cl-n"><b>{tot.available}</b>/{tot.total}</span>
            </button>
            {groups.map(([g, list]) => (
              <div key={g} className="cat-sec">
                <div className="cat-group">{g}</div>
                {list.map((c) => (
                  <button type="button" key={c.id} className={cat == c.id ? 'active' : ''} onClick={() => setCat(cat == c.id ? '' : c.id)} title={`${c.available} frei · ${c.rented} verliehen · ${c.in_service} Service/Defekt`}>
                    <span className="cl-ico"><CatIcon name={c.name} size={17} /></span>
                    <span className="grow">{c.name}</span>
                    <span className="cl-n"><b className={freeTone(c)}>{c.available}</b>/{c.total}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </nav>

        <section className="card lst">
          <div className="lst-head">
            <SearchBox value={q} onChange={setQ} placeholder="Code, Zweitcode, Bezeichnung, Marke, Länge/Größe, Seriennr. …" autoFocus />
            {catObj && (
              <span className="chip-wrap">
                <button type="button" className="chip-btn on" onClick={() => setCat('')} title="Kategorie aufheben">
                  <CatIcon name={catObj.name} size={17} /><span>{catObj.name}</span>
                </button>
                <button type="button" className="chip-x" title="Kategorie aufheben" aria-label="Kategorie aufheben" onClick={() => setCat('')}><X size={15} strokeWidth={2.2} /></button>
              </span>
            )}
            {selected.size > 0 && (
              <span className="sel-note">
                <b>{selected.size} markiert</b>
                <button type="button" className="link-btn" onClick={printLabels}>Etiketten drucken</button>
                <button type="button" className="link-btn quiet" onClick={() => setSelected(new Set())}>Aufheben</button>
              </span>
            )}
            {/* Anzahl nennen Segmente und Fußzeile – hier nur der Ladezustand */}
            {loading && !data && <span className="lst-count">Lade …</span>}
          </div>
          <div className="inv-tools">
            <FilterChips items={EXTRA_CHIPS.map(([k, l, fn]) => [k, l, k ? base.filter(fn).length : null])} value={extra} onChange={setExtra} />
            {brandChips.length > 1 && <Select aria-label="Marke" placeholder="Alle Marken" className="inv-sel" options={brandChips.map((b) => [b, b])} value={brand} onChange={(e) => setBrand(e.target.value)} />}
            <span className="lst-count" data-testid="treffer">{plural(rows.length, 'Treffer', 'Treffer')}</span>
            <div className="grow" />
            <button type="button" className="btn btn-quiet btn-sm" title="Liste als CSV" onClick={() => exportCsv(rows, visCols)}><Download size={15} /> CSV</button>
            <button type="button" className="btn btn-quiet btn-sm" title="Liste drucken" onClick={() => printList(rows, visCols)}><Printer size={15} /> Drucken</button>
            <span className="inv-cfg">
              <button type="button" className="btn btn-quiet btn-sm" aria-label="Spalten wählen" title="Spalten wählen" onClick={() => setColCfg((v) => !v)}><Settings size={15} /></button>
              {colCfg && (
                <div className="inv-cfg-pop card" role="dialog" aria-label="Spalten">
                  <b>Spalten</b>
                  {colOrder.map((id, i) => (
                    <div key={id} className="inv-cfg-row" draggable onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => moveCol(drag, i)}>
                      <label className="check"><input type="checkbox" checked={!hidden.includes(id)} onChange={() => toggleCol(id)} /> {COLS[id].label}</label>
                      <button type="button" className="icon-btn" title="Nach oben" disabled={!i} onClick={() => moveCol(i, i - 1)}>↑</button>
                    </div>
                  ))}
                  <button type="button" className="link-btn" onClick={() => saveCols(DEFAULT_ORDER, DEFAULT_HIDDEN)}>Standard</button>
                </div>
              )}
            </span>
          </div>
          <div className="lst-scroll has-foot">
            <table className="table t2 lst-table inv-table">
              <thead>
                <tr>
                  <th className="ck-col">
                    <input type="checkbox" aria-label="Alle markieren" checked={allSel} onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((a) => a.id)) : new Set())} />
                  </th>
                  {visCols.map((id) => (
                    <th key={id} className={`sortable ${COLS[id].num ? 'num' : ''}`} onClick={() => setSort((x) => ({ id, dir: x.id === id ? -x.dir : 1 }))} aria-sort={sort.id === id ? (sort.dir > 0 ? 'ascending' : 'descending') : undefined}>
                      {COLS[id].label}{sort.id === id ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}
                    </th>
                  ))}
                  <th className="ra-col"><span className="sr-only">Aktion</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id} className={`clickable ${cur === a.id ? 'sel' : ''} ${selected.has(a.id) ? 'marked' : ''} ${isActive(a) ? '' : 'row-muted'} ${a.status === 'defect' ? 'is-over' : ''}`}
                    onClick={() => setCur(a.id)} onDoubleClick={() => openArticle(a)}>
                    <td className="ck-col" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" aria-label={`${a.barcode} markieren`} checked={selected.has(a.id)} onChange={() => toggle(a.id)} />
                    </td>
                    {visCols.map((id) => <td key={id} className={COLS[id].num ? 'num nowrap' : COLS[id].cls || ''}>{COLS[id].cell(a)}</td>)}
                    <td className="ra-col">
                      <button type="button" className="btn btn-sm ra" title="Artikel öffnen (Enter)" onClick={(e) => { e.stopPropagation(); openArticle(a); }}>Öffnen <ChevronRight size={15} /></button>
                    </td>
                  </tr>
                ))}
                {!rows.length && (
                  <tr className="empty-row">
                    <td colSpan={visCols.length + 2}>{loading ? 'Lade …' : <EmptyState icon={Package} title="Keine Artikel in dieser Ansicht">{q || cat ? 'Suche oder Kategorie anpassen' : 'Oben einen anderen Filter wählen'}</EmptyState>}</td>
                  </tr>
                )}
              </tbody>
              {rows.length > 0 && (
                <tfoot>
                  <tr>
                    <td />
                    <td colSpan={visCols.length + 1}>
                      <span className="c2-main">{plural(rows.length, 'Artikel', 'Artikel')} · {plural(rows.reduce((s, a) => s + (a.rental_count || 0), 0), 'Verleih', 'Verleihe')} · Umsatz {fmtMoney(rows.reduce((s, a) => s + (a.revenue || 0), 0))}</span>
                      <span className="c2-sub lst-keys">↑ ↓ wählen · Enter oder Doppelklick öffnet · F11 Etiketten · Spaltenkopf sortiert</span>
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>
      </div>

      <ArticleModal value={edit} cats={cats} onClose={() => { setEdit(null); if (params.get('id')) setParams({}); }} />
      <BulkModal open={bulk} cats={cats} onClose={() => setBulk(false)} />
      <StatusScanModal open={scanMode} onClose={() => setScanMode(false)} />
    </div>
  );
}

/** Feld mit Einheit rechts im Feld */
const Unit = ({ u, ...p }) => (
  <span className="unit-in"><Input type="number" {...p} /><i>{u}</i></span>
);

/** Artikelstatus (Zustand) als farbiges Schild */
export const ITEM_STATES = [
  ['OK', 'green'], ['Defekt', 'red'], ['Verschlissen', 'amber'], ['Verschliffen', 'amber'], ['Gestohlen', 'red'], ['Abgängig', 'red']
];
const stateColor = (s) => ITEM_STATES.find(([k]) => k === s)?.[1] || 'gray';
/** Feldnamen im Reiter „Verlauf“ */
const FIELD_LABEL = {
  barcode: 'Code', barcode2: 'Zweitcode', manufacturer_code: 'Herstellercode', serial_no: 'Seriennummer', item_state: 'Status',
  service_lock: 'Service-Sperre', status: 'Verfügbarkeit', category_id: 'Verleihgruppe', model_id: 'Modell', binding_id: 'Bindung',
  brand: 'Marke', model: 'Bezeichnung', size: 'Größe', length_cm: 'Länge', purchase_price: 'EK', sale_price: 'VK', multi_rent: 'Mehrfachverleih',
  notes: 'Anmerkung', notes_popup: 'Anmerkung als Popup', product_id: 'Verkaufsartikel', attrs: 'Zusatzfelder', location: 'Lagerplatz',
  season: 'Saison', purchase_date: 'Kaufdatum', condition: 'Zustand', last_service_at: 'Letzter Service'
};
const changeText = (raw) => {
  if (!raw) return '';
  try {
    const d = JSON.parse(raw);
    return Object.entries(d).map(([k, v]) => {
      if (!Array.isArray(v)) return `${FIELD_LABEL[k] || k}: ${typeof v === 'object' ? 'geändert' : STATUS[v]?.[0] || v}`;
      const show = (x) => (x == null || x === '' ? '–' : k === 'attrs' ? 'geändert' : STATUS[x]?.[0] || String(x));
      return k === 'attrs' ? 'Zusatzfelder geändert' : `${FIELD_LABEL[k] || k}: ${show(v[0])} → ${show(v[1])}`;
    }).join(' · ');
  } catch {
    return raw;
  }
};
/** Eigenschaft der Geräteart: length_cm und size sind eigene Spalten, alles andere steht in attrs */
const propGet = (a, key) => (key === 'length_cm' || key === 'size' ? a[key] ?? '' : a.attrs?.[key] ?? '');
const propSet = (a, key, v) => (key === 'length_cm' || key === 'size' ? { ...a, [key]: v } : { ...a, attrs: { ...(a.attrs || {}), [key]: v } });

function ArticleModal({ value, cats, onClose }) {
  const toast = useToast();
  const nav = useNavigate();
  const now = useNow();
  const { can } = useAuth();
  const [a, setA] = useState(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('data');
  const [badDate, setBadDate] = useState(false); // Kaufdatum unlesbar → Speichern gesperrt
  const [saleCode, setSaleCode] = useState('');
  const [newImg, setNewImg] = useState(null); // Bild für einen neuen Artikel – wird nach dem Anlegen hochgeladen
  const open = !!value;
  const { data: models } = useApi(open ? '/models' : null, null, ['masterdata']);
  const { data: bindings } = useApi(open ? '/bindings' : null, null, ['masterdata']);
  const { data: brands } = useApi(open ? '/brands' : null, null, ['masterdata']);
  useEffect(() => {
    setA(value ? { item_state: 'OK', service_lock: 0, multi_rent: 0, notes_popup: 0, ...value, attrs: value.attrs || {} } : value);
    setTab('data');
    setBadDate(false);
    setSaleCode(value?.product_barcode || '');
    setNewImg(null);
  }, [value]);
  if (!a) return null;
  const ro = !can('manager');
  const f = (k) => ({ value: a[k] ?? '', onChange: (e) => setA({ ...a, [k]: e.target.value }), disabled: ro });
  const flag = (k) => ({ checked: !!a[k], disabled: ro, onChange: (e) => setA({ ...a, [k]: e.target.checked ? 1 : 0 }) });
  const cat = (cats || []).find((c) => c.id == a.category_id);
  const props = cat?.properties || [];
  const hasBinding = !!cat?.has_binding;
  const modelList = (models || []).filter((m) => (m.active || m.id == a.model_id) && (!cat?.device_type_id || !m.device_type_id || m.device_type_id === cat.device_type_id));
  const binding = (bindings || []).find((b) => b.id == a.binding_id);
  const missing = props.filter((p) => p.required && String(propGet(a, p.key)).trim() === '').map((p) => p.label);

  /** Modell wählen: Bezeichnung, Marke, EK und VK (+ Bindungspreis) kommen aus dem Modell */
  const pickModel = (id) => {
    const m = (models || []).find((x) => x.id == id);
    if (!m) return setA({ ...a, model_id: id || null });
    setA({
      ...a, model_id: m.id, model: m.name, brand: m.brand_name || a.brand, season: a.season || m.year || '',
      purchase_price: m.purchase_price ? numText(round2(m.purchase_price + (binding?.purchase_price || 0))) : a.purchase_price,
      sale_price: m.sale_price ? numText(round2(m.sale_price + (binding?.sale_price || 0))) : a.sale_price
    });
  };
  const pickBinding = (id) => {
    const b = (bindings || []).find((x) => x.id == id);
    const m = (models || []).find((x) => x.id == a.model_id);
    const next = { ...a, binding_id: id || null };
    // Preise neu aus Modell + Bindung, wenn ein Modell gewählt ist
    if (m) {
      if (m.purchase_price || b?.purchase_price) next.purchase_price = numText(round2((m.purchase_price || 0) + (b?.purchase_price || 0)));
      if (m.sale_price || b?.sale_price) next.sale_price = numText(round2((m.sale_price || 0) + (b?.sale_price || 0)));
    }
    setA(next);
  };
  /** Verkaufsartikel nachschlagen (lokale Tabelle – die Warenwirtschafts-Schnittstelle gibt es noch nicht) */
  const takeSale = async () => {
    const code = saleCode.trim();
    if (!code) return toast.error('Barcode des Verkaufsartikels eingeben oder scannen');
    try {
      const p = await api.get(`/products/lookup/${encodeURIComponent(code)}`);
      setA({ ...a, product_id: p.id, product_name: p.name, model: p.name || a.model, purchase_price: p.purchase_price != null ? numText(p.purchase_price) : a.purchase_price, sale_price: numText(p.price) });
      toast(`Daten von „${p.name}“ übernommen (Bezeichnung, EK, VK)`);
    } catch (e) {
      toast.error(e);
    }
  };

  const save = async () => {
    if (badDate) return toast.error(DATE_HINT);
    if (missing.length) return toast.error(`Pflichtfelder fehlen: ${missing.join(', ')}`);
    /*
     * Bestehender Artikel: nur die im Dialog geänderten Felder schicken. Status, Service-Datum und Notizen ändern sich
     * nebenbei über Verleihmaske, Rückgabe und Lager-Scan – der beim Öffnen geladene Stand darf sie nicht still zurückschreiben
     * (sonst stünde ein inzwischen verliehener Artikel wieder auf „verfügbar“ oder ein zurückgenommener auf „verliehen“).
     */
    const orig = { ...value, attrs: value.attrs || {} };
    const same = (k, v) => (k === 'attrs' ? JSON.stringify(v) === JSON.stringify(orig.attrs) : v === orig[k]);
    const body = a.id ? Object.fromEntries(Object.entries(a).filter(([k, v]) => !same(k, v))) : { ...a };
    // Preise mit Komma („249,90“) als Zahl
    for (const k of ['purchase_price', 'sale_price']) if (!a.id || k in body) body[k] = numOrEmpty(a[k]);
    delete body.image;
    delete body.model_image;
    if (a.id && !Object.keys(body).length) return onClose(); // nichts geändert
    setBusy(true);
    try {
      if (a.id && 'status' in body && (await api.get(`/articles/${a.id}`)).status === 'rented') {
        // Status von Hand geändert, der Artikel wurde aber inzwischen ausgegeben – folgt jetzt der Rückgabe
        throw new Error('Artikel wurde inzwischen verliehen – Status folgt der Rückgabe');
      }
      if (a.id) await api.put(`/articles/${a.id}`, body);
      else {
        const { id } = await api.post('/articles', body);
        if (newImg) await api.put(`/articles/${id}/image`, { data: newImg });
      }
      toast('Artikel gespeichert');
      onClose();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  /** Bild: bestehender Artikel sofort speichern, neuer Artikel nach dem Anlegen */
  const modelImage = (models || []).find((m) => m.id == a.model_id)?.image ?? (a.model_id == value?.model_id ? a.model_image : null);
  const uploadImage = async (data) => {
    if (!a.id) return setNewImg(data);
    const { image } = await api.put(`/articles/${a.id}/image`, { data });
    setA((x) => ({ ...x, image }));
    toast('Bild gespeichert');
  };
  const removeImage = async () => {
    if (!a.id) return setNewImg(null);
    try {
      await api.del(`/articles/${a.id}/image`);
      setA((x) => ({ ...x, image: null }));
      toast('Bild entfernt');
    } catch (e) {
      toast.error(e);
    }
  };
  const imageBox = (
    <ImageBox image={a.image} pending={newImg} fallback={modelImage} disabled={ro} onUpload={uploadImage} onRemove={removeImage} label="Artikelbild" />
  );

  const stats = a.id && [
    plural(a.rental_count || 0, 'Verleih', 'Verleihe'),
    plural(a.rental_days || 0, 'Verleihtag', 'Verleihtage'),
    `Umsatz ${fmtMoney(a.revenue)}`,
    a.purchase_price > 0 && `Amortisation ${Math.round((a.revenue / a.purchase_price) * 100)} %`,
    a.last_service_at && `Letzter Service ${listStamp(a.last_service_at, now, false)}`
  ].filter(Boolean);

  return (
    <Modal
      open
      onClose={onClose}
      title={a.id ? <span className="art-title">{artName(a)} <Badge color={stateColor(a.item_state)} dot>{a.item_state}</Badge>{a.service_lock ? <Badge color="amber">Service-Sperre</Badge> : null}</span> : 'Neuer Artikel'}
      width={900}
      footer={
        <>
          {a.id && <Button variant="quiet" icon={Tags} onClick={() => openPrint(`/print/labels?ids=${a.id}`)}>Etikett drucken</Button>}
          {badDate && <span className="foot-note warn">{DATE_HINT}</span>}
          {!badDate && missing.length > 0 && <span className="foot-note warn">Pflicht: {missing.join(', ')}</span>}
          <div className="grow" />
          <Button variant="ghost" onClick={onClose}>{ro ? 'Schließen' : 'Abbrechen'}</Button>
          {!ro && <Button variant="primary" loading={busy} disabled={badDate} onClick={save}>Speichern</Button>}
        </>
      }
    >
      <div className={`art-head${a.id ? '' : ' new'}`}>
        {a.id && <Tabs tabs={[['data', 'Stammdaten'], ['history', 'Verleih-Historie', a.history?.length], ['service', 'Werkstatt', a.services?.length], ['log', 'Verlauf', a.changes?.length]]} value={tab} onChange={setTab} />}
        <div className="art-media">
          {a.id && <Barcode value={a.barcode} height={34} />}
          {imageBox}
        </div>
      </div>
      {tab === 'data' && (
        <form className="art-form" onSubmit={(e) => { e.preventDefault(); if (!ro) save(); }}>
          <button type="submit" hidden />
          <div className="form-grid g4">
            <Field label="Code *"><Input autoFocus={!a.id} {...f('barcode')} aria-label="Code" /></Field>
            <Field label="Zweitcode" hint="auch scanbar"><Input {...f('barcode2')} aria-label="Zweitcode" /></Field>
            <Field label="Herstellercode"><Input {...f('manufacturer_code')} /></Field>
            <Field label="Seriennummer"><Input {...f('serial_no')} /></Field>
            <Field label="Status"><Select options={ITEM_STATES.map(([k]) => [k, k])} {...f('item_state')} aria-label="Artikelstatus" /></Field>
            <Field label="Verfügbarkeit" hint={a.status === 'rented' ? 'folgt der Rückgabe' : undefined}>
              <Select options={ART_STATUS} {...f('status')} disabled={a.status === 'rented' || ro} />
            </Field>
            <div className="field span2 set-checks art-checks">
              <label className="check"><input type="checkbox" {...flag('service_lock')} /> Service-Sperre</label>
              <label className="check" title="Artikel darf gleichzeitig in mehreren Verleihen stehen"><input type="checkbox" {...flag('multi_rent')} /> Mehrfachverleih</label>
            </div>
          </div>

          <div className="art-sec">Artikeldaten</div>
          <div className="form-grid g4">
            <Field label="Verleihgruppe *"><Select placeholder="wählen" options={(cats || []).filter((c) => c.active || c.id == a.category_id).map((c) => [c.id, c.name])} {...f('category_id')} /></Field>
            <Field label="Modell" hint="füllt Bezeichnung, Marke, EK/VK"><Select placeholder="– ohne –" options={modelList.map((m) => [m.id, [m.brand_name, m.name, m.year].filter(Boolean).join(' ')])} value={a.model_id ?? ''} disabled={ro} onChange={(e) => pickModel(e.target.value)} aria-label="Modell" /></Field>
            <Field label="Marke"><Input list="art-brands" {...f('brand')} /></Field>
            <Field label="Bezeichnung"><Input {...f('model')} aria-label="Bezeichnung" /></Field>
            {hasBinding && (
              <Field label="Bindung"><Select placeholder="– ohne –" options={(bindings || []).filter((b) => b.active || b.id == a.binding_id).map((b) => [b.id, [b.name, b.type].filter(Boolean).join(' · ')])} value={a.binding_id ?? ''} disabled={ro} onChange={(e) => pickBinding(e.target.value)} aria-label="Bindung" /></Field>
            )}
            {props.map((p) => (
              <Field key={p.key} label={`${p.label}${p.required ? ' *' : ''}`}>
                <Input value={propGet(a, p.key)} disabled={ro} aria-label={p.label} inputMode={p.key === 'length_cm' ? 'numeric' : undefined}
                  onChange={(e) => setA(propSet(a, p.key, e.target.value))} />
              </Field>
            ))}
            {!props.some((p) => p.key === 'length_cm') && !cat?.device_type_id && <Field label="Länge"><Unit u="cm" {...f('length_cm')} /></Field>}
            {!props.some((p) => p.key === 'size') && !cat?.device_type_id && <Field label="Größe"><Input {...f('size')} placeholder="z. B. 27,5 MP / M" /></Field>}
            <Field label="Saison"><Input {...f('season')} placeholder="2026/27" /></Field>
            <Field label="Lagerplatz"><Input {...f('location')} placeholder="z. B. Regal A3" /></Field>
            <Field label="Kaufdatum"><DateField value={a.purchase_date || ''} disabled={ro} onChange={(v) => setA({ ...a, purchase_date: v })} onBad={setBadDate} /></Field>
            <Field label="Zustand (Optik)"><Select options={['neu', 'sehr gut', 'gut', 'gebraucht', 'abgenutzt'].map((x) => [x, x])} {...f('condition')} /></Field>
          </div>
          <datalist id="art-brands">{(brands || []).filter((b) => b.active).map((b) => <option key={b.id} value={b.name} />)}</datalist>
          {cat && !cat.device_type_id && <p className="muted art-hint">Die Verleihgruppe hat keine Geräteart – Zusatzfelder unter Verleih-Stammdaten › Verleihgruppen festlegen.</p>}

          <div className="art-sec">Preise &amp; Verkaufsartikel</div>
          <div className="form-grid g4">
            <Field label="Einkaufspreis"><MoneyInput value={numText(a.purchase_price ?? '')} disabled={ro} ariaLabel="Einkaufspreis" onChange={(v) => setA({ ...a, purchase_price: v })} /></Field>
            <Field label="Verkaufspreis" hint={binding?.sale_price ? `inkl. Bindung ${fmtMoney(binding.sale_price)}` : undefined}><MoneyInput value={numText(a.sale_price ?? '')} disabled={ro} ariaLabel="Verkaufspreis" onChange={(v) => setA({ ...a, sale_price: v })} /></Field>
            <Field label="Verkaufsartikel" span={2} hint={a.product_name ? `verknüpft: ${a.product_name}` : 'Barcode aus der Warenwirtschaft'}>
              <div className="art-take">
                <Input value={saleCode} disabled={ro} aria-label="Verkaufsartikel" onChange={(e) => setSaleCode(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); takeSale(); } }} />
                {!ro && <Button variant="quiet" onClick={(e) => { e.preventDefault(); takeSale(); }}>Daten aus Warenwirtschaft übernehmen</Button>}
              </div>
            </Field>
          </div>

          <div className="form-grid g4">
            <Field label="Anmerkung" span={3}><Input {...f('notes')} placeholder="z. B. Kratzer am Belag" /></Field>
            <div className="field set-checks art-checks">
              <label className="check" title="Anmerkung erscheint beim Scannen in der Verleihmaske"><input type="checkbox" {...flag('notes_popup')} /> als Popup zeigen</label>
            </div>
          </div>
          {stats && <div className="art-stats">{stats.map((s) => <span key={s}>{s}</span>)}</div>}
        </form>
      )}
      {tab === 'log' && (
        <div className="art-tab-scroll scroll-fade">
          <table className="table t2">
            <thead><tr><th>Zeit</th><th>Benutzer</th><th>Änderung</th></tr></thead>
            <tbody>
              {(a.changes || []).map((c) => (
                <tr key={c.id}>
                  <td className="nowrap">{listStamp(c.created_at, now)}</td>
                  <td className="nowrap">{c.user_name || '–'}</td>
                  <td className="cl-flex">{c.action === 'create' ? 'Angelegt' : c.action === 'status' ? `Status: ${changeText(c.details)}` : changeText(c.details) || 'Geändert'}</td>
                </tr>
              ))}
              {!a.changes?.length && <tr className="empty-row slim"><td colSpan={3}><EmptyState compact icon={Package} title="Noch keine Änderungen protokolliert" /></td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {tab === 'history' && (
        <div className="art-tab-scroll scroll-fade">
          <table className="table t2">
            <thead><tr><th>Verleih</th><th>Zeitraum</th><th>Bemerkung</th><th className="num">Preis</th></tr></thead>
            <tbody>
              {(a.history || []).map((h) => {
                // überfällig wie in Verträgen und Vertrag-Detail: rot „überfällig seit …“ statt grau „Rückgabe …“
                const late = !h.returned_at && !!h.end_at && toDate(h.end_at) < now;
                return (
                  <tr key={h.id} className="clickable" title="Verleih öffnen" onClick={() => { onClose(); nav(`/vertraege/${h.rental_id}`); }}>
                    <td>
                      <b className="c2-main">{customerName(h)}</b>
                      <span className="c2-sub">{h.contract_no}</span>
                    </td>
                    <td className="nowrap">
                      <span className="c2-main">{listStamp(h.issued_at || h.start_at, now, false)} → {h.returned_at ? listStamp(h.returned_at, now, false) : 'unterwegs'}</span>
                      <span className="c2-sub">{h.returned_at ? 'zurück' : late ? <b className="red">{dueText(h.end_at, now)}</b> : `Rückgabe ${listStamp(h.end_at, now)}`}</span>
                    </td>
                    <td className={h.damage_note ? 'amber' : 'muted'}>{h.damage_note || '–'}</td>
                    <td className="num">{fmtMoney(h.price)}</td>
                  </tr>
                );
              })}
              {!a.history?.length && <tr className="empty-row slim"><td colSpan={4}><EmptyState compact icon={Package} title="Noch nie verliehen" /></td></tr>}
            </tbody>
          </table>
        </div>
      )}
      {tab === 'service' && (
        <div className="art-tab-scroll scroll-fade">
          <table className="table t2">
            <thead><tr><th>Auftrag</th><th>Zeitraum</th><th>Notiz</th><th>Status</th></tr></thead>
            <tbody>
              {(a.services || []).map((s) => (
                <tr key={s.id}>
                  <td className="nowrap"><b className="c2-main">{s.order_no}</b></td>
                  <td className="nowrap">
                    <span className="c2-main">{listStamp(s.created_at, now)}</span>
                    <span className="c2-sub">{s.done_at ? `fertig ${listStamp(s.done_at, now)}` : 'in Arbeit'}</span>
                  </td>
                  <td className="cl-flex">{s.notes || '–'}</td>
                  <td className="nowrap"><StatusBadge status={s.status} /></td>
                </tr>
              ))}
              {!a.services?.length && <tr className="empty-row slim"><td colSpan={4}><EmptyState compact icon={Package} title="Keine Werkstatt-Aufträge" /></td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}

const EMPTY_BULK = { count: 10, start_barcode: '', category_id: '', brand: '', model: '', length_cm: '', sizes: '', season: '', purchase_price: '' };

function BulkModal({ open, cats, onClose }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [b, setB] = useState(EMPTY_BULK);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setB(EMPTY_BULK); }, [open]);
  const f = (k) => ({ value: b[k], onChange: (e) => setB({ ...b, [k]: e.target.value }) });
  // wie der Server: Anzahl je Größe × Größen (ohne Größen: Anzahl)
  const sizes = String(b.sizes).split(',').map((s) => s.trim()).filter(Boolean).length || 1;
  const n = Math.min(Number(b.count) || 0, 1000) * sizes;
  const ready = b.category_id && b.start_barcode && n > 0;
  const save = async () => {
    if (!ready) return toast.error('Kategorie, Start-Barcode und Anzahl angeben');
    setBusy(true);
    try {
      const r = await api.post('/articles/bulk', { ...b, purchase_price: numOrEmpty(b.purchase_price) });
      toast(`${r.length} Artikel angelegt`);
      onClose();
      if (r.length && (await confirm({ title: 'Etiketten drucken?', message: `${plural(r.length, 'Artikel wurde', 'Artikel wurden')} angelegt (${r[0].barcode}${r.length > 1 ? ` bis ${r.at(-1).barcode}` : ''}).`, ok: 'Etiketten drucken' }))) {
        openPrint(`/print/labels?ids=${r.map((x) => x.id).join(',')}`);
      }
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Serienanlage" width={760}
      footer={<><span className="foot-note">Barcodes fortlaufend – belegte werden übersprungen.</span><div className="grow" /><Button variant="ghost" onClick={onClose}>Abbrechen</Button><Button variant="primary" loading={busy} disabled={!ready} onClick={save}>{n > 0 ? `${plural(n, 'Artikel', 'Artikel')} anlegen` : 'Anlegen'}</Button></>}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <button type="submit" hidden />
        <div className="form-grid g4">
          <Field label="Kategorie *"><Select placeholder="wählen" options={(cats || []).map((c) => [c.id, c.name])} {...f('category_id')} /></Field>
          <Field label="Start-Barcode *" span={2}><Input autoFocus {...f('start_barcode')} placeholder="z. B. SKI2027-0001" /></Field>
          <Field label="Anzahl je Größe"><Input type="number" min="1" {...f('count')} /></Field>
          <Field label="Marke"><Input {...f('brand')} /></Field>
          <Field label="Modell"><Input {...f('model')} /></Field>
          <Field label="Länge"><Unit u="cm" {...f('length_cm')} /></Field>
          <Field label="Saison"><Input {...f('season')} placeholder="2026/27" /></Field>
          <Field label="Größen" hint="mit Komma trennen – je Größe die gewählte Anzahl" span={3}><Input {...f('sizes')} placeholder="z. B. 25,5 MP, 26,5 MP" /></Field>
          <Field label="Einkaufspreis je Stück"><MoneyInput value={b.purchase_price} ariaLabel="Einkaufspreis je Stück" onChange={(v) => setB({ ...b, purchase_price: v })} /></Field>
        </div>
      </form>
    </Modal>
  );
}

// Ziele mit denselben Wörtern wie Status-Abzeichen und Filter (Verfügbar · Service · Defekt · Ausgeschieden)
const SCAN_TARGETS = ['available', 'service', 'defect', 'retired'].map((k) => [k, STATUS[k][0]]);

/** Schnell-Statusänderung per Scanner im Lager / in der Werkstatt */
function StatusScanModal({ open, onClose }) {
  const toast = useToast();
  const now = useNow();
  const [target, setTarget] = useState('available');
  const [log, setLog] = useState([]);
  useEffect(() => { if (open) setLog([]); }, [open]);
  return (
    <Modal open={open} onClose={onClose} title="Lager-Scan" width={640}
      footer={<><span className="foot-note">{log.length ? `${plural(log.length, 'Artikel', 'Artikel')} geändert` : 'Jeder Scan setzt den gewählten Status.'}</span><div className="grow" /><Button variant="primary" onClick={onClose}>Fertig</Button></>}>
      <div className="field mb">
        <span className="field-label">Status setzen auf</span>
        <Segmented value={target} onChange={setTarget} items={SCAN_TARGETS.map(([v, l]) => [v, l])} />
      </div>
      <ScanInput
        big
        placeholder="Artikel scannen …"
        onScan={async (code) => {
          try {
            const a = await api.post('/articles/status', { barcode: code, status: target });
            setLog((l) => [{ ...a, at: new Date() }, ...l].slice(0, 30));
            beep();
          } catch (e) {
            toast.error(e);
          }
        }}
      />
      {log.length > 0 && (
        <div className="scan-log scroll-fade">
          {log.map((a, i) => (
            <div key={i} className="scan-log-row">
              <span className="grow">
                <b>{articleLabel(a) || a.barcode}</b>
                <small>{a.barcode} · {listStamp(a.at, now).slice(-5)}</small>
              </span>
              <StatusBadge status={a.status} />
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
