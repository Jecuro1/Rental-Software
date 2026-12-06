import { useEffect, useState } from 'react';
import { Save, Plus, Download, Copy, DatabaseBackup } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtMoney, ROLE_LABEL } from '../lib/format.js';
import { useNow } from '../lib/when.js';
import { Button, Card, Field, Input, Select, Modal, Tabs, Badge, Spinner, CategoryChip, Avatar, EmptyState, useToast } from '../components/ui.jsx';
import { DateField, listStamp } from '../components/ListKit.jsx';
import CatIcon from '../components/CatIcon.jsx';

const SECTIONS = [
  { group: 'Persönlich', items: [['account', 'Mein Konto', 'Passwort ändern'], ['station', 'Arbeitsplatz', 'Name dieses PCs, Ansicht']] },
  { group: 'Verleih', role: 'manager', items: [['prices', 'Preise', 'Preislisten & Saisonzeiten'], ['categories', 'Kategorien', 'Ski, Bikes, Schuhe …']] },
  { group: 'Team', role: 'manager', items: [['users', 'Benutzer', 'Mitarbeiter, Rollen, PIN']] },
  { group: 'System', role: 'admin', items: [['company', 'Firma & Regeln', 'Adresse, AGB, Gebühren'], ['backup', 'Datensicherung', 'Sicherungen & Download'], ['audit', 'Protokoll', 'Wer hat was geändert']] }
];
/** ruhige Auswahl an Kategoriefarben (dieselben Töne wie die vorhandenen Kategorien) */
const SWATCHES = ['#2563eb', '#3b82f6', '#06b6d4', '#14b8a6', '#10b981', '#22c55e', '#84cc16', '#eab308', '#f59e0b', '#f97316', '#ef4444', '#ec4899', '#a855f7', '#8b5cf6', '#64748b'];

