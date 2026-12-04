import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Download, Tags, ScanLine, Layers, Package, Pencil } from 'lucide-react';
import { useFKeys, useRowNav } from '../lib/fkeys.jsx';
import { api } from '../lib/api.js';
import { useApi, useDebounced } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { articleLabel, fmtMoney, fmtDate, fmtDateTime, STATUS } from '../lib/format.js';
import { Button, Card, Input, Select, Modal, StatusBadge, CategoryChip, ScanInput, Barcode, Tabs, useToast, beep, SearchBox, Segmented, TB } from '../components/ui.jsx';
import { openPrint } from './RentalDetail.jsx';

const ART_STATUS = Object.entries(STATUS).filter(([k]) => ['available', 'rented', 'service', 'defect', 'retired', 'sold'].includes(k)).map(([k, [l]]) => [k, l]);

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

  const counts = useMemo(() => {
    const n = { '': 0 };
    for (const a of data || []) {
      n[a.status] = (n[a.status] || 0) + 1;
      if (!['retired', 'sold'].includes(a.status)) n['']++;
    }
    return n;
  }, [data]);
  const rows = useMemo(() => (data || []).filter((a) => (status ? a.status === status : !['retired', 'sold'].includes(a.status))), [data, status]);
  const groups = useMemo(() => {
    const g = new Map();
    for (const c of cats || []) {
      const k = c.group_name || 'Sonstiges';
      if (!g.has(k)) g.set(k, []);
      g.get(k).push(c);
    }
    return [...g.entries()];
  }, [cats]);

  const toggle = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const labelIds = selected.size ? [...selected] : cur ? [cur] : [];
  const printLabels = () => openPrint(`/print/labels?ids=${labelIds.join(',')}`);
  const openArticle = async (a) => a && setEdit(await api.get(`/articles/${a.id}`));
  const newArticle = () => setEdit({ status: 'available', condition: 'gut', category_id: cat || '' });

  useRowNav(rows, cur, setCur, openArticle);
  useFKeys({
    F9: { label: 'Bearbeiten', fn: () => openArticle(rows.find((a) => a.id === cur)), disabled: !cur, go: true },
    F10: { label: 'Neuer Artikel', fn: newArticle, disabled: !can('manager') },
    F11: { label: 'Etiketten', fn: printLabels, disabled: !labelIds.length },
    F12: { label: 'Lager-Scan', fn: () => setScanMode(true) },
  });

  const tot = (cats || []).reduce((s, c) => ({ total: s.total + c.total, available: s.available + c.available, rented: s.rented + c.rented, service: s.service + c.in_service }), { total: 0, available: 0, rented: 0, service: 0 });
  const catName = (cats || []).find((c) => c.id == cat)?.name;

  return (
    <div className="page fill">
      <div className="toolbar">
        <span className="title"><Package size={18} /> Artikel</span>
        <div className="vsep" />
        {can('manager') && <TB icon={Plus} fk="F10" tone="go" onClick={newArticle}>Neu</TB>}
        <TB icon={Pencil} fk="F9" disabled={!cur} onClick={() => openArticle(rows.find((a) => a.id === cur))}>Bearbeiten</TB>
        {can('manager') && <TB icon={Layers} onClick={() => setBulk(true)}>Serienanlage</TB>}
        <TB icon={Tags} fk="F11" disabled={!labelIds.length} onClick={printLabels}>{selected.size ? `${selected.size} Etiketten` : 'Etikett'}</TB>
        <TB icon={ScanLine} fk="F12" onClick={() => setScanMode(true)}>Lager-Scan</TB>
        {can('manager') && <TB icon={Download} onClick={() => api.download('/articles/export.csv')}>CSV-Export</TB>}
        <div className="vsep" />
        <div className="inv-stats">
          <span>Bestand <b>{tot.total}</b></span>
          <span className="green">frei <b>{tot.available}</b></span>
          <span className="blue">verliehen <b>{tot.rented}</b></span>
          <span className="amber">Service/defekt <b>{tot.service}</b></span>
        </div>
      </div>

      <div className="split split-3">
        <Card title="Kategorien" icon={Layers} className="fill" pad={false}>
          <div className="cat-list">
            <button className={!cat ? 'active' : ''} onClick={() => setCat('')}>
              <span>Alle Kategorien</span><span>{tot.available}/{tot.total}</span>
            </button>
            {groups.map(([g, list]) => (
              <div key={g}>
                <div className="cat-group">{g}</div>
                {list.map((c) => (
                  <button key={c.id} className={cat == c.id ? 'active' : ''} onClick={() => setCat(cat == c.id ? '' : c.id)} title={`${c.available} frei · ${c.rented} verliehen · ${c.in_service} Service`}>
                    <i style={{ background: c.color }} />
                    <span className="grow">{c.name}</span>
                    <span><b className={c.available ? 'green' : 'red'}>{c.available}</b>/{c.total}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </Card>

        <Card className="fill" pad={false}
          title={<>{catName || 'Alle Artikel'} · {rows.length}</>} icon={Package}
          actions={<Segmented value={status} onChange={setStatus} items={[['', 'Aktiv', counts['']], ...ART_STATUS.map(([k, l]) => [k, l, counts[k] || 0, k === 'defect' ? 'red' : null])]} />}>
          <div className="list-filter row gap"><SearchBox value={q} onChange={setQ} placeholder="Barcode, Marke, Modell, Größe, Seriennr. …  (↑ ↓ wählen, Enter öffnet)" autoFocus /></div>
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: 28 }}>
                  <input type="checkbox" checked={rows.length > 0 && selected.size === rows.length} onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((a) => a.id)) : new Set())} />
                </th>
                <th>Barcode</th><th>Kategorie</th><th>Marke</th><th>Modell</th><th className="num">Länge</th><th>Größe</th><th>Saison</th><th>Zustand</th><th>Lagerplatz</th><th>Status</th><th className="num">Einsätze</th><th className="num">Umsatz</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} className={`clickable ${cur === a.id ? 'sel' : ''} ${['retired', 'sold'].includes(a.status) ? 'row-muted' : ''}`} onClick={() => setCur(a.id)} onDoubleClick={() => openArticle(a)}>
                  <td onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={selected.has(a.id)} onChange={() => toggle(a.id)} /></td>
                  <td className="mono">{a.barcode}</td>
                  <td><CategoryChip name={a.category_name} color={a.category_color} /></td>
                  <td className="strong">{a.brand}</td>
                  <td>{a.model}</td>
                  <td className="num">{a.length_cm ? `${a.length_cm} cm` : ''}</td>
                  <td>{a.size}</td>
                  <td className="muted">{a.season}</td>
                  <td className="muted">{a.condition}</td>
                  <td className="muted">{a.location}</td>
                  <td><StatusBadge status={a.status} /></td>
                  <td className="num">{a.rental_count}</td>
                  <td className="num">{fmtMoney(a.revenue)}</td>
                </tr>
              ))}
              {!rows.length && <tr className="empty-row"><td colSpan={13}>{loading ? 'Lade …' : 'Keine Artikel'}</td></tr>}
            </tbody>
            {rows.length > 0 && (
              <tfoot>
                <tr><td colSpan={11}>{rows.length} Artikel{selected.size ? ` · ${selected.size} markiert` : ''}</td><td className="num">{rows.reduce((s, a) => s + (a.rental_count || 0), 0)}</td><td className="num">{fmtMoney(rows.reduce((s, a) => s + (a.revenue || 0), 0))}</td></tr>
              </tfoot>
            )}
          </table>
        </Card>
      </div>

      <ArticleModal value={edit} cats={cats} onClose={() => { setEdit(null); if (params.get('id')) setParams({}); }} />
      <BulkModal open={bulk} cats={cats} onClose={() => setBulk(false)} />
      <StatusScanModal open={scanMode} onClose={() => setScanMode(false)} />
    </div>
  );
}

