import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Download, Tags, ScanLine, Layers, Package, ChevronRight, X } from 'lucide-react';
import { useFKeys, useRowNav } from '../lib/fkeys.jsx';
import { useMenuActions } from '../lib/menuActions.jsx';
import { api } from '../lib/api.js';
import { useApi, useDebounced } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { articleLabel, condWarn, fmtMoney, customerName, numOrEmpty, numText, STATUS } from '../lib/format.js';
import { useNow, toDate, dueText } from '../lib/when.js';
import { Button, Field, Input, Select, Modal, StatusBadge, ScanInput, Barcode, Tabs, useToast, useConfirm, beep, SearchBox, Segmented, TBMenu, Kbd, EmptyState, MoneyInput } from '../components/ui.jsx';
import { DateField, listStamp, DATE_HINT } from '../components/ListKit.jsx';
import CatIcon, { CatSquare } from '../components/CatIcon.jsx';
import { openPrint } from './RentalDetail.jsx';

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
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const artName = (a) => [a.brand, a.model].filter(Boolean).join(' ') || a.category_name;
const artSub = (a) => [a.barcode, a.length_cm ? `${a.length_cm} cm` : '', a.size ? `Gr. ${a.size}` : '', a.season].filter(Boolean).join(' · ');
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
  const rows = useMemo(() => (data || []).filter(FILTERS.find(([k]) => k === status)[2]), [data, status]);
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
            <SearchBox value={q} onChange={setQ} placeholder="Barcode, Marke, Modell, Größe, Seriennr. …" autoFocus />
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
          <div className="lst-scroll has-foot">
            <table className="table t2 lst-table">
              <thead>
                <tr>
                  <th className="ck-col">
                    <input type="checkbox" aria-label="Alle markieren" checked={allSel} onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((a) => a.id)) : new Set())} />
                  </th>
                  <th style={{ width: '38%' }}>Artikel</th>
                  <th className="col-cat">Kategorie</th>
                  <th>Status</th>
                  <th className="num">Umsatz</th>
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
                    <td className="cl-flex">
                      <div className="who">
                        <CatSquare name={a.category_name} color={a.category_color} big />
                        <div className="who-t">
                          <b className="c2-main">{artName(a)}</b>
                          <span className="c2-sub">{artSub(a)}</span>
                        </div>
                      </div>
                    </td>
                    <td className="cl-flex">
                      {/* nur Text – das Kategorie-Symbol steht schon vorne in der Artikelzeile */}
                      <span className="c2-main">{a.category_name}</span>
                      {(condWarn(a) || a.location) && (
                        <span className="c2-sub">
                          {condWarn(a) && <span className="amber">{a.condition}</span>}
                          {condWarn(a) && a.location && ' · '}
                          {a.location}
                        </span>
                      )}
                    </td>
                    <td className="nowrap"><StatusBadge status={a.status} /></td>
                    <td className="num nowrap">
                      <span className="c2-main">{fmtMoney(a.revenue)}</span>
                      <span className="c2-sub">{a.rental_count ? `${a.rental_count}× verliehen` : a.status === 'rented' ? 'erster Einsatz' : 'noch nie verliehen'}</span>
                    </td>
                    <td className="ra-col">
                      <button type="button" className="btn btn-sm ra" title="Artikel öffnen (Enter)" onClick={(e) => { e.stopPropagation(); openArticle(a); }}>Öffnen <ChevronRight size={15} /></button>
                    </td>
                  </tr>
                ))}
                {!rows.length && (
                  <tr className="empty-row">
                    <td colSpan={6}>{loading ? 'Lade …' : <EmptyState icon={Package} title="Keine Artikel in dieser Ansicht">{q || cat ? 'Suche oder Kategorie anpassen' : 'Oben einen anderen Filter wählen'}</EmptyState>}</td>
                  </tr>
                )}
              </tbody>
              {rows.length > 0 && (
                <tfoot>
                  <tr>
                    <td />
                    <td colSpan={3}>
                      <span className="c2-main">{plural(rows.length, 'Artikel', 'Artikel')} · {plural(rows.reduce((s, a) => s + (a.rental_count || 0), 0), 'Einsatz', 'Einsätze')}</span>
                      <span className="c2-sub lst-keys">↑ ↓ wählen · Enter öffnet · F11 Etiketten</span>
                    </td>
                    <td className="num nowrap">{fmtMoney(rows.reduce((s, a) => s + (a.revenue || 0), 0))}</td>
                    <td />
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

function ArticleModal({ value, cats, onClose }) {
  const toast = useToast();
  const nav = useNavigate();
  const now = useNow();
  const { can } = useAuth();
  const [a, setA] = useState(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('data');
  const [badDate, setBadDate] = useState(false); // Kaufdatum unlesbar → Speichern gesperrt
  useEffect(() => { setA(value); setTab('data'); setBadDate(false); }, [value]);
  if (!a) return null;
  const ro = !can('manager');
  const f = (k) => ({ value: a[k] ?? '', onChange: (e) => setA({ ...a, [k]: e.target.value }), disabled: ro });

  const save = async () => {
    if (badDate) return toast.error(DATE_HINT);
    /*
     * Bestehender Artikel: nur die im Dialog geänderten Felder schicken. Status, Service-Datum und Notizen ändern sich
     * nebenbei über Theke, Rückgabe und Lager-Scan – der beim Öffnen geladene Stand darf sie nicht still zurückschreiben
     * (sonst stünde ein inzwischen verliehener Artikel wieder auf „verfügbar“ oder ein zurückgenommener auf „verliehen“).
     */
    const body = a.id ? Object.fromEntries(Object.entries(a).filter(([k, v]) => v !== value[k])) : { ...a };
    // Einkaufspreis mit Komma („249,90“) als Zahl
    if (!a.id || 'purchase_price' in body) body.purchase_price = numOrEmpty(a.purchase_price);
    if (a.id && !Object.keys(body).length) return onClose(); // nichts geändert
    setBusy(true);
    try {
      if (a.id && 'status' in body && (await api.get(`/articles/${a.id}`)).status === 'rented') {
        // Status von Hand geändert, der Artikel wurde aber inzwischen ausgegeben – folgt jetzt der Rückgabe
        throw new Error('Artikel wurde inzwischen verliehen – Status folgt der Rückgabe');
      }
      if (a.id) await api.put(`/articles/${a.id}`, body);
      else await api.post('/articles', body);
      toast('Artikel gespeichert');
      onClose();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  const stats = a.id && [
    plural(a.rental_count || 0, 'Einsatz', 'Einsätze'),
    plural(a.rental_days || 0, 'Miettag', 'Miettage'),
    `Umsatz ${fmtMoney(a.revenue)}`,
    a.purchase_price > 0 && `Amortisation ${Math.round((a.revenue / a.purchase_price) * 100)} %`,
    a.last_service_at && `Letzter Service ${listStamp(a.last_service_at, now, false)}`
  ].filter(Boolean);

  return (
    <Modal
      open
      onClose={onClose}
      title={a.id ? artName(a) : 'Neuer Artikel'}
      width={820}
      footer={
        <>
          {a.id && <Button variant="quiet" icon={Tags} onClick={() => openPrint(`/print/labels?ids=${a.id}`)}>Etikett drucken</Button>}
          {badDate && <span className="foot-note warn">{DATE_HINT}</span>}
          <div className="grow" />
          <Button variant="ghost" onClick={onClose}>{ro ? 'Schließen' : 'Abbrechen'}</Button>
          {!ro && <Button variant="primary" loading={busy} disabled={badDate} onClick={save}>Speichern</Button>}
        </>
      }
    >
      {a.id && (
        <div className="art-head">
          <Tabs tabs={[['data', 'Stammdaten'], ['history', 'Verleih-Historie', a.history?.length], ['service', 'Werkstatt', a.services?.length]]} value={tab} onChange={setTab} />
          <Barcode value={a.barcode} height={34} />
        </div>
      )}
      {tab === 'data' && (
        <form onSubmit={(e) => { e.preventDefault(); if (!ro) save(); }}>
          <button type="submit" hidden />
          <div className="form-grid g4">
            <Field label="Barcode *"><Input autoFocus={!a.id} {...f('barcode')} /></Field>
            <Field label="Kategorie *"><Select placeholder="wählen" options={(cats || []).map((c) => [c.id, c.name])} {...f('category_id')} /></Field>
            <Field label="Marke"><Input {...f('brand')} /></Field>
            <Field label="Modell"><Input {...f('model')} /></Field>
            <Field label="Länge"><Unit u="cm" {...f('length_cm')} /></Field>
            <Field label="Größe"><Input {...f('size')} placeholder="z. B. 27,5 MP / M" /></Field>
            <Field label="Saison"><Input {...f('season')} placeholder="2026/27" /></Field>
            <Field label="Seriennummer"><Input {...f('serial_no')} /></Field>
            <Field label="Status" hint={a.status === 'rented' ? 'folgt der Rückgabe' : undefined}>
              <Select options={ART_STATUS} {...f('status')} disabled={a.status === 'rented' || ro} />
            </Field>
            <Field label="Zustand"><Select options={['neu', 'sehr gut', 'gut', 'gebraucht', 'abgenutzt'].map((x) => [x, x])} {...f('condition')} /></Field>
            <Field label="Lagerplatz"><Input {...f('location')} placeholder="z. B. Regal A3" /></Field>
            <Field label="Kaufdatum"><DateField value={a.purchase_date || ''} disabled={ro} onChange={(v) => setA({ ...a, purchase_date: v })} onBad={setBadDate} /></Field>
            <Field label="Einkaufspreis"><MoneyInput value={numText(a.purchase_price ?? '')} disabled={ro} ariaLabel="Einkaufspreis" onChange={(v) => setA({ ...a, purchase_price: v })} /></Field>
            <Field label="Notizen" span={3}><Input {...f('notes')} placeholder="z. B. Kratzer am Belag" /></Field>
          </div>
          {stats && <div className="art-stats">{stats.map((s) => <span key={s}>{s}</span>)}</div>}
        </form>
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
