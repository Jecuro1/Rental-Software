import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Search, Download, Tags, ScanLine, Layers, Printer } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi, useDebounced } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { articleLabel, fmtMoney, fmtDate, fmtDateTime, STATUS } from '../lib/format.js';
import { Button, Card, Field, Input, Select, Modal, StatusBadge, CategoryChip, Spinner, Empty, ScanInput, Barcode, Tabs, useToast, beep } from '../components/ui.jsx';
import { openPrint } from './RentalDetail.jsx';

const ART_STATUS = Object.entries(STATUS).filter(([k]) => ['available', 'rented', 'service', 'defect', 'retired', 'sold'].includes(k)).map(([k, [l]]) => [k, l]);

export default function Inventory() {
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();
  const [cat, setCat] = useState('');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const { data: cats } = useApi('/categories', null, ['categories']);
  const { data, loading } = useApi('/articles', { category_id: cat, status, q: dq, limit: 2000 }, ['articles']);
  const [edit, setEdit] = useState(null);
  const [bulk, setBulk] = useState(false);
  const [scanMode, setScanMode] = useState(false);
  const [selected, setSelected] = useState(new Set());

  useEffect(() => {
    const id = params.get('id');
    if (id) api.get(`/articles/${id}`).then(setEdit);
  }, [params]);

  const toggle = (id) => setSelected((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const printLabels = () => openPrint(`/print/labels?ids=${[...selected].join(',')}`);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Inventar</h1>
          <p>Mietartikel mit Barcode, Zustand, Einsatzstatistik und Werkstatt-Historie.</p>
        </div>
        <div className="row gap wrap">
          <Button icon={ScanLine} onClick={() => setScanMode(true)}>Lager-Scan</Button>
          {selected.size > 0 && <Button icon={Printer} onClick={printLabels}>{selected.size} Etiketten drucken</Button>}
          {can('manager') && <Button icon={Download} onClick={() => api.download('/articles/export.csv')}>CSV</Button>}
          {can('manager') && <Button icon={Layers} onClick={() => setBulk(true)}>Serienanlage</Button>}
          {can('manager') && <Button variant="primary" icon={Plus} onClick={() => setEdit({ status: 'available', condition: 'gut', category_id: cat || '' })}>Neuer Artikel</Button>}
        </div>
      </div>

      <div className="grid g6 mb" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))' }}>
        {(cats || []).map((c) => (
          <div key={c.id} className={`card kpi clickable`} style={cat == c.id ? { borderColor: c.color, boxShadow: `0 0 0 2px ${c.color}40` } : null} onClick={() => setCat(cat == c.id ? '' : c.id)}>
            <CategoryChip name={c.name} color={c.color} />
            <div className="row between">
              <span className="kpi-value" style={{ fontSize: 22 }}>{c.available}</span>
              <span className="muted small">/ {c.total} · {c.rented} weg</span>
            </div>
          </div>
        ))}
      </div>

      <div className="row gap mb wrap">
        <div className="scan grow" style={{ height: 38, maxWidth: 380 }}>
          <Search size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Barcode, Marke, Modell, Größe …" />
        </div>
        <Tabs tabs={[['', 'Aktiv'], ...ART_STATUS]} value={status} onChange={setStatus} />
      </div>

      <Card pad={false}>
        {loading && !data ? (
          <Spinner />
        ) : !data?.length ? (
          <Empty title="Keine Artikel" />
        ) : (
          <div className="table-wrap" style={{ maxHeight: 'calc(100vh - 380px)' }}>
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 30 }}>
                    <input type="checkbox" checked={selected.size === data.length} onChange={(e) => setSelected(e.target.checked ? new Set(data.map((a) => a.id)) : new Set())} />
                  </th>
                  <th>Barcode</th><th>Kategorie</th><th>Marke / Modell</th><th>Länge</th><th>Größe</th><th>Saison</th><th>Zustand</th><th>Status</th><th className="right">Einsätze</th><th className="right">Umsatz</th>
                </tr>
              </thead>
              <tbody>
                {data.map((a) => (
                  <tr key={a.id} className="clickable" onClick={async () => setEdit(await api.get(`/articles/${a.id}`))}>
                    <td onClick={(e) => e.stopPropagation()}><input type="checkbox" checked={selected.has(a.id)} onChange={() => toggle(a.id)} /></td>
                    <td className="mono">{a.barcode}</td>
                    <td><CategoryChip name={a.category_name} color={a.category_color} /></td>
                    <td><b>{a.brand}</b> {a.model}</td>
                    <td>{a.length_cm ? `${a.length_cm} cm` : ''}</td>
                    <td>{a.size}</td>
                    <td className="muted">{a.season}</td>
                    <td className="muted">{a.condition}</td>
                    <td><StatusBadge status={a.status} /></td>
                    <td className="right">{a.rental_count}</td>
                    <td className="right">{fmtMoney(a.revenue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <div className="muted small mt">{data?.length || 0} Artikel</div>

      <ArticleModal value={edit} cats={cats} onClose={() => { setEdit(null); if (params.get('id')) setParams({}); }} />
      <BulkModal open={bulk} cats={cats} onClose={() => setBulk(false)} />
      <StatusScanModal open={scanMode} onClose={() => setScanMode(false)} />
    </>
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
      width={860}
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
          <div className="form-grid">
            <Field label="Barcode *"><Input autoFocus={!a.id} {...f('barcode')} /></Field>
            <Field label="Kategorie *"><Select placeholder="–" options={(cats || []).map((c) => [c.id, c.name])} {...f('category_id')} /></Field>
            <Field label="Marke"><Input {...f('brand')} /></Field>
            <Field label="Modell"><Input {...f('model')} /></Field>
            <Field label="Länge cm"><Input type="number" {...f('length_cm')} /></Field>
            <Field label="Größe"><Input {...f('size')} placeholder="z.B. 27,5 MP / M" /></Field>
            <Field label="Seriennummer"><Input {...f('serial_no')} /></Field>
            <Field label="Saison"><Input {...f('season')} placeholder="2026/27" /></Field>
            <Field label="Kaufdatum"><Input type="date" {...f('purchase_date')} /></Field>
            <Field label="Einkaufspreis €"><Input type="number" {...f('purchase_price')} /></Field>
            <Field label="Status"><Select options={ART_STATUS} {...f('status')} disabled={a.status === 'rented' || !can('manager')} /></Field>
            <Field label="Zustand"><Select options={['neu', 'sehr gut', 'gut', 'gebraucht', 'abgenutzt'].map((x) => [x, x])} {...f('condition')} /></Field>
            <Field label="Lagerplatz"><Input {...f('location')} /></Field>
          </div>
          <Field label="Notizen" className="mt"><textarea className="input" {...f('notes')} /></Field>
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
      <div className="form-grid">
        <Field label="Kategorie *"><Select placeholder="–" options={(cats || []).map((c) => [c.id, c.name])} {...f('category_id')} /></Field>
        <Field label="Start-Barcode *" hint="z.B. SKI2027-0001"><Input {...f('start_barcode')} /></Field>
        <Field label="Anzahl je Größe"><Input type="number" {...f('count')} /></Field>
        <Field label="Marke"><Input {...f('brand')} /></Field>
        <Field label="Modell"><Input {...f('model')} /></Field>
        <Field label="Länge cm"><Input type="number" {...f('length_cm')} /></Field>
        <Field label="Größen (Komma)" hint="z.B. 25,5 MP, 26,5 MP"><Input {...f('sizes')} /></Field>
        <Field label="Saison"><Input {...f('season')} /></Field>
        <Field label="EK-Preis €"><Input type="number" {...f('purchase_price')} /></Field>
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
