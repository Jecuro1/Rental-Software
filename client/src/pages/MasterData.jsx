import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Trash2, ArrowUp, Database, Info } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi, useDebounced } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtMoney, numText, parseNum } from '../lib/format.js';
import { Button, Field, Input, Select, Modal, Badge, SearchBox, FilterChips, Tabs, EmptyState, useToast, Spinner } from '../components/ui.jsx';
import ImageBox from '../components/ImageBox.jsx';

/**
 * Verleih-Stammdaten (Artikel & Lager › Verleih-Stammdaten, Route /stammdaten?reiter=…):
 * Verleihgruppen · Gerätearten · Marken · Modelle · Bindungen · Verkaufsartikel.
 * Jeder Reiter: ein Suchfeld + Filter-Chips (filtern sofort), Liste, Anlegen/Bearbeiten, Deaktivieren über „Aktiv“.
 */
export const MD_TABS = [
  ['gruppen', 'Verleihgruppen'],
  ['geraetearten', 'Gerätearten'],
  ['marken', 'Marken'],
  ['modelle', 'Modelle'],
  ['bindungen', 'Bindungen'],
  ['verkaufsartikel', 'Verkaufsartikel']
];

const NEW_LABEL = {
  gruppen: 'Neue Verleihgruppe', geraetearten: 'Neue Geräteart', marken: 'Neue Marke', modelle: 'Neues Modell', bindungen: 'Neue Bindung', verkaufsartikel: 'Neuer Verkaufsartikel'
};

export const BINDING_TYPES = ['ALPIN', 'ALPIN-GRIPWALK', 'DREHTELLER', 'PINTECH FIX', 'PINTECH RELEASE', 'PINTECH ROTATION', 'TELEMARK', 'TOUR', 'ZENTRAL', 'Sonstige'];

const ACTIVE_CHIPS = [
  ['aktiv', 'Aktiv', (x) => !!x.active],
  ['inaktiv', 'Inaktiv', (x) => !x.active],
  ['alle', 'Alle', () => true]
];
const norm = (s) => String(s ?? '').toLowerCase();
const money = (v) => (v > 0 ? fmtMoney(v) : <span className="dash">–</span>);
const yes = (v, text = 'ja') => (v ? text : <span className="dash">–</span>);
const state = (x) => (x.active ? <span className="dash">–</span> : <Badge>inaktiv</Badge>);
const toNum = (v) => (String(v ?? '').trim() === '' ? null : parseNum(v));

/** Suche + Status-Chips + optionale Zusatz-Chips: liefert gefilterte Zeilen und die Kopfzeile */
function useListFilter(rows, fields, extra = null) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 120);
  const [act, setAct] = useState('aktiv');
  const [ex, setEx] = useState('');
  const base = useMemo(() => {
    const t = norm(dq).trim();
    return (rows || []).filter((r) => !t || fields.some((f) => norm(typeof f === 'function' ? f(r) : r[f]).includes(t)));
  }, [rows, dq, fields]);
  const afterEx = useMemo(() => (extra && ex ? base.filter(extra.find(([k]) => k === ex)?.[2] || (() => true)) : base), [base, ex, extra]);
  const filtered = useMemo(() => afterEx.filter(ACTIVE_CHIPS.find(([k]) => k === act)[2]), [afterEx, act]);
  const head = (placeholder) => (
    <div className="lst-head md-head">
      <SearchBox value={q} onChange={setQ} placeholder={placeholder} autoFocus />
      <FilterChips items={ACTIVE_CHIPS.map(([k, l, fn]) => [k, l, afterEx.filter(fn).length])} value={act} onChange={setAct} />
      {extra && extra.length > 0 && (
        <FilterChips items={[['', 'Alle Arten'], ...extra.map(([k, l, fn]) => [k, l, base.filter(fn).length])]} value={ex} onChange={setEx} />
      )}
    </div>
  );
  return { rows: filtered, head };
}

function Check({ label, checked, onChange, disabled }) {
  return (
    <label className="check">
      <input type="checkbox" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked ? 1 : 0)} /> {label}
    </label>
  );
}

