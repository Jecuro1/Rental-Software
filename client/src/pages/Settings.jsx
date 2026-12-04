import { useEffect, useState } from 'react';
import { Save, Plus, Download, DatabaseBackup, Copy } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtDateTime, fmtMoney, ROLE_LABEL } from '../lib/format.js';
import { Button, Card, Field, Input, Select, Modal, Tabs, Badge, Spinner, CategoryChip, useToast, PageHeader } from '../components/ui.jsx';

const SECTIONS = [
  { group: 'Persönlich', items: [['account', 'Mein Konto', 'Passwort ändern'], ['station', 'Arbeitsplatz', 'Name dieses PCs, Ansicht']] },
  { group: 'Verleih', role: 'manager', items: [['prices', 'Preise', 'Preislisten & Saisonzeiten'], ['categories', 'Kategorien', 'Ski, Schuhe, Helme …'], ['services', 'Werkstatt-Leistungen', 'Service-Preisliste'], ['products', 'Shop-Produkte', 'Zubehör & Bestand']] },
  { group: 'Team', role: 'manager', items: [['users', 'Benutzer', 'Mitarbeiter, Rollen, PIN']] },
  { group: 'System', role: 'admin', items: [['company', 'Firma & Regeln', 'Adresse, Vertragstext, Gebühren'], ['backup', 'Datensicherung', 'Sicherungen & Download'], ['audit', 'Protokoll', 'Wer hat was geändert']] }
];