function ArticleModal({ value, cats, onClose }) {
  const toast = useToast();
  const { can } = useAuth();
  const [a, setA] = useState(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('data');
  useEffect(() => { setA(value); setTab('data'); }, [value]);
  if (!a) return null;
  const f = (k) => ({ value: a[k] ?? '', onChange: (e) => setA({ ...a, [k]: e.target.value }), disabled: !can('manager') });

  const save = async () => {
    setBusy(true);
    try {
      if (a.id) await api.put(`/articles/${a.id}`, a);
      else await api.post('/articles', a);
      toast('Artikel gespeichert');
      onClose();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={a.id ? `Artikel ${a.barcode}` : 'Neuer Artikel'}
      width={780}
      footer={<>{a.id && <Button icon={Tags} onClick={() => openPrint(`/print/labels?ids=${a.id}`)}>Etikett</Button>}<div className="grow" /><Button onClick={onClose}>Schließen</Button>{can('manager') && <Button variant="primary" loading={busy} onClick={save}>Speichern</Button>}</>}
    >
      {a.id && (
        <div className="row between mb">
          <Tabs tabs={[['data', 'Stammdaten'], ['history', 'Verleih-Historie', a.history?.length], ['service', 'Werkstatt', a.services?.length]]} value={tab} onChange={setTab} />
          <div style={{ color: 'var(--text)' }}><Barcode value={a.barcode} height={34} /></div>
        </div>
      )}
      {tab === 'data' && (
        <>
          <div className="frm">
            <label>Barcode *</label><Input autoFocus={!a.id} {...f('barcode')} />
            <label>Kategorie *</label><Select placeholder="–" options={(cats || []).map((c) => [c.id, c.name])} {...f('category_id')} />
            <label>Marke</label><Input {...f('brand')} />
            <label>Modell</label><Input {...f('model')} />
            <label>Länge cm</label><Input type="number" {...f('length_cm')} />
            <label>Größe</label><Input {...f('size')} placeholder="z.B. 27,5 MP / M / L" />
            <label>Seriennummer</label><Input {...f('serial_no')} />
            <label>Saison</label><Input {...f('season')} placeholder="2026/27" />
            <label>Kaufdatum</label><Input type="date" {...f('purchase_date')} />
            <label>Einkaufspreis €</label><Input type="number" {...f('purchase_price')} />
            <label>Status</label><Select options={ART_STATUS} {...f('status')} disabled={a.status === 'rented' || !can('manager')} />
            <label>Zustand</label><Select options={['neu', 'sehr gut', 'gut', 'gebraucht', 'abgenutzt'].map((x) => [x, x])} {...f('condition')} />
            <label>Lagerplatz</label><Input {...f('location')} />
            <span /><span />
            <label>Notizen</label><textarea className="input span3" rows={2} {...f('notes')} />
          </div>
          {a.id && (
            <div className="row gap-l mt muted small">
              <span>{a.rental_count} Einsätze</span><span>{a.rental_days} Miettage</span><span>Umsatz {fmtMoney(a.revenue)}</span>
              {a.purchase_price > 0 && <span>Amortisation {Math.round((a.revenue / a.purchase_price) * 100)} %</span>}
              <span>Letzter Service {fmtDate(a.last_service_at)}</span>
            </div>
          )}
        </>
      )}
      {tab === 'history' && (
        <table className="table">
          <thead><tr><th>Vertrag</th><th>Kunde</th><th>Ausgabe</th><th>Rückgabe</th><th>Bemerkung</th><th className="right">Preis</th></tr></thead>
          <tbody>
            {(a.history || []).map((h) => (
              <tr key={h.id}><td className="mono">{h.contract_no}</td><td>{h.first_name} {h.last_name}</td><td>{fmtDateTime(h.issued_at)}</td><td>{fmtDateTime(h.returned_at)}</td><td className="amber">{h.damage_note}</td><td className="right">{fmtMoney(h.price)}</td></tr>
            ))}
          </tbody>
        </table>
      )}
      {tab === 'service' && (
        <table className="table">
          <thead><tr><th>Auftrag</th><th>Erstellt</th><th>Fertig</th><th>Notiz</th><th>Status</th></tr></thead>
          <tbody>
            {(a.services || []).map((s) => (
              <tr key={s.id}><td className="mono">{s.order_no}</td><td>{fmtDateTime(s.created_at)}</td><td>{fmtDateTime(s.done_at)}</td><td>{s.notes}</td><td><StatusBadge status={s.status} /></td></tr>
            ))}
          </tbody>
        </table>
      )}
    </Modal>
  );
}

function BulkModal({ open, cats, onClose }) {
  const toast = useToast();
  const [b, setB] = useState({ count: 10, start_barcode: '', category_id: '', brand: '', model: '', length_cm: '', sizes: '', season: '', purchase_price: '' });
  const [busy, setBusy] = useState(false);
  const f = (k) => ({ value: b[k], onChange: (e) => setB({ ...b, [k]: e.target.value }) });
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.post('/articles/bulk', b);
      toast(`${r.length} Artikel angelegt`);
      if (r.length && confirm('Etiketten jetzt drucken?')) openPrint(`/print/labels?ids=${r.map((x) => x.id).join(',')}`);
      onClose();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} title="Serienanlage (z.B. Neuware einer Saison)" width={720}
      footer={<><Button onClick={onClose}>Abbrechen</Button><Button variant="primary" loading={busy} onClick={save}>Anlegen</Button></>}>
      <div className="frm">
        <label>Kategorie *</label><Select placeholder="–" options={(cats || []).map((c) => [c.id, c.name])} {...f('category_id')} />
        <label>Start-Barcode *</label><Input {...f('start_barcode')} placeholder="z.B. SKI2027-0001" />
        <label>Anzahl je Größe</label><Input type="number" {...f('count')} />
        <label>Marke</label><Input {...f('brand')} />
        <label>Modell</label><Input {...f('model')} />
        <label>Länge cm</label><Input type="number" {...f('length_cm')} />
        <label>Größen (Komma)</label><Input {...f('sizes')} placeholder="z.B. 25,5 MP, 26,5 MP" />
        <label>Saison</label><Input {...f('season')} />
        <label>EK-Preis €</label><Input type="number" {...f('purchase_price')} />
      </div>
      <p className="muted small mt">Barcodes werden fortlaufend vergeben, belegte Nummern werden übersprungen.</p>
    </Modal>
  );
}

/** Schnell-Statusänderung per Scanner im Lager / in der Werkstatt */
function StatusScanModal({ open, onClose }) {
  const toast = useToast();
  const [target, setTarget] = useState('available');
  const [log, setLog] = useState([]);
  return (
    <Modal open={open} onClose={onClose} title="Lager-Scan: Status setzen" width={620}>
      <div className="segmented mb">
        {[['available', 'Verfügbar'], ['service', 'In Service'], ['defect', 'Defekt'], ['retired', 'Ausscheiden']].map(([v, l]) => (
          <button key={v} className={target === v ? 'active' : ''} onClick={() => setTarget(v)}>{l}</button>
        ))}
      </div>
      <ScanInput
        onScan={async (code) => {
          try {
            const a = await api.post('/articles/status', { barcode: code, status: target });
            setLog((l) => [{ ...a, at: new Date() }, ...l].slice(0, 20));
            beep();
          } catch (e) {
            toast.error(e);
          }
        }}
      />
      <div className="mt">
        {log.map((a, i) => (
          <div key={i} className="list-item"><span className="mono">{a.barcode}</span><span className="grow">{articleLabel(a)}</span><StatusBadge status={a.status} /></div>
        ))}
      </div>
    </Modal>
  );
}