/** Speichern-Helfer aller Dialoge */
function useSaver(url, onDone) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const save = async (obj, body = obj) => {
    setBusy(true);
    try {
      if (obj.id) await api.put(`${url}/${obj.id}`, body);
      else await api.post(url, body);
      toast('Gespeichert');
      onDone();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return { save, busy };
}

function EditModal({ title, open, onClose, onSave, busy, canSave, ro, width = 620, children }) {
  return (
    <Modal open={open} onClose={onClose} title={title} width={width}
      footer={<><div className="grow" /><Button variant="ghost" onClick={onClose}>{ro ? 'Schließen' : 'Abbrechen'}</Button>{!ro && <Button variant="primary" loading={busy} disabled={!canSave} onClick={onSave}>Speichern</Button>}</>}>
      <form onSubmit={(e) => { e.preventDefault(); if (canSave && !ro) onSave(); }}>
        <button type="submit" hidden />
        {children}
      </form>
    </Modal>
  );
}

function ListCard({ head, children, empty, count, unit }) {
  return (
    <section className="card lst">
      {head}
      <div className="lst-scroll">
        {children}
        {!count && <EmptyState compact icon={Database} title={empty} />}
      </div>
      <div className="lst-foot muted">{count} {unit}</div>
    </section>
  );
}

export default function MasterData() {
  const [params, setParams] = useSearchParams();
  const { can } = useAuth();
  const tab = MD_TABS.some(([k]) => k === params.get('reiter')) ? params.get('reiter') : 'gruppen';
  const [newReq, setNewReq] = useState(0);
  const ro = !can('manager');
  const props = { ro, newReq };
  return (
    <div className="page fill md-page">
      <div className="toolbar">
        <span className="title">Verleih-Stammdaten</span>
        <Tabs tabs={MD_TABS} value={tab} onChange={(k) => setParams({ reiter: k })} />
        <div className="tb-spacer" />
        {!ro && <button type="button" className="btn btn-head" onClick={() => setNewReq((n) => n + 1)}><Plus size={17} /> {NEW_LABEL[tab]}</button>}
      </div>
      {tab === 'gruppen' && <GroupsTab {...props} />}
      {tab === 'geraetearten' && <DeviceTypesTab {...props} />}
      {tab === 'marken' && <BrandsTab {...props} />}
      {tab === 'modelle' && <ModelsTab {...props} />}
      {tab === 'bindungen' && <BindingsTab {...props} />}
      {tab === 'verkaufsartikel' && <ProductsTab {...props} />}
    </div>
  );
}

/** „Neu“-Knopf der Kopfleiste öffnet den Dialog des aktiven Reiters */
function useNew(newReq, open) {
  const [seen, setSeen] = useState(newReq);
  useEffect(() => {
    if (newReq !== seen) {
      setSeen(newReq);
      open();
    }
  }, [newReq, seen, open]);
}

/* ================= Gerätearten ================= */

const DT_FIELDS = ['name', (t) => t.properties.map((p) => p.label).join(' ')];

function DeviceTypesTab({ ro, newReq }) {
  const { data, reload } = useApi('/device-types', null, ['masterdata']);
  const [edit, setEdit] = useState(null);
  const blank = useMemo(() => () => setEdit({ name: '', active: 1, has_binding: 0, properties: [] }), []);
  useNew(newReq, blank);
  const { rows, head } = useListFilter(data, DT_FIELDS);
  const { save, busy } = useSaver('/device-types', () => { setEdit(null); reload(); });
  if (!data) return <Spinner />;
  const setP = (i, patch) => setEdit({ ...edit, properties: edit.properties.map((p, k) => (k === i ? { ...p, ...patch } : p)) });
  const move = (i) => { const l = [...edit.properties]; [l[i - 1], l[i]] = [l[i], l[i - 1]]; setEdit({ ...edit, properties: l }); };
  return (
    <>
      <ListCard head={head('Geräteart oder Eigenschaft suchen …')} count={rows.length} unit="Gerätearten" empty="Keine Gerätearten gefunden">
        <table className="table t2 lst-table md-table">
          <thead><tr><th>Geräteart</th><th>Bindung</th><th style={{ width: '45%' }}>Eigenschaften (Zusatzfelder im Artikel)</th><th className="num">Gruppen</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id} className={`clickable ${t.active ? '' : 'row-muted'}`} onClick={() => setEdit(structuredClone(t))} title="Bearbeiten">
                <td><b>{t.name}</b></td>
                <td>{yes(t.has_binding)}</td>
                <td className="muted">{t.properties.map((p) => p.label + (p.required ? ' *' : '')).join(' · ') || '–'}</td>
                <td className="num">{t.groups}</td>
                <td>{state(t)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ListCard>
      <EditModal open={!!edit} ro={ro} title={edit?.id ? `Geräteart ${edit.name}` : 'Neue Geräteart'} onClose={() => setEdit(null)} busy={busy}
        canSave={!!edit?.name?.trim()} onSave={() => save(edit)}>
        {edit && (
          <>
            <div className="form-grid">
              <Field label="Name *" span={2}><Input autoFocus value={edit.name} disabled={ro} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
              <div className="field set-checks">
                <Check label="Aktiv" checked={edit.active} disabled={ro} onChange={(v) => setEdit({ ...edit, active: v })} />
                <Check label="Mit Bindung" checked={edit.has_binding} disabled={ro} onChange={(v) => setEdit({ ...edit, has_binding: v })} />
              </div>
            </div>
            <div className="md-sub">Eigenschaften <span className="muted">– erscheinen als Felder im Artikel-Fenster; „Pflicht“ muss ausgefüllt werden</span></div>
            <div className="md-props">
              {edit.properties.map((p, i) => (
                <div key={i} className="md-prop">
                  <Input value={p.label} placeholder="z. B. Farbe" aria-label={`Eigenschaft ${i + 1}`} disabled={ro} onChange={(e) => setP(i, { label: e.target.value })} />
                  <Check label="Pflicht" checked={p.required} disabled={ro} onChange={(v) => setP(i, { required: !!v })} />
                  {!ro && <button type="button" className="icon-btn" title="Nach oben" disabled={!i} onClick={() => move(i)}><ArrowUp size={16} /></button>}
                  {!ro && <button type="button" className="icon-btn" title="Entfernen" onClick={() => setEdit({ ...edit, properties: edit.properties.filter((_, k) => k !== i) })}><Trash2 size={16} /></button>}
                </div>
              ))}
              {!edit.properties.length && <p className="muted">Keine Zusatzfelder.</p>}
              {!ro && edit.properties.length < 12 && (
                <Button variant="quiet" icon={Plus} onClick={() => setEdit({ ...edit, properties: [...edit.properties, { label: '', required: false }] })}>Eigenschaft hinzufügen</Button>
              )}
            </div>
          </>
        )}
      </EditModal>
    </>
  );
}

/* ================= Marken ================= */

function BrandsTab({ ro, newReq }) {
  const { data, reload } = useApi('/brands', null, ['masterdata']);
  const [edit, setEdit] = useState(null);
  const blank = useMemo(() => () => setEdit({ name: '', active: 1 }), []);
  useNew(newReq, blank);
  const { rows, head } = useListFilter(data, BR_FIELDS);
  const { save, busy } = useSaver('/brands', () => { setEdit(null); reload(); });
  if (!data) return <Spinner />;
  return (
    <>
      <ListCard head={head('Marke suchen …')} count={rows.length} unit="Marken" empty="Keine Marken gefunden">
        <table className="table t2 lst-table md-table">
          <thead><tr><th style={{ width: '50%' }}>Marke</th><th className="num">Modelle</th><th className="num">Artikel</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.id} className={`clickable ${b.active ? '' : 'row-muted'}`} onClick={() => setEdit({ ...b })} title="Bearbeiten">
                <td><b>{b.name}</b></td><td className="num">{b.models}</td><td className="num">{b.articles}</td><td>{state(b)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ListCard>
      <EditModal open={!!edit} ro={ro} width={460} title={edit?.id ? `Marke ${edit.name}` : 'Neue Marke'} onClose={() => setEdit(null)} busy={busy}
        canSave={!!edit?.name?.trim()} onSave={() => save(edit, { name: edit.name, active: edit.active })}>
        {edit && (
          <div className="form-grid g2">
            <Field label="Name *"><Input autoFocus value={edit.name} disabled={ro} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <div className="field set-checks"><Check label="Aktiv" checked={edit.active} disabled={ro} onChange={(v) => setEdit({ ...edit, active: v })} /></div>
          </div>
        )}
      </EditModal>
    </>
  );
}
const BR_FIELDS = ['name'];

/* ================= Bindungen ================= */

const BI_FIELDS = ['name', 'type', 'brand_name'];
const BI_EXTRA = [
  ['used', 'in Verwendung', (b) => b.articles > 0],
  ['check', 'prüfungspflichtig', (b) => !!b.check_required]
];

function BindingsTab({ ro, newReq }) {
  const { data, reload } = useApi('/bindings', null, ['masterdata']);
  const { data: brands } = useApi('/brands', null, ['masterdata']);
  const [edit, setEdit] = useState(null);
  const blank = useMemo(() => () => setEdit({ name: '', type: 'ALPIN', brand_id: '', check_required: 1, purchase_price: '', sale_price: '', active: 1 }), []);
  useNew(newReq, blank);
  const { rows, head } = useListFilter(data, BI_FIELDS, BI_EXTRA);
  const { save, busy } = useSaver('/bindings', () => { setEdit(null); reload(); });
  if (!data) return <Spinner />;
  const set = (patch) => setEdit({ ...edit, ...patch });
  const f = (k) => ({ value: edit[k] ?? '', disabled: ro, onChange: (e) => set({ [k]: e.target.value }) });
  return (
    <>
      <ListCard head={head('Bezeichnung, Typ oder Marke …')} count={rows.length} unit="Bindungen" empty="Keine Bindungen gefunden">
        <table className="table t2 lst-table md-table">
          <thead><tr><th>Bezeichnung</th><th>Typ</th><th>Marke</th><th>prüfungspflichtig</th><th className="num">EK</th><th className="num">VK</th><th className="num">Artikel</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.id} className={`clickable ${b.active ? '' : 'row-muted'}`} onClick={() => setEdit({ ...b, purchase_price: numText(b.purchase_price), sale_price: numText(b.sale_price) })} title="Bearbeiten">
                <td><b>{b.name}</b></td><td>{b.type || '–'}</td><td>{b.brand_name || '–'}</td><td>{yes(b.check_required)}</td>
                <td className="num">{money(b.purchase_price)}</td><td className="num">{money(b.sale_price)}</td><td className="num">{b.articles}</td><td>{state(b)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ListCard>
      <EditModal open={!!edit} ro={ro} title={edit?.id ? `Bindung ${edit.name}` : 'Neue Bindung'} onClose={() => setEdit(null)} busy={busy}
        canSave={!!edit?.name?.trim()} onSave={() => save(edit, { ...edit, purchase_price: toNum(edit.purchase_price), sale_price: toNum(edit.sale_price) })}>
        {edit && (
          <div className="form-grid">
            <Field label="Bezeichnung *" span={2}><Input autoFocus {...f('name')} placeholder="z. B. Tyrolia PR 11" /></Field>
            <Field label="Typ"><Select options={BINDING_TYPES.map((t) => [t, t])} {...f('type')} /></Field>
            <Field label="Marke"><Select placeholder="–" options={(brands || []).filter((b) => b.active || b.id == edit.brand_id).map((b) => [b.id, b.name])} {...f('brand_id')} /></Field>
            <Field label="Einkaufspreis"><Input inputMode="decimal" {...f('purchase_price')} placeholder="0,00" /></Field>
            <Field label="Verkaufspreis"><Input inputMode="decimal" {...f('sale_price')} placeholder="0,00" /></Field>
            <div className="field span3 set-checks">
              <Check label="Prüfungspflichtig (Bindungsprüfung)" checked={edit.check_required} disabled={ro} onChange={(v) => set({ check_required: v })} />
              <Check label="Aktiv" checked={edit.active} disabled={ro} onChange={(v) => set({ active: v })} />
            </div>
          </div>
        )}
      </EditModal>
    </>
  );
}

/* ================= Modelle ================= */

const MO_FIELDS = ['name', 'brand_name', 'device_type_name', 'year', 'external_id'];

function ModelsTab({ ro, newReq }) {
  const { data, reload } = useApi('/models', null, ['masterdata']);
  const { data: brands } = useApi('/brands', null, ['masterdata']);
  const { data: types } = useApi('/device-types', null, ['masterdata']);
  const [edit, setEdit] = useState(null);
  const blank = useMemo(() => () => setEdit({ name: '', device_type_id: '', brand_id: '', year: String(new Date().getFullYear()), external_id: '', purchase_price: '', sale_price: '', active: 1 }), []);
  useNew(newReq, blank);
  const extra = useMemo(() => [
    ['used', 'in Verwendung', (m) => m.articles > 0],
    ...(types || []).filter((t) => (data || []).some((m) => m.device_type_id === t.id)).map((t) => [`t${t.id}`, t.name, (m) => m.device_type_id === t.id])
  ], [types, data]);
  const { rows, head } = useListFilter(data, MO_FIELDS, extra);
  const { save, busy } = useSaver('/models', () => { setEdit(null); reload(); });
  const toast = useToast();
  if (!data) return <Spinner />;
  const set = (patch) => setEdit({ ...edit, ...patch });
  /** Modellbild sofort speichern – Artikel ohne eigenes Bild zeigen es */
  const uploadImage = async (img) => {
    const { image } = await api.put(`/models/${edit.id}/image`, { data: img });
    setEdit((x) => ({ ...x, image }));
    toast('Bild gespeichert');
    reload();
  };
  const removeImage = async () => {
    try {
      await api.del(`/models/${edit.id}/image`);
      setEdit((x) => ({ ...x, image: null }));
      reload();
    } catch (e) {
      toast.error(e);
    }
  };
  const f = (k) => ({ value: edit[k] ?? '', disabled: ro, onChange: (e) => set({ [k]: e.target.value }) });
  let lastType = null;
  return (
    <>
      <ListCard head={head('Modell, Marke, Jahr, externe ID …')} count={rows.length} unit="Modelle" empty="Keine Modelle gefunden">
        <table className="table t2 lst-table md-table">
          <thead><tr><th>Bezeichnung</th><th>Marke</th><th>Jahr</th><th>Externe ID</th><th className="num">EK</th><th className="num">VK</th><th className="num">Artikel</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((m) => {
              const grp = m.device_type_name || 'Ohne Geräteart';
              const showHead = grp !== lastType;
              lastType = grp;
              return [
                showHead && <tr key={`h${grp}`} className="md-grp"><td colSpan={8}>{grp}</td></tr>,
                <tr key={m.id} className={`clickable ${m.active ? '' : 'row-muted'}`} onClick={() => setEdit({ ...m, purchase_price: numText(m.purchase_price), sale_price: numText(m.sale_price) })} title="Bearbeiten">
                  <td><b>{m.name}</b></td><td>{m.brand_name || '–'}</td><td>{m.year || '–'}</td><td className="muted">{m.external_id || '–'}</td>
                  <td className="num">{money(m.purchase_price)}</td><td className="num">{money(m.sale_price)}</td>
                  <td className="num">{m.articles ? `${m.articles} Artikel` : <span className="dash">–</span>}</td><td>{state(m)}</td>
                </tr>
              ];
            })}
          </tbody>
        </table>
      </ListCard>
      <EditModal open={!!edit} ro={ro} title={edit?.id ? `Modell ${edit.name}` : 'Neues Modell'} onClose={() => setEdit(null)} busy={busy}
        canSave={!!edit?.name?.trim()} onSave={() => save(edit, { ...edit, purchase_price: toNum(edit.purchase_price), sale_price: toNum(edit.sale_price) })}>
        {edit && (
          <div className="form-grid">
            <Field label="Geräteart"><Select placeholder="wählen" options={(types || []).filter((t) => t.active || t.id == edit.device_type_id).map((t) => [t.id, t.name])} {...f('device_type_id')} /></Field>
            <Field label="Bezeichnung *" span={2}><Input autoFocus {...f('name')} placeholder="z. B. Redster X9" /></Field>
            <Field label="Marke"><Select placeholder="–" options={(brands || []).filter((b) => b.active || b.id == edit.brand_id).map((b) => [b.id, b.name])} {...f('brand_id')} /></Field>
            <Field label="Jahr"><Input inputMode="numeric" {...f('year')} /></Field>
            <Field label="Externe ID"><Input {...f('external_id')} /></Field>
            <Field label="Einkaufspreis"><Input inputMode="decimal" {...f('purchase_price')} placeholder="0,00" /></Field>
            <Field label="Verkaufspreis"><Input inputMode="decimal" {...f('sale_price')} placeholder="0,00" /></Field>
            <div className="field set-checks"><Check label="Aktiv" checked={edit.active} disabled={ro} onChange={(v) => set({ active: v })} /></div>
            {edit.id && <p className="muted span3">In Verwendung: {edit.articles || 0} Artikel</p>}
            <div className="field span3 md-image">
              <span className="field-label">Bild</span>
              {edit.id
                ? <div className="md-image-row"><ImageBox image={edit.image} disabled={ro} onUpload={uploadImage} onRemove={removeImage} label="Modellbild" /><span className="muted">Artikel ohne eigenes Bild zeigen dieses Bild.</span></div>
                : <span className="muted">Bild nach dem ersten Speichern hinzufügen.</span>}
            </div>
          </div>
        )}
      </EditModal>
    </>
  );
}