export default function SettingsPage() {
  const { can } = useAuth();
  const sections = SECTIONS.filter((s) => !s.role || can(s.role));
  const [tab, setTab] = useState(can('manager') ? 'prices' : 'account');
  const current = sections.flatMap((s) => s.items).find(([k]) => k === tab);
  return (
    <div className="page fill">
      <div className="toolbar">
        <span className="title">Stammdaten</span>
        <span className="tb-note">Alle Daten liegen lokal auf Ihrem Server – keine Cloud.</span>
      </div>
      <div className="settings-layout">
        <nav className="settings-nav card scroll-fade" aria-label="Bereiche der Stammdaten">
          {sections.map((s) => (
            <div key={s.group} className="col">
              <div className="nav-group">{s.group}</div>
              {s.items.map(([k, label, desc]) => (
                <button type="button" key={k} className={tab === k ? 'active' : ''} aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}>
                  <b>{label}</b>
                  <span>{desc}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className={`settings-main ${tab === 'audit' ? 'is-fill' : 'scroll-fade'}`}>
          <h2 className="settings-title">{current?.[1]} <span>{current?.[2]}</span></h2>
          {tab === 'account' && <Account />}
          {tab === 'station' && <Station />}
          {tab === 'company' && <Company />}
          {tab === 'prices' && <Prices />}
          {tab === 'categories' && <Categories />}
          {tab === 'users' && <Users />}
          {tab === 'backup' && <Backup />}
          {tab === 'audit' && <Audit />}
        </div>
      </div>
    </div>
  );
}

function Account() {
  const toast = useToast();
  const { user } = useAuth();
  const [f, setF] = useState({ old_password: '', new_password: '' });
  const change = async () => {
    try {
      await api.post('/auth/password', f);
      toast('Passwort geändert');
      setF({ old_password: '', new_password: '' });
    } catch (e) {
      toast.error(e);
    }
  };
  return (
    <Card title={<>{user.display_name} <span className="head-sub muted">{ROLE_LABEL[user.role]} · {user.username}</span></>}>
      <form className="set-row" onSubmit={(e) => { e.preventDefault(); change(); }}>
        <Field label="Altes Passwort"><Input type="password" autoComplete="current-password" value={f.old_password} onChange={(e) => setF({ ...f, old_password: e.target.value })} /></Field>
        <Field label="Neues Passwort"><Input type="password" autoComplete="new-password" value={f.new_password} onChange={(e) => setF({ ...f, new_password: e.target.value })} /></Field>
        <Button type="submit" variant="primary" disabled={!f.old_password || !f.new_password}>Passwort ändern</Button>
      </form>
    </Card>
  );
}

function Station() {
  const toast = useToast();
  const [name, setName] = useState(localStorage.getItem('alpinrent.station') || '');
  const save = () => { localStorage.setItem('alpinrent.station', name); toast('Gespeichert – wird nach Neuladen angezeigt'); };
  return (
    <Card title="Dieser Arbeitsplatz">
      <form className="set-row" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <Field label="Name des Arbeitsplatzes" hint="z. B. Kasse 1, Werkstatt" className="grow"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Button type="submit" variant="primary">Speichern</Button>
      </form>
      <p className="set-note">
        Barcode-Scanner: jeder USB- oder Bluetooth-Scanner im Tastatur-Modus mit „Enter“ als Abschluss funktioniert ohne Treiber.
        Bondrucker und Etikettendrucker werden über den normalen Druckdialog des Browsers angesprochen.
      </p>
    </Card>
  );
}

function Company() {
  const toast = useToast();
  const { reloadSettings } = useAuth();
  const { data } = useApi('/settings');
  const [s, setS] = useState(null);
  useEffect(() => setS(data), [data]);
  if (!s) return <Spinner />;
  const f = (k, type) => ({ type, value: s[k] ?? '', onChange: (e) => setS({ ...s, [k]: type === 'number' ? Number(e.target.value) : e.target.value }) });
  const save = async () => {
    try {
      await api.put('/settings', s);
      reloadSettings();
      toast('Gespeichert');
    } catch (e) {
      toast.error(e);
    }
  };
  return (
    <Card title="Firmendaten & Verleihregeln" actions={<Button variant="primary" icon={Save} onClick={save}>Speichern</Button>}>
      <div className="form-grid">
        <Field label="Firmenname"><Input {...f('company_name')} /></Field>
        <Field label="Adresse" span={2}><Input {...f('company_address')} /></Field>
        <Field label="Telefon"><Input {...f('company_phone')} /></Field>
        <Field label="E-Mail"><Input {...f('company_email')} /></Field>
        <Field label="UID-Nummer"><Input {...f('company_uid')} /></Field>
        <Field label="USt.-Satz Miete"><span className="unit-in"><Input {...f('tax_rate', 'number')} /><i>%</i></span></Field>
        <Field label="Rückgabe bis"><span className="unit-in"><Input {...f('return_hour', 'number')} /><i>Uhr</i></span></Field>
        <Field label="Kulanzzeit Rückgabe"><span className="unit-in"><Input {...f('grace_minutes', 'number')} /><i>Min.</i></span></Field>
        <Field label="Bruchschutz vom Mietpreis"><span className="unit-in"><Input {...f('insurance_percent', 'number')} /><i>%</i></span></Field>
      </div>
      <Field label="Vertragsbedingungen (erscheinen auf dem Mietvertrag)" className="mt">
        <textarea className="input" rows={6} {...f('contract_terms')} />
      </Field>
    </Card>
  );
}

function Prices() {
  const toast = useToast();
  const { data, reload } = useApi('/price-lists', null, ['prices']);
  const { data: cats } = useApi('/categories');
  const [sel, setSel] = useState(null);
  const [rows, setRows] = useState({});
  const [meta, setMeta] = useState({});
  const [newList, setNewList] = useState(null);
  const maxDays = 14;

  useEffect(() => {
    if (!data) return;
    const l = data.lists.find((x) => x.id === sel) || data.lists[0];
    if (!l) return;
    setSel(l.id);
    setMeta({ name: l.name, valid_from: l.valid_from || '', valid_to: l.valid_to || '', is_default: l.is_default });
    setRows(Object.fromEntries(l.prices.map((p) => [p.category_id, { tiers: { ...p.tiers }, extra_day: p.extra_day }])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, sel]);

  if (!data || !cats) return <Spinner />;
  const setTier = (cid, d, v) => setRows({ ...rows, [cid]: { ...(rows[cid] || { tiers: {}, extra_day: 0 }), tiers: { ...(rows[cid]?.tiers || {}), [d]: v } } });

  const save = async () => {
    try {
      await api.put(`/price-lists/${sel}`, { ...meta, valid_from: meta.valid_from || null, valid_to: meta.valid_to || null, prices: Object.entries(rows).map(([category_id, r]) => ({ category_id: Number(category_id), ...r })) });
      toast('Preisliste gespeichert');
      reload();
    } catch (e) {
      toast.error(e);
    }
  };
  const createList = async () => {
    try {
      const r = await api.post('/price-lists', newList);
      setNewList(null);
      await reload();
      setSel(r.id);
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <>
      <div className="set-bar">
        <Tabs tabs={data.lists.map((l) => [l.id, <>{l.name} {l.id === data.active && <Badge color="green">aktiv</Badge>}</>])} value={sel} onChange={setSel} />
        <Button variant="quiet" icon={Copy} onClick={() => setNewList({ name: '', valid_from: '', valid_to: '', copy_from: sel })}>Neue Preisliste</Button>
      </div>
      <Card title={<>Preisstaffel <span className="head-sub muted">Gesamtpreis für n Tage</span></>} actions={<Button variant="primary" icon={Save} onClick={save}>Speichern</Button>} pad={false}>
        <div className="card-body form-grid g4 price-meta">
          <Field label="Name"><Input value={meta.name || ''} onChange={(e) => setMeta({ ...meta, name: e.target.value })} /></Field>
          <Field label="Gültig von" hint="leer = immer"><DateField value={meta.valid_from} onChange={(v) => setMeta({ ...meta, valid_from: v })} /></Field>
          <Field label="Gültig bis"><DateField value={meta.valid_to} onChange={(v) => setMeta({ ...meta, valid_to: v })} /></Field>
          <Field label="Standard"><label className="check field-check"><input type="checkbox" checked={!!meta.is_default} onChange={(e) => setMeta({ ...meta, is_default: e.target.checked ? 1 : 0 })} /> Standard-Preisliste</label></Field>
        </div>
        {/* breiter als die Fläche: Kategorie bleibt stehen, rechts ein weicher Fade als Hinweis auf weitere Tage */}
        <div className="price-wrap scroll-fade-x">
          <table className="table price-table">
            <thead>
              <tr>
                <th>Kategorie</th>
                {[...Array(maxDays)].map((_, i) => <th key={i} className="num">{i + 1} T</th>)}
                <th className="num">+ Tag</th>
              </tr>
            </thead>
            <tbody>
              {cats.map((c) => (
                <tr key={c.id}>
                  <td><CategoryChip name={c.name} color={c.color} /></td>
                  {[...Array(maxDays)].map((_, i) => (
                    <td key={i} className="pc">
                      <Input type="number" placeholder="–" aria-label={`${c.name}, ${i + 1} ${i ? 'Tage' : 'Tag'}`} value={rows[c.id]?.tiers?.[i + 1] ?? ''} onChange={(e) => setTier(c.id, i + 1, e.target.value)} />
                    </td>
                  ))}
                  <td className="pc">
                    <Input type="number" placeholder="–" aria-label={`${c.name}, je weiterem Tag`} value={rows[c.id]?.extra_day ?? ''} onChange={(e) => setRows({ ...rows, [c.id]: { ...(rows[c.id] || { tiers: {} }), extra_day: e.target.value } })} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card-body set-note">Leere Tage werden aus dem letzten Staffelpreis plus „+ Tag“ berechnet. Saison-Preislisten mit Datum haben Vorrang vor der Standardliste.</div>
      </Card>
      <Modal open={!!newList} onClose={() => setNewList(null)} title="Neue Preisliste" width={560}
        footer={<><span className="foot-note">Preise der gewählten Liste werden kopiert.</span><div className="grow" /><Button variant="ghost" onClick={() => setNewList(null)}>Abbrechen</Button><Button variant="primary" disabled={!newList?.name} onClick={createList}>Anlegen</Button></>}>
        {newList && (
          <form className="form-grid" onSubmit={(e) => { e.preventDefault(); if (newList.name) createList(); }}>
            <button type="submit" hidden />
            <Field label="Name"><Input autoFocus value={newList.name} onChange={(e) => setNewList({ ...newList, name: e.target.value })} placeholder="z. B. Nebensaison" /></Field>
            <Field label="Gültig von"><DateField value={newList.valid_from} onChange={(v) => setNewList({ ...newList, valid_from: v })} /></Field>
            <Field label="Gültig bis"><DateField value={newList.valid_to} onChange={(v) => setNewList({ ...newList, valid_to: v })} /></Field>
          </form>
        )}
      </Modal>
    </>
  );
}

function Categories() {
  const toast = useToast();
  const { data, reload } = useApi('/categories', null, ['categories']);
  const [edit, setEdit] = useState(null);
  if (!data) return <Spinner />;
  const save = async () => {
    try {
      if (edit.id) await api.put(`/categories/${edit.id}`, edit);
      else await api.post('/categories', edit);
      setEdit(null);
      reload();
      toast('Gespeichert');
    } catch (e) {
      toast.error(e);
    }
  };
  const set = (patch) => setEdit({ ...edit, ...patch });
  return (
    <Card title={<>Artikelkategorien <span className="head-sub muted">{data.length}</span></>} actions={<Button variant="quiet" icon={Plus} onClick={() => setEdit({ name: '', group_name: 'Ski', color: '#3b82f6', needs_din: 0, deposit: 0, sort: data.length, active: 1 })}>Neue Kategorie</Button>} pad={false}>
      <table className="table t2 lst-table">
        <thead><tr><th style={{ width: '40%' }}>Kategorie</th><th>Bindung</th><th className="num">Kaution</th><th className="num">Bestand</th><th>Status</th></tr></thead>
        <tbody>
          {data.map((c) => (
            <tr key={c.id} className={`clickable ${c.active ? '' : 'row-muted'}`} onClick={() => setEdit(c)} title="Bearbeiten">
              <td className="cl-flex">
                <div className="who">
                  <span className="hist-ico cat-sw" style={{ '--c': c.color }}><CatIcon name={c.name} size={18} /></span>
                  <div className="who-t"><b className="c2-main">{c.name}</b><span className="c2-sub">{c.group_name || '–'}</span></div>
                </div>
              </td>
              <td>{c.needs_din ? 'Z-Wert' : <span className="dash">–</span>}</td>
              <td className="num">{c.deposit > 0 ? fmtMoney(c.deposit) : <span className="dash">–</span>}</td>
              <td className="num"><span className="c2-main">{c.total}</span><span className="c2-sub">{c.available} frei</span></td>
              <td>{c.active ? <Badge color="green">aktiv</Badge> : <Badge>inaktiv</Badge>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? `Kategorie ${edit.name}` : 'Neue Kategorie'} width={620}
        footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Abbrechen</Button><Button variant="primary" disabled={!edit?.name} onClick={save}>Speichern</Button></>}>
        {edit && (
          <form className="form-grid" onSubmit={(e) => { e.preventDefault(); if (edit.name) save(); }}>
            <button type="submit" hidden />
            <Field label="Name"><Input autoFocus value={edit.name} onChange={(e) => set({ name: e.target.value })} /></Field>
            <Field label="Gruppe"><Input value={edit.group_name || ''} onChange={(e) => set({ group_name: e.target.value })} /></Field>
            <Field label="Sortierung"><Input type="number" value={edit.sort} onChange={(e) => set({ sort: Number(e.target.value) })} /></Field>
            <Field label="Kaution-Vorschlag"><span className="money-in"><i>€</i><Input type="number" value={edit.deposit} onChange={(e) => set({ deposit: Number(e.target.value) })} /></span></Field>
            <div className="field span2">
              <span className="field-label">Farbe</span>
              <div className="swatches" role="radiogroup" aria-label="Farbe">
                {SWATCHES.map((col) => (
                  <button key={col} type="button" role="radio" aria-checked={edit.color === col} aria-label={col} className={edit.color === col ? 'on' : ''} style={{ '--c': col }} onClick={() => set({ color: col })} />
                ))}
                <label className="sw-own" title="Eigene Farbe"><input type="color" value={edit.color || '#3b82f6'} onChange={(e) => set({ color: e.target.value })} /></label>
              </div>
            </div>
            <div className="field span3 set-checks">
              <label className="check"><input type="checkbox" checked={!!edit.needs_din} onChange={(e) => set({ needs_din: e.target.checked ? 1 : 0 })} /> Bindungseinstellung (Z-Wert) nötig</label>
              <label className="check"><input type="checkbox" checked={!!edit.active} onChange={(e) => set({ active: e.target.checked ? 1 : 0 })} /> Aktiv</label>
            </div>
          </form>
        )}
      </Modal>
    </Card>
  );
}

function Users() {
  const toast = useToast();
  const now = useNow();
  const { can } = useAuth();
  const { data, reload } = useApi('/users');
  const { data: branches } = useApi('/branches');
  const [edit, setEdit] = useState(null);
  if (!data) return <Spinner />;
  const save = async () => {
    try {
      if (edit.id) await api.put(`/users/${edit.id}`, edit);
      else await api.post('/users', edit);
      setEdit(null);
      reload();
      toast('Benutzer gespeichert');
    } catch (e) {
      toast.error(e);
    }
  };
  const set = (patch) => setEdit({ ...edit, ...patch });
  return (
    <Card title={<>Benutzer & Rechte <span className="head-sub muted">{data.length}</span></>} actions={can('admin') && <Button variant="quiet" icon={Plus} onClick={() => setEdit({ role: 'staff', active: 1, branch_id: branches?.[0]?.id })}>Neuer Benutzer</Button>} pad={false}>
      <table className="table t2 lst-table">
        <thead><tr><th style={{ width: '42%' }}>Name</th><th>Rolle</th><th>Status</th><th className="num">Angelegt</th></tr></thead>
        <tbody>
          {data.map((u) => (
            <tr key={u.id} className={`${can('admin') ? 'clickable' : ''} ${u.active ? '' : 'row-muted'}`} onClick={() => can('admin') && setEdit({ ...u })}>
              <td className="cl-flex">
                <div className="who"><Avatar name={u.display_name} size={36} /><div className="who-t"><b className="c2-main">{u.display_name}</b><span className="c2-sub">{u.username}</span></div></div>
              </td>
              <td><Badge color={u.role === 'admin' ? 'violet' : u.role === 'manager' ? 'blue' : 'gray'}>{ROLE_LABEL[u.role]}</Badge></td>
              <td>{u.active ? <Badge color="green">aktiv</Badge> : <Badge>deaktiviert</Badge>}</td>
              <td className="num muted nowrap">{listStamp(u.created_at, now, false)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="card-body set-note">Rollen: <b>Mitarbeiter</b> – Theke, Rückgabe, Werkstatt · <b>Leitung</b> – zusätzlich Preise, Inventar, Storno, Auswertungen · <b>Administrator</b> – alles inkl. Benutzer & Sicherung.</div>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? `Benutzer ${edit.display_name || ''}` : 'Neuer Benutzer'} width={640}
        footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Abbrechen</Button><Button variant="primary" onClick={save}>Speichern</Button></>}>
        {edit && (
          <form className="form-grid g2" onSubmit={(e) => { e.preventDefault(); save(); }}>
            <button type="submit" hidden />
            <Field label="Anzeigename"><Input autoFocus value={edit.display_name || ''} onChange={(e) => set({ display_name: e.target.value })} /></Field>
            <Field label="Benutzername"><Input value={edit.username || ''} disabled={!!edit.id} onChange={(e) => set({ username: e.target.value })} /></Field>
            <Field label={edit.id ? 'Neues Passwort (optional)' : 'Passwort'}><Input type="password" autoComplete="new-password" value={edit.password || ''} onChange={(e) => set({ password: e.target.value })} /></Field>
            <Field label="Schnell-PIN (optional)" hint="für den Benutzerwechsel an der Theke"><Input type="password" inputMode="numeric" autoComplete="off" value={edit.pin || ''} onChange={(e) => set({ pin: e.target.value })} /></Field>
            <Field label="Rolle"><Select value={edit.role} onChange={(e) => set({ role: e.target.value })} options={Object.entries(ROLE_LABEL)} /></Field>
            <Field label="Filiale"><Select value={edit.branch_id || ''} onChange={(e) => set({ branch_id: Number(e.target.value) })} options={(branches || []).map((b) => [b.id, b.name])} /></Field>
            <div className="field span2"><label className="check"><input type="checkbox" checked={!!edit.active} onChange={(e) => set({ active: e.target.checked ? 1 : 0 })} /> Benutzer ist aktiv und darf sich anmelden</label></div>
          </form>
        )}
      </Modal>
    </Card>
  );
}

function Backup() {
  const toast = useToast();
  const now = useNow();
  const { data, reload } = useApi('/backups');
  const [busy, setBusy] = useState(false);
  if (!data) return <Spinner />;
  const run = async () => {
    setBusy(true);
    try {
      await api.post('/backups');
      toast('Sicherung erstellt');
      reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title={<>Sicherungen <span className="head-sub muted">{data.files.length}</span></>} actions={<Button variant="primary" icon={DatabaseBackup} loading={busy} onClick={run}>Jetzt sichern</Button>} pad={false}>
      <div className="card-body set-note">
        Automatisch täglich, die letzten 30 bleiben erhalten. Ordner auf dem Server: <span className="mono">{data.dir}</span> – am besten zusätzlich auf ein NAS oder eine externe Festplatte kopieren lassen.
      </div>
      <table className="table lst-table">
        <thead><tr><th style={{ width: '50%' }}>Datei</th><th>Erstellt</th><th className="num">Größe</th><th className="ra-col"><span className="sr-only">Aktion</span></th></tr></thead>
        <tbody>
          {data.files.map((f) => (
            <tr key={f.name}>
              <td className="mono ellipsis">{f.name}</td>
              <td className="nowrap">{listStamp(f.created_at, now)}</td>
              <td className="num">{(f.size / 1024 / 1024).toFixed(2).replace('.', ',')} MB</td>
              <td className="ra-col"><button type="button" className="btn btn-sm ra show" onClick={() => api.download(`/backups/${encodeURIComponent(f.name)}`)}><Download size={15} /> Laden</button></td>
            </tr>
          ))}
          {!data.files.length && <tr className="empty-row"><td colSpan={4}><EmptyState icon={DatabaseBackup} title="Noch keine Sicherung">Mit „Jetzt sichern“ die erste anlegen</EmptyState></td></tr>}
        </tbody>
      </table>
    </Card>
  );
}

/* Protokoll: Server-Kürzel lesbar machen (Unbekanntes bleibt wie geliefert) */
const AUDIT_ACTION = {
  login: 'Anmeldung', login_pin: 'Anmeldung per PIN', password_change: 'Passwort geändert', create: 'Angelegt', update: 'Geändert',
  delete: 'Gelöscht', anonymize: 'Anonymisiert', bulk_create: 'Serienanlage', status: 'Status geändert', cancel: 'Storniert',
  extend: 'Verlängert', return: 'Rückgabe', return_all: 'Alle zurück', remove_item: 'Artikel entfernt', swap: 'Artikel getauscht', backup: 'Sicherung'
};
const AUDIT_ENTITY = { rental: 'Vertrag', reservation: 'Reservierung', customer: 'Kunde', article: 'Artikel', user: 'Benutzer', price_list: 'Preisliste', settings: 'Stammdaten', service_order: 'Werkstatt' };
const AUDIT_KEY = { barcode: 'Barcode', from: 'von', to: 'nach', count: 'Anzahl', status: 'Status', file: 'Datei', article_id: 'Artikel-ID' };
function auditDetails(raw) {
  if (!raw) return '–';
  try {
    const d = JSON.parse(raw);
    if (Array.isArray(d)) return d.join(', ');
    if (d && typeof d === 'object') return Object.entries(d).map(([k, v]) => `${AUDIT_KEY[k] || k} ${v ?? '–'}`).join(' · ');
    return String(d);
  } catch {
    return raw;
  }
}

function Audit() {
  const now = useNow();
  const { data } = useApi('/audit', { limit: 300 });
  if (!data) return <Spinner />;
  return (
    <section className="card lst">
      <div className="lst-scroll">
        <table className="table t2 lst-table">
          <thead><tr><th>Zeit</th><th>Benutzer</th><th>Aktion</th><th style={{ width: '46%' }}>Details</th></tr></thead>
          <tbody>
            {data.map((l) => (
              <tr key={l.id}>
                <td className="nowrap">{listStamp(l.created_at, now)}</td>
                <td className="nowrap">{l.user_name || '–'}</td>
                <td className="nowrap"><span className="c2-main" title={l.action}>{AUDIT_ACTION[l.action] || l.action}</span><span className="c2-sub">{[AUDIT_ENTITY[l.entity] || l.entity, l.entity_id].filter(Boolean).join(' ')}</span></td>
                <td className="cl-flex"><span className="c2-main small" title={l.details || undefined}>{auditDetails(l.details)}</span></td>
              </tr>
            ))}
            {!data.length && <tr className="empty-row"><td colSpan={4}>Noch keine Einträge</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