export default function SettingsPage() {
  const { can } = useAuth();
  const sections = SECTIONS.filter((s) => !s.role || can(s.role));
  const [tab, setTab] = useState(can('manager') ? 'prices' : 'account');
  const current = sections.flatMap((s) => s.items).find(([k]) => k === tab);
  return (
    <>
      <PageHeader title="Einstellungen" sub="Alles lokal auf Ihrem Server gespeichert." />
      <div className="settings-layout">
        <nav className="settings-nav card" style={{ padding: 8 }}>
          {sections.map((s) => (
            <div key={s.group} className="col">
              <div className="nav-group">{s.group}</div>
              {s.items.map(([k, label, desc]) => (
                <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>
                  <b>{label}</b>
                  <span>{desc}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div style={{ minWidth: 0 }}>
          <h2 style={{ margin: '0 0 14px' }}>{current?.[1]}</h2>
          {tab === 'account' && <Account />}
          {tab === 'station' && <Station />}
          {tab === 'company' && <Company />}
          {tab === 'prices' && <Prices />}
          {tab === 'categories' && <Categories />}
          {tab === 'services' && <SimpleTable url="/service-types" title="Service-Leistungen" fields={[['name', 'Bezeichnung'], ['price', 'Preis €', 'number'], ['duration_min', 'Dauer min', 'number']]} />}
          {tab === 'products' && <SimpleTable url="/products" title="Shop-Produkte" fields={[['barcode', 'Barcode'], ['name', 'Bezeichnung'], ['price', 'Preis €', 'number'], ['tax_rate', 'USt %', 'number'], ['stock', 'Bestand', 'number']]} />}
          {tab === 'users' && <Users />}
          {tab === 'backup' && <Backup />}
          {tab === 'audit' && <Audit />}
        </div>
      </div>
    </>
  );
}

function Account() {
  const toast = useToast();
  const { user } = useAuth();
  const [f, setF] = useState({ old_password: '', new_password: '' });
  return (
    <Card title={`Angemeldet als ${user.display_name} (${ROLE_LABEL[user.role]})`} className="" >
      <div className="grid g3" style={{ maxWidth: 700 }}>
        <Field label="Altes Passwort"><Input type="password" value={f.old_password} onChange={(e) => setF({ ...f, old_password: e.target.value })} /></Field>
        <Field label="Neues Passwort"><Input type="password" value={f.new_password} onChange={(e) => setF({ ...f, new_password: e.target.value })} /></Field>
        <Button style={{ alignSelf: 'flex-end' }} variant="primary" onClick={async () => { try { await api.post('/auth/password', f); toast('Passwort geändert'); setF({ old_password: '', new_password: '' }); } catch (e) { toast.error(e); } }}>Ändern</Button>
      </div>
    </Card>
  );
}

function Station() {
  const toast = useToast();
  const [name, setName] = useState(localStorage.getItem('alpinrent.station') || '');
  return (
    <Card title="Dieser Arbeitsplatz">
      <div className="row gap" style={{ maxWidth: 560, alignItems: 'flex-end' }}>
        <Field label="Name des Arbeitsplatzes (z.B. Kasse 1, Werkstatt)" className="grow"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Button variant="primary" onClick={() => { localStorage.setItem('alpinrent.station', name); toast('Gespeichert – wird nach Neuladen angezeigt'); }}>Speichern</Button>
      </div>
      <p className="muted small mt">
        Barcode-Scanner: jeder USB-/Bluetooth-Scanner im Tastatur-Modus mit „Enter“ als Abschluss funktioniert ohne Treiber.
        Bondrucker/Etikettendrucker werden über den normalen Druckdialog des Browsers angesprochen.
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
  return (
    <Card title="Firmendaten & Verleihregeln" actions={<Button variant="primary" icon={Save} onClick={async () => { await api.put('/settings', s); reloadSettings(); toast('Gespeichert'); }}>Speichern</Button>}>
      <div className="form-grid">
        <Field label="Firmenname"><Input {...f('company_name')} /></Field>
        <Field label="Adresse"><Input {...f('company_address')} /></Field>
        <Field label="Telefon"><Input {...f('company_phone')} /></Field>
        <Field label="E-Mail"><Input {...f('company_email')} /></Field>
        <Field label="UID-Nummer"><Input {...f('company_uid')} /></Field>
        <Field label="USt.-Satz Miete %"><Input {...f('tax_rate', 'number')} /></Field>
        <Field label="Rückgabe bis (Uhr)"><Input {...f('return_hour', 'number')} /></Field>
        <Field label="Kulanzzeit Rückgabe (Min.)"><Input {...f('grace_minutes', 'number')} /></Field>
        <Field label="Versicherung % vom Mietpreis"><Input {...f('insurance_percent', 'number')} /></Field>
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

  return (
    <>
      <div className="row gap mb wrap">
        <Tabs tabs={data.lists.map((l) => [l.id, <>{l.name} {l.id === data.active && <Badge color="green">aktiv</Badge>}</>])} value={sel} onChange={setSel} />
        <Button icon={Copy} onClick={() => setNewList({ name: '', valid_from: '', valid_to: '', copy_from: sel })}>Neue Preisliste (Saison)</Button>
      </div>
      <Card
        title="Preisstaffel (Gesamtpreis für n Tage)"
        actions={<Button variant="primary" icon={Save} onClick={save}>Speichern</Button>}
        pad={false}
      >
        <div className="card-body grid g4">
          <Field label="Name"><Input value={meta.name || ''} onChange={(e) => setMeta({ ...meta, name: e.target.value })} /></Field>
          <Field label="Gültig von" hint="leer = immer"><Input type="date" value={meta.valid_from} onChange={(e) => setMeta({ ...meta, valid_from: e.target.value })} /></Field>
          <Field label="Gültig bis"><Input type="date" value={meta.valid_to} onChange={(e) => setMeta({ ...meta, valid_to: e.target.value })} /></Field>
          <Field label="Standard"><label className="check" style={{ height: 36 }}><input type="checkbox" checked={!!meta.is_default} onChange={(e) => setMeta({ ...meta, is_default: e.target.checked ? 1 : 0 })} /> Standard-Preisliste</label></Field>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Kategorie</th>
                {[...Array(maxDays)].map((_, i) => <th key={i} className="right">{i + 1} T</th>)}
                <th className="right">+ Tag</th>
              </tr>
            </thead>
            <tbody>
              {cats.map((c) => (
                <tr key={c.id}>
                  <td><CategoryChip name={c.name} color={c.color} /></td>
                  {[...Array(maxDays)].map((_, i) => (
                    <td key={i} style={{ padding: 3 }}>
                      <Input type="number" value={rows[c.id]?.tiers?.[i + 1] ?? ''} onChange={(e) => setTier(c.id, i + 1, e.target.value)} style={{ width: 62, height: 30, textAlign: 'right', padding: '0 6px' }} />
                    </td>
                  ))}
                  <td style={{ padding: 3 }}>
                    <Input type="number" value={rows[c.id]?.extra_day ?? ''} onChange={(e) => setRows({ ...rows, [c.id]: { ...(rows[c.id] || { tiers: {} }), extra_day: e.target.value } })} style={{ width: 62, height: 30, textAlign: 'right', padding: '0 6px' }} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="card-body muted small">Leere Tage werden aus dem letzten Staffelpreis + „je weiterem Tag“ berechnet. Saison-Preislisten mit Datum haben Vorrang vor der Standardliste.</div>
      </Card>
      <Modal open={!!newList} onClose={() => setNewList(null)} title="Neue Preisliste" width={520}
        footer={<Button variant="primary" onClick={async () => { const r = await api.post('/price-lists', newList); setNewList(null); await reload(); setSel(r.id); }}>Anlegen (Preise kopieren)</Button>}>
        {newList && (
          <div className="grid g3">
            <Field label="Name"><Input autoFocus value={newList.name} onChange={(e) => setNewList({ ...newList, name: e.target.value })} placeholder="z.B. Nebensaison" /></Field>
            <Field label="Von"><Input type="date" value={newList.valid_from} onChange={(e) => setNewList({ ...newList, valid_from: e.target.value })} /></Field>
            <Field label="Bis"><Input type="date" value={newList.valid_to} onChange={(e) => setNewList({ ...newList, valid_to: e.target.value })} /></Field>
          </div>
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
  return (
    <Card title="Artikelkategorien" actions={<Button icon={Plus} onClick={() => setEdit({ name: '', group_name: 'Ski', color: '#3b82f6', needs_din: 0, deposit: 0, sort: data.length, active: 1 })}>Neu</Button>} pad={false}>
      <table className="table">
        <thead><tr><th>Kategorie</th><th>Gruppe</th><th>Bindung (Z-Wert)</th><th className="right">Kaution</th><th className="right">Bestand</th><th>Aktiv</th></tr></thead>
        <tbody>
          {data.map((c) => (
            <tr key={c.id} className="clickable" onClick={() => setEdit(c)}>
              <td><CategoryChip name={c.name} color={c.color} /></td><td>{c.group_name}</td><td>{c.needs_din ? 'ja' : '–'}</td><td className="right">{fmtMoney(c.deposit)}</td><td className="right">{c.total}</td><td>{c.active ? 'ja' : 'nein'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Modal open={!!edit} onClose={() => setEdit(null)} title="Kategorie" width={600} footer={<Button variant="primary" onClick={save}>Speichern</Button>}>
        {edit && (
          <div className="form-grid">
            <Field label="Name"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Gruppe"><Input value={edit.group_name} onChange={(e) => setEdit({ ...edit, group_name: e.target.value })} /></Field>
            <Field label="Farbe"><Input type="color" value={edit.color} onChange={(e) => setEdit({ ...edit, color: e.target.value })} /></Field>
            <Field label="Kaution-Vorschlag €"><Input type="number" value={edit.deposit} onChange={(e) => setEdit({ ...edit, deposit: Number(e.target.value) })} /></Field>
            <Field label="Sortierung"><Input type="number" value={edit.sort} onChange={(e) => setEdit({ ...edit, sort: Number(e.target.value) })} /></Field>
            <Field label="Optionen">
              <label className="check"><input type="checkbox" checked={!!edit.needs_din} onChange={(e) => setEdit({ ...edit, needs_din: e.target.checked ? 1 : 0 })} /> Bindungseinstellung</label>
              <label className="check"><input type="checkbox" checked={!!edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked ? 1 : 0 })} /> Aktiv</label>
            </Field>
          </div>
        )}
      </Modal>
    </Card>
  );
}

function SimpleTable({ url, title, fields }) {
  const toast = useToast();
  const { data, reload } = useApi(url);
  const [edit, setEdit] = useState(null);
  if (!data) return <Spinner />;
  const save = async () => {
    try {
      if (edit.id) await api.put(`${url}/${edit.id}`, edit);
      else await api.post(url, edit);
      setEdit(null);
      reload();
      toast('Gespeichert');
    } catch (e) {
      toast.error(e);
    }
  };
  return (
    <Card title={title} actions={<Button icon={Plus} onClick={() => setEdit({ active: 1 })}>Neu</Button>} pad={false}>
      <table className="table">
        <thead><tr>{fields.map(([k, l]) => <th key={k}>{l}</th>)}<th>Aktiv</th></tr></thead>
        <tbody>
          {data.map((r) => (
            <tr key={r.id} className={`clickable ${r.active ? '' : 'row-muted'}`} onClick={() => setEdit(r)}>
              {fields.map(([k, , t]) => <td key={k}>{k === 'price' ? fmtMoney(r[k]) : r[k]}{t === 'number' && k !== 'price' ? '' : ''}</td>)}
              <td>{r.active ? 'ja' : 'nein'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={title} width={600} footer={<Button variant="primary" onClick={save}>Speichern</Button>}>
        {edit && (
          <div className="form-grid">
            {fields.map(([k, l, t]) => (
              <Field key={k} label={l}><Input type={t || 'text'} value={edit[k] ?? ''} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} /></Field>
            ))}
            <Field label="Status"><label className="check" style={{ height: 36 }}><input type="checkbox" checked={!!edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked ? 1 : 0 })} /> Aktiv</label></Field>
          </div>
        )}
      </Modal>
    </Card>
  );
}

function Users() {
  const toast = useToast();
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
  return (
    <Card title="Benutzer & Rechte" actions={can('admin') && <Button icon={Plus} onClick={() => setEdit({ role: 'staff', active: 1, branch_id: branches?.[0]?.id })}>Neuer Benutzer</Button>} pad={false}>
      <table className="table">
        <thead><tr><th>Name</th><th>Benutzername</th><th>Rolle</th><th>Status</th><th>Seit</th></tr></thead>
        <tbody>
          {data.map((u) => (
            <tr key={u.id} className={can('admin') ? 'clickable' : ''} onClick={() => can('admin') && setEdit({ ...u })}>
              <td className="strong">{u.display_name}</td><td className="mono">{u.username}</td><td><Badge color={u.role === 'admin' ? 'violet' : u.role === 'manager' ? 'blue' : 'gray'}>{ROLE_LABEL[u.role]}</Badge></td>
              <td>{u.active ? <Badge color="green">aktiv</Badge> : <Badge>deaktiviert</Badge>}</td><td className="muted">{fmtDateTime(u.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="card-body muted small">Rollen: <b>Mitarbeiter</b> – Theke, Rückgabe, Werkstatt · <b>Leitung</b> – zusätzlich Preise, Inventar, Storno, Auswertungen · <b>Administrator</b> – alles inkl. Benutzer & Sicherung.</div>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Benutzer bearbeiten' : 'Neuer Benutzer'} width={620} footer={<Button variant="primary" onClick={save}>Speichern</Button>}>
        {edit && (
          <div className="form-grid">
            <Field label="Anzeigename"><Input value={edit.display_name || ''} onChange={(e) => setEdit({ ...edit, display_name: e.target.value })} /></Field>
            <Field label="Benutzername"><Input value={edit.username || ''} disabled={!!edit.id} onChange={(e) => setEdit({ ...edit, username: e.target.value })} /></Field>
            <Field label={edit.id ? 'Neues Passwort (optional)' : 'Passwort'}><Input type="password" value={edit.password || ''} onChange={(e) => setEdit({ ...edit, password: e.target.value })} /></Field>
            <Field label="Schnell-PIN (optional)" hint="für Benutzerwechsel an der Theke"><Input type="password" inputMode="numeric" value={edit.pin || ''} onChange={(e) => setEdit({ ...edit, pin: e.target.value })} /></Field>
            <Field label="Rolle"><Select value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value })} options={Object.entries(ROLE_LABEL)} /></Field>
            <Field label="Filiale"><Select value={edit.branch_id || ''} onChange={(e) => setEdit({ ...edit, branch_id: Number(e.target.value) })} options={(branches || []).map((b) => [b.id, b.name])} /></Field>
            <Field label="Status"><label className="check" style={{ height: 36 }}><input type="checkbox" checked={!!edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked ? 1 : 0 })} /> aktiv</label></Field>
          </div>
        )}
      </Modal>
    </Card>
  );
}

function Backup() {
  const toast = useToast();
  const { data, reload } = useApi('/backups');
  const [busy, setBusy] = useState(false);
  if (!data) return <Spinner />;
  return (
    <Card
      title="Datensicherung"
      icon={DatabaseBackup}
      actions={<Button variant="primary" loading={busy} onClick={async () => { setBusy(true); try { await api.post('/backups'); toast('Sicherung erstellt'); reload(); } finally { setBusy(false); } }}>Jetzt sichern</Button>}
      pad={false}
    >
      <div className="card-body">
        <div className="alert blue">
          Automatische Sicherung täglich (die letzten 30 werden behalten). Speicherort auf dem Server: <span className="mono">{data.dir}</span>.
          Empfehlung: diesen Ordner zusätzlich auf ein NAS oder eine externe Festplatte kopieren lassen.
        </div>
      </div>
      <table className="table">
        <thead><tr><th>Datei</th><th>Erstellt</th><th className="right">Größe</th><th /></tr></thead>
        <tbody>
          {data.files.map((f) => (
            <tr key={f.name}>
              <td className="mono">{f.name}</td><td>{fmtDateTime(f.created_at)}</td><td className="right">{(f.size / 1024 / 1024).toFixed(2)} MB</td>
              <td className="right"><Button size="sm" icon={Download} onClick={() => api.download(`/backups/${encodeURIComponent(f.name)}`)}>Download</Button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

function Audit() {
  const { data } = useApi('/audit', { limit: 300 });
  if (!data) return <Spinner />;
  return (
    <Card title="Änderungsprotokoll (letzte 300)" pad={false}>
      <div className="table-wrap" style={{ maxHeight: 600 }}>
        <table className="table">
          <thead><tr><th>Zeit</th><th>Benutzer</th><th>Aktion</th><th>Objekt</th><th>Details</th></tr></thead>
          <tbody>
            {data.map((l) => (
              <tr key={l.id}><td className="nowrap">{fmtDateTime(l.created_at)}</td><td>{l.user_name}</td><td>{l.action}</td><td>{l.entity} {l.entity_id}</td><td className="mono small" style={{ maxWidth: 420, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.details}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