/* ================= Verkaufsartikel (lokal, bis die Warenwirtschaft angebunden ist) ================= */

const PR_FIELDS = ['name', 'barcode'];

function ProductsTab({ ro, newReq }) {
  const { data, reload } = useApi('/products', null, ['products']);
  const [edit, setEdit] = useState(null);
  const blank = useMemo(() => () => setEdit({ barcode: '', name: '', purchase_price: '', price: '', stock: 0, active: 1 }), []);
  useNew(newReq, blank);
  const { rows, head } = useListFilter(data, PR_FIELDS);
  const { save, busy } = useSaver('/products', () => { setEdit(null); reload(); });
  if (!data) return <Spinner />;
  const set = (patch) => setEdit({ ...edit, ...patch });
  const f = (k) => ({ value: edit[k] ?? '', disabled: ro, onChange: (e) => set({ [k]: e.target.value }) });
  return (
    <>
      <div className="alert md-note"><Info size={16} /> Noch keine Schnittstelle zur Warenwirtschaft: Verkaufsartikel werden hier lokal gepflegt. Im Artikel-Fenster übernimmt „Daten aus Warenwirtschaft übernehmen“ Bezeichnung, EK und VK von hier.</div>
      <ListCard head={head('Bezeichnung oder Barcode …')} count={rows.length} unit="Verkaufsartikel" empty="Keine Verkaufsartikel">
        <table className="table t2 lst-table md-table">
          <thead><tr><th>Barcode</th><th style={{ width: '40%' }}>Bezeichnung</th><th className="num">EK</th><th className="num">VK</th><th className="num">Bestand</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} className={`clickable ${p.active ? '' : 'row-muted'}`} onClick={() => setEdit({ ...p, purchase_price: numText(p.purchase_price ?? ''), price: numText(p.price) })} title="Bearbeiten">
                <td className="mono">{p.barcode || '–'}</td><td><b>{p.name}</b></td><td className="num">{money(p.purchase_price)}</td><td className="num">{money(p.price)}</td><td className="num">{p.stock}</td><td>{state(p)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ListCard>
      <EditModal open={!!edit} ro={ro} title={edit?.id ? `Verkaufsartikel ${edit.name}` : 'Neuer Verkaufsartikel'} onClose={() => setEdit(null)} busy={busy}
        canSave={!!edit?.name?.trim()} onSave={() => save(edit, { barcode: edit.barcode || null, name: edit.name, purchase_price: toNum(edit.purchase_price), price: toNum(edit.price) ?? 0, stock: Number(edit.stock) || 0, active: edit.active })}>
        {edit && (
          <div className="form-grid">
            <Field label="Barcode"><Input autoFocus {...f('barcode')} /></Field>
            <Field label="Bezeichnung *" span={2}><Input {...f('name')} /></Field>
            <Field label="Einkaufspreis"><Input inputMode="decimal" {...f('purchase_price')} placeholder="0,00" /></Field>
            <Field label="Verkaufspreis"><Input inputMode="decimal" {...f('price')} placeholder="0,00" /></Field>
            <Field label="Bestand"><Input inputMode="numeric" {...f('stock')} /></Field>
            <div className="field set-checks"><Check label="Aktiv" checked={edit.active} disabled={ro} onChange={(v) => set({ active: v })} /></div>
          </div>
        )}
      </EditModal>
    </>
  );
}

/* ================= Verleihgruppen ================= */

const GR_FIELDS = ['name', 'group_name', 'device_type_name'];
const DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

/** Preistabelle laden: „ab Tag X“ = erster Tag ohne eigenen Preis, wenn danach ein Betrag pro Tag gilt */
function tableFrom(c) {
  const keys = Object.keys(c.tiers || {}).map(Number).filter((k) => k >= 1 && k <= 31);
  const max = keys.length ? Math.max(...keys) : 0;
  const auto = c.extra_day > 0 && max < 31 ? max + 1 : '';
  return { tiers: Object.fromEntries(Object.entries(c.tiers || {}).map(([k, v]) => [k, numText(v)])), autoFrom: auto ? String(auto) : '', extra: numText(c.extra_day || '') };
}
/** Preis eines Tages in der Tabelle (ab Tag X automatisch: letzter Tagespreis + Betrag je weiterem Tag) */
export function dayPrice(tiers, autoFrom, extra, d) {
  const x = Number(autoFrom);
  if (x >= 2 && d >= x) {
    const prev = parseNum(tiers[x - 1]) || 0;
    return Math.round((prev + (d - x + 1) * (parseNum(extra) || 0)) * 100) / 100;
  }
  return tiers[d] === '' || tiers[d] == null ? null : parseNum(tiers[d]);
}

function GroupsTab({ ro, newReq }) {
  const toast = useToast();
  const { data, reload } = useApi('/categories', null, ['categories', 'prices', 'masterdata']);
  const { data: types } = useApi('/device-types', null, ['masterdata']);
  const { data: rates, reload: reloadRates } = useApi('/rate-lists', null, ['masterdata']);
  const [edit, setEdit] = useState(null);
  const [rateEdit, setRateEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const blank = useMemo(() => () => setEdit({
    name: '', group_name: '', device_type_id: '', active: 1, reservable: 1, no_discount: 0, no_commission: 0, needs_din: 0, popup_text: '',
    swap_fee: '', deposit: '', price_h1: '', price_h2: '', price_h3: '', price_halfday: '', downgrade_after_days: '', downgrade_to_id: '',
    service_after_rentals: '', rate_list_ids: [], tiers: {}, autoFrom: '', extra: ''
  }), []);
  useNew(newReq, blank);
  const extra = useMemo(() => (types || []).filter((t) => (data || []).some((c) => c.device_type_id === t.id)).map((t) => [`t${t.id}`, t.name, (c) => c.device_type_id === t.id]), [types, data]);
  const { rows, head } = useListFilter(data, GR_FIELDS, extra);
  if (!data) return <Spinner />;

  const open = async (c) => {
    try {
      const full = await api.get(`/categories/${c.id}`);
      const num = (v) => (v == null ? '' : numText(v));
      setEdit({
        ...full, ...tableFrom(full), swap_fee: num(full.swap_fee || ''), deposit: num(full.deposit || ''), price_h1: num(full.price_h1), price_h2: num(full.price_h2),
        price_h3: num(full.price_h3), price_halfday: num(full.price_halfday), downgrade_after_days: full.downgrade_after_days ?? '', service_after_rentals: full.service_after_rentals ?? '',
        downgrade_to_id: full.downgrade_to_id ?? '', device_type_id: full.device_type_id ?? '', popup_text: full.popup_text || ''
      });
    } catch (e) {
      toast.error(e);
    }
  };
  const set = (patch) => setEdit({ ...edit, ...patch });
  const f = (k) => ({ value: edit[k] ?? '', disabled: ro, onChange: (e) => set({ [k]: e.target.value }) });
  const x = Number(edit?.autoFrom) || 0;

  const save = async () => {
    const tiers = {};
    for (const d of DAYS) {
      if (x >= 2 && d >= x) break;
      const v = edit.tiers[d];
      if (v !== '' && v != null) tiers[d] = parseNum(v);
    }
    const { autoFrom, extra: ex, price_list, ...rest } = edit;
    void autoFrom; void price_list;
    const body = {
      ...rest, tiers, extra_day: parseNum(ex) || 0,
      swap_fee: toNum(edit.swap_fee) ?? 0, deposit: toNum(edit.deposit) ?? 0,
      price_h1: toNum(edit.price_h1), price_h2: toNum(edit.price_h2), price_h3: toNum(edit.price_h3), price_halfday: toNum(edit.price_halfday),
      downgrade_after_days: toNum(edit.downgrade_after_days), service_after_rentals: toNum(edit.service_after_rentals),
      downgrade_to_id: edit.downgrade_to_id || null, device_type_id: edit.device_type_id || null, group_name: edit.group_name || (types || []).find((t) => t.id == edit.device_type_id)?.name || 'Sonstige'
    };
    setBusy(true);
    try {
      if (edit.id) await api.put(`/categories/${edit.id}`, body);
      else await api.post('/categories', body);
      toast('Verleihgruppe gespeichert');
      setEdit(null);
      reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <ListCard head={<>{head('Verleihgruppe oder Geräteart …')}<div className="md-head-act"><Button variant="quiet" onClick={() => setRateEdit(true)}>Preislisten (Rabatte) …</Button></div></>}
        count={rows.length} unit="Verleihgruppen" empty="Keine Verleihgruppen gefunden">
        <table className="table t2 lst-table md-table">
          <thead><tr><th style={{ width: '28%' }}>Verleihgruppe</th><th>Geräteart</th><th>reservierbar</th><th className="num">Preis 1 Tag</th><th>Rabattsperre</th><th>keine Provision</th><th className="num">Artikel</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className={`clickable ${c.active ? '' : 'row-muted'}`} onClick={() => open(c)} title="Bearbeiten">
                <td><b className="c2-main">{c.name}</b><span className="c2-sub">{c.group_name || '–'}</span></td>
                <td>{c.device_type_name || <span className="dash">–</span>}</td>
                <td>{yes(c.reservable)}</td>
                <td className="num">{money(c.price_day1)}</td>
                <td>{yes(c.no_discount)}</td>
                <td>{yes(c.no_commission)}</td>
                <td className="num">{c.total}</td>
                <td>{state(c)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ListCard>

      <EditModal open={!!edit} ro={ro} width={900} title={edit?.id ? `Verleihgruppe ${edit.name}` : 'Neue Verleihgruppe'} onClose={() => setEdit(null)} busy={busy}
        canSave={!!edit?.name?.trim()} onSave={save}>
        {edit && (
          <div className="md-group">
            <div className="form-grid g4">
              <Field label="Bezeichnung *" span={2}><Input autoFocus {...f('name')} placeholder="z. B. Ski Premium" /></Field>
              <Field label="Geräteart"><Select placeholder="wählen" options={(types || []).filter((t) => t.active || t.id == edit.device_type_id).map((t) => [t.id, t.name])} {...f('device_type_id')} /></Field>
              <Field label="Gruppe in Listen" hint="Überschrift in Artikelliste/Verleihmaske"><Input {...f('group_name')} placeholder="z. B. Ski" /></Field>
              <Field label="Tauschgebühr"><Input inputMode="decimal" {...f('swap_fee')} placeholder="0,00" /></Field>
              <Field label="Kaution"><Input inputMode="decimal" {...f('deposit')} placeholder="0,00" /></Field>
              <Field label="Hinweis-Popup" span={2} hint="erscheint beim Verleih eines Artikels dieser Gruppe"><Input {...f('popup_text')} placeholder="z. B. Helm-Empfehlung ansprechen" /></Field>
              <div className="field span4 set-checks md-checks">
                <Check label="Aktiv" checked={edit.active} disabled={ro} onChange={(v) => set({ active: v })} />
                <Check label="Reservierbar" checked={edit.reservable} disabled={ro} onChange={(v) => set({ reservable: v })} />
                <Check label="Rabattsperre" checked={edit.no_discount} disabled={ro} onChange={(v) => set({ no_discount: v })} />
                <Check label="Keine Provision" checked={edit.no_commission} disabled={ro} onChange={(v) => set({ no_commission: v })} />
                <Check label="Z-Wert nötig" checked={edit.needs_din} disabled={ro} onChange={(v) => set({ needs_din: v })} />
              </div>
            </div>

            <div className="md-sub">Preistabelle {edit.price_list && <span className="muted">– Standard-Preisliste „{edit.price_list.name}“</span>}</div>
            <div className="md-hours">
              <Field label="1. Stunde"><Input inputMode="decimal" {...f('price_h1')} /></Field>
              <Field label="2. Stunde"><Input inputMode="decimal" {...f('price_h2')} /></Field>
              <Field label="3. Stunde"><Input inputMode="decimal" {...f('price_h3')} /></Field>
              <Field label="Halbtag"><Input inputMode="decimal" {...f('price_halfday')} /></Field>
              <Field label="Automatik ab Tag" hint="leer = alle Tage von Hand"><Input inputMode="numeric" {...f('autoFrom')} placeholder="z. B. 8" /></Field>
              <Field label="+ Betrag pro Tag" hint="auch nach Tag 31"><Input inputMode="decimal" {...f('extra')} placeholder="0,00" /></Field>
            </div>
            <div className="md-days" role="group" aria-label="Preis je Verleihdauer in Tagen">
              {DAYS.map((d) => {
                const auto = x >= 2 && d >= x;
                const v = auto ? dayPrice(edit.tiers, edit.autoFrom, edit.extra, d) : edit.tiers[d] ?? '';
                return (
                  <label key={d} className={`md-day ${auto ? 'auto' : ''}`}>
                    <span>Tag {d}</span>
                    <input className="input" inputMode="decimal" aria-label={`Preis Tag ${d}`} disabled={ro || auto} value={auto ? numText(v ?? '') : v}
                      onChange={(e) => set({ tiers: { ...edit.tiers, [d]: e.target.value } })} />
                  </label>
                );
              })}
            </div>

            <div className="md-cols">
              <div>
                <div className="md-sub">Preislisten (Rabatt auf diese Preise)</div>
                {(rates || []).filter((r) => r.active || edit.rate_list_ids.includes(r.id)).map((r) => (
                  <Check key={r.id} disabled={ro} checked={edit.rate_list_ids.includes(r.id)}
                    label={<>{r.name} <span className="muted">– {numText(r.percent)} %{rateCond(r)}</span></>}
                    onChange={(v) => set({ rate_list_ids: v ? [...edit.rate_list_ids, r.id] : edit.rate_list_ids.filter((id) => id !== r.id) })} />
                ))}
                {!rates?.length && <p className="muted">Noch keine Preislisten – über „Preislisten (Rabatte) …“ anlegen.</p>}
              </div>
              <div>
                <div className="md-sub">Automatik</div>
                <div className="form-grid g2">
                  <Field label="Nach Verleihtagen" hint="dann in andere Gruppe"><Input inputMode="numeric" {...f('downgrade_after_days')} placeholder="aus" /></Field>
                  <Field label="Herabstufen in"><Select placeholder="–" options={data.filter((c) => c.id !== edit.id).map((c) => [c.id, c.name])} {...f('downgrade_to_id')} /></Field>
                  <Field label="Service-Sperre nach" hint="Verleihen seit letztem Service"><Input inputMode="numeric" {...f('service_after_rentals')} placeholder="aus" /></Field>
                </div>
              </div>
            </div>
          </div>
        )}
      </EditModal>
      <RateListsModal open={rateEdit} ro={ro} rates={rates} onClose={() => setRateEdit(false)} onSaved={() => { reloadRates(); reload(); }} />
    </>
  );
}

const fmtD = (iso) => (iso ? iso.split('-').reverse().join('.') : '');
function rateCond(r) {
  const p = [];
  if (r.age_from != null || r.age_to != null) p.push(`Alter ${r.age_from ?? 0}–${r.age_to ?? '…'} J.`);
  if (r.date_from || r.date_to) p.push(`${fmtD(r.date_from) || '…'} bis ${fmtD(r.date_to) || '…'}`);
  return p.length ? ` · ${p.join(' · ')}` : '';
}

/** Preislisten = Prozent-Rabatt, optional nach Alter (von/bis) und Datum (von/bis) */
function RateListsModal({ open, ro, rates, onClose, onSaved }) {
  const [edit, setEdit] = useState(null);
  const { save, busy } = useSaver('/rate-lists', () => { setEdit(null); onSaved(); });
  const f = (k) => ({ value: edit?.[k] ?? '', disabled: ro, onChange: (e) => setEdit({ ...edit, [k]: e.target.value }) });
  return (
    <Modal open={open} onClose={() => { setEdit(null); onClose(); }} title="Preislisten (Rabatte)" width={720}
      footer={<>{!ro && !edit && <Button variant="quiet" icon={Plus} onClick={() => setEdit({ name: '', percent: '', age_from: '', age_to: '', date_from: '', date_to: '', active: 1 })}>Neue Preisliste</Button>}<div className="grow" />
        {edit ? <><Button variant="ghost" onClick={() => setEdit(null)}>Zurück</Button>{!ro && <Button variant="primary" loading={busy} disabled={!edit.name?.trim()} onClick={() => save(edit, { ...edit, percent: toNum(edit.percent) ?? 0, date_from: edit.date_from || null, date_to: edit.date_to || null })}>Speichern</Button>}</>
          : <Button variant="ghost" onClick={onClose}>Schließen</Button>}</>}>
      {!edit && (
        <table className="table t2 md-table">
          <thead><tr><th>Bezeichnung</th><th className="num">Rabatt</th><th>Bedingung</th><th className="num">Gruppen</th><th>Status</th></tr></thead>
          <tbody>
            {(rates || []).map((r) => (
              <tr key={r.id} className={`clickable ${r.active ? '' : 'row-muted'}`} onClick={() => setEdit({ ...r, percent: numText(r.percent), age_from: r.age_from ?? '', age_to: r.age_to ?? '', date_from: r.date_from || '', date_to: r.date_to || '' })}>
                <td><b>{r.name}</b></td><td className="num">{numText(r.percent)} %</td><td className="muted">{rateCond(r).replace(/^ · /, '') || 'immer'}</td><td className="num">{r.category_ids.length}</td><td>{state(r)}</td>
              </tr>
            ))}
            {!rates?.length && <tr><td colSpan={5}><EmptyState compact icon={Database} title="Noch keine Preislisten">z. B. „Hausgast“ 20 % oder „Kinder“ bis 12 Jahre</EmptyState></td></tr>}
          </tbody>
        </table>
      )}
      {edit && (
        <form className="form-grid" onSubmit={(e) => e.preventDefault()}>
          <Field label="Bezeichnung *" span={2}><Input autoFocus {...f('name')} placeholder="z. B. Hausgast" /></Field>
          <Field label="Rabatt in %"><Input inputMode="decimal" {...f('percent')} placeholder="20" /></Field>
          <Field label="Alter von (Jahre)"><Input inputMode="numeric" {...f('age_from')} /></Field>
          <Field label="Alter bis (Jahre)"><Input inputMode="numeric" {...f('age_to')} /></Field>
          <div className="field set-checks"><Check label="Aktiv" checked={edit.active} disabled={ro} onChange={(v) => setEdit({ ...edit, active: v })} /></div>
          <Field label="Gültig von"><Input type="date" {...f('date_from')} /></Field>
          <Field label="Gültig bis"><Input type="date" {...f('date_to')} /></Field>
          <p className="muted span3">Zuordnung zu Verleihgruppen im Fenster der jeweiligen Verleihgruppe. Bei Rabattsperre greift keine Preisliste.</p>
        </form>
      )}
    </Modal>
  );
}
