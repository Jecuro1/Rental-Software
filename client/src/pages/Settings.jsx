import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Save, Plus, Download, Copy, DatabaseBackup } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { useFKeys } from '../lib/fkeys.jsx';
import { fmtMoney, fmtPct, parseNum, parsePct, badPct, numText, round2, ROLE_LABEL, STATUS } from '../lib/format.js';
import { useNow } from '../lib/when.js';
import { Button, Card, Field, Input, Select, Modal, Tabs, Badge, Spinner, CategoryChip, Avatar, EmptyState, Kbd, useToast, useConfirm, MoneyInput, PercentInput } from '../components/ui.jsx';
import { DateField, listStamp, DATE_HINT } from '../components/ListKit.jsx';
import CatIcon from '../components/CatIcon.jsx';

/*
 * Gliederung (MENUE-SPEC §8.1) – gleiche Bereiche wie das Menü „System“; ?bereich=<Schlüssel> öffnet einen Bereich direkt.
 * Firmendaten, Verleihregeln und Texte auf Ausdrucken sind drei Teile derselben Ladeneinstellungen (ein Speichern je Teil).
 * Noch nicht gebaute Bereiche (Darstellung, Ansicht anpassen, Theke & Warnungen, Zahlungsarten, Leistungen) erscheinen erst,
 * wenn es sie gibt.
 */
const SECTIONS = [
  { group: 'Persönlich', items: [['account', 'Mein Konto', 'Passwort ändern']] },
  { group: 'Arbeitsplatz', items: [['station', 'Dieser Arbeitsplatz', 'Name dieses PCs']] },
  { group: 'Laden', role: 'admin', items: [['company', 'Firmendaten', 'Name, Adresse, UID'], ['rules', 'Verleihregeln', 'Rückgabezeit, Kulanz, Bruchschutz'], ['texts', 'Texte auf Ausdrucken', 'Verleihbedingungen']] },
  { group: 'Sortiment', role: 'manager', items: [['prices', 'Preise', 'Preislisten & Saisonzeiten'], ['categories', 'Kategorien', 'Ski, Bikes, Schuhe …']] },
  { group: 'Team', role: 'manager', items: [['users', 'Benutzer & Rechte', 'Mitarbeiter, Rollen, PIN']] },
  { group: 'Daten', role: 'admin', items: [['backup', 'Datensicherung', 'Sicherungen & Download'], ['audit', 'Änderungsprotokoll', 'Wer hat was geändert']] }
];
/** Teile der Ladeneinstellungen und ihr Wortlaut in der Rückfrage „Änderungen verwerfen?“ */
const SHOP_PARTS = { company: 'an den Firmendaten', rules: 'an den Verleihregeln', texts: 'an den Texten' };
/** ruhige Auswahl an Kategoriefarben (dieselben Töne wie die vorhandenen Kategorien) */
const SWATCHES = ['#2563eb', '#3b82f6', '#06b6d4', '#14b8a6', '#10b981', '#22c55e', '#84cc16', '#eab308', '#f59e0b', '#f97316', '#ef4444', '#ec4899', '#a855f7', '#8b5cf6', '#64748b'];

/** Rückfrage vor dem Verwerfen ungespeicherter Eingaben – gleicher Wortlaut wie in der Kundenmaske */
const discardAsk = (what) => ({ title: 'Änderungen verwerfen?', message: `Die Änderungen ${what} sind noch nicht gespeichert.`, ok: 'Verwerfen', danger: true });

/** Bereich meldet „ungespeicherte Eingaben“ an die Einstellungsseite; beim Verlassen des Bereichs wieder frei */
function useReportDirty(dirty, onDirty) {
  useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty]);
  useEffect(() => () => onDirty?.(false), [onDirty]);
}

export default function SettingsPage() {
  const { can } = useAuth();
  const confirm = useConfirm();
  const [params, setParams] = useSearchParams();
  const sections = SECTIONS.filter((s) => !s.role || can(s.role));
  const keys = sections.flatMap((s) => s.items.map(([k]) => k));
  const [tab, setTab] = useState(() => {
    const w = params.get('bereich');
    return w && keys.includes(w) ? w : can('manager') ? 'prices' : 'account';
  });
  // Preise und Ladeneinstellungen melden ungespeicherte Eingaben: Bereichswechsel fragt dann nach, Neuladen/Schließen ebenso
  const [dirty, setDirty] = useState(false);
  const current = sections.flatMap((s) => s.items).find(([k]) => k === tab);
  useEffect(() => {
    if (!dirty) return;
    const h = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);
  const go = async (k) => {
    if (k === tab) return;
    if (dirty && !(await confirm(discardAsk(SHOP_PARTS[tab] || 'an der Preisliste')))) return;
    setDirty(false);
    setTab(k);
  };
  // ?bereich=<Schlüssel> (Menü „System“, „Artikel & Lager › Kategorien“): Bereich öffnen – ohne Rolle der erste erlaubte
  const want = params.get('bereich');
  useEffect(() => {
    if (!want) return;
    setParams({}, { replace: true });
    go(keys.includes(want) ? want : keys[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [want]);
  return (
    <div className="page fill">
      {/* Kopf wie bei den Listen: Titel mit dem gewählten Bereich – keine eigene Überschrift-Zeile darunter */}
      <div className="toolbar">
        <span className="title">Einstellungen <span className="mono">· {current?.[1]}</span></span>
      </div>
      <div className="settings-layout">
        <nav className="settings-nav card scroll-fade" aria-label="Bereiche der Einstellungen">
          {sections.map((s) => (
            <div key={s.group} className="col">
              <div className="nav-group">{s.group}</div>
              {s.items.map(([k, label, desc]) => (
                <button type="button" key={k} className={tab === k ? 'active' : ''} aria-current={tab === k ? 'page' : undefined} onClick={() => go(k)}>
                  <b>{label}</b>
                  <span>{desc}</span>
                </button>
              ))}
            </div>
          ))}
        </nav>
        {/* eine deckende Glasfläche für den Inhalt (nichts liegt direkt auf dem Himmel); innen scrollt der Bereich */}
        <div className="settings-pane glass">
          <div className={`settings-main ${tab === 'audit' ? 'is-fill' : 'scroll-fade'}`}>
            {tab === 'account' && <Account />}
            {tab === 'station' && <Station />}
            {SHOP_PARTS[tab] && <Company key={tab} part={tab} onDirty={setDirty} />}
            {tab === 'prices' && <Prices onDirty={setDirty} />}
            {tab === 'categories' && <Categories />}
            {tab === 'users' && <Users />}
            {tab === 'backup' && <Backup />}
            {tab === 'audit' && <Audit />}
          </div>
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

/** Vergleichsstand der Firmendaten: Prozente gelesen („20“ = 20) – Tippen und Zurückändern gilt nicht als Änderung */
const companyKey = (x) => JSON.stringify({ ...x, tax_rate: parsePct(x.tax_rate), insurance_percent: parsePct(x.insurance_percent) });

/** Speichern nur bei Änderungen aktiv (F9), daneben „nicht gespeichert“ und Verwerfen (F12) – wie in der Kundenmaske */
function SaveActs({ dirty, bad, note, busy, onSave, onUndo }) {
  return (
    <>
      {bad ? <span className="foot-note warn">{bad}</span> : note || (dirty && <span className="foot-note">nicht gespeichert</span>)}
      {dirty && <button type="button" className="btn btn-ghost" onClick={onUndo}>Verwerfen <Kbd>F12</Kbd></button>}
      <Button variant="primary" icon={Save} loading={busy} disabled={!dirty || !!bad} onClick={onSave}>Speichern{dirty && !bad && <Kbd>F9</Kbd>}</Button>
    </>
  );
}

/** Ladeneinstellungen, ein Teil je Bereich: part = 'company' | 'rules' | 'texts' (gespeichert wird immer der ganze Satz) */
function Company({ part, onDirty }) {
  const toast = useToast();
  const { reloadSettings } = useAuth();
  const { data } = useApi('/settings');
  const [s, setS] = useState(null);
  const [base, setBase] = useState(null); // zuletzt geladener bzw. gespeicherter Stand
  const [busy, setBusy] = useState(false);
  useEffect(() => { setS(data); setBase(data); }, [data]);
  const dirty = !!s && !!base && companyKey(s) !== companyKey(base);
  useReportDirty(dirty, onDirty);
  const pctBad = !!s && (badPct(s.tax_rate) || badPct(s.insurance_percent));
  const save = async () => {
    if (pctBad) return toast.error('USt. und Bruchschutz nur 0–100 %');
    setBusy(true);
    try {
      const r = await api.put('/settings', { ...s, tax_rate: parsePct(s.tax_rate), insurance_percent: parsePct(s.insurance_percent) });
      setS(r);
      setBase(r);
      reloadSettings();
      toast('Gespeichert');
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  const undo = () => setS(base);
  useFKeys({
    F9: { label: 'Speichern', fn: save, disabled: !dirty || pctBad || busy },
    F12: { label: 'Änderungen verwerfen', fn: undo, disabled: !dirty }
  });
  if (!s) return <Spinner />;
  const f = (k, type) => ({ type, value: s[k] ?? '', onChange: (e) => setS({ ...s, [k]: type === 'number' ? Number(e.target.value) : e.target.value }) });
  // Prozente mit Komma („7,5“) als Text halten, erst beim Speichern lesen; außerhalb 0–100 oder unlesbar → Speichern gesperrt
  const pct = (k) => ({ value: s[k] ?? '', inputClassName: badPct(s[k]) ? 'bad' : '', 'aria-invalid': badPct(s[k]) || undefined, onChange: (v) => setS({ ...s, [k]: v }) });
  const acts = <SaveActs dirty={dirty} bad={pctBad && 'USt. und Bruchschutz nur 0–100 %'} busy={busy} onSave={save} onUndo={undo} />;
  if (part === 'rules') {
    return (
      <Card title="Verleihregeln" actions={acts}>
        <div className="form-grid rules">
          <Field label="USt.-Satz Miete"><PercentInput {...pct('tax_rate')} /></Field>
          <Field label="Rückgabe bis"><span className="unit-in"><Input {...f('return_hour', 'number')} /><i>Uhr</i></span></Field>
          <Field label="Kulanzzeit Rückgabe"><span className="unit-in"><Input {...f('grace_minutes', 'number')} /><i>Min.</i></span></Field>
          <Field label="Bruchschutz vom Mietpreis"><PercentInput {...pct('insurance_percent')} /></Field>
          <Field label="Laufkunde (Kundennummer)" span={2} hint="Knopf „Laufkunde“ an der Theke: Verleih ohne Kundendaten auf dieses Konto – leer = aus">
            <Input {...f('walkin_customer_no')} placeholder="K-…" aria-label="Laufkunde (Kundennummer)" />
          </Field>
        </div>
      </Card>
    );
  }
  if (part === 'texts') {
    return (
      <Card title="Texte auf Ausdrucken" actions={acts}>
        <Field label="Verleihbedingungen (erscheinen auf dem Verleihschein)">
          <textarea className="input" rows={10} {...f('contract_terms')} />
        </Field>
      </Card>
    );
  }
  return (
    <Card title="Firmendaten" actions={acts}>
      <div className="form-grid">
        <Field label="Firmenname"><Input {...f('company_name')} /></Field>
        <Field label="Adresse" span={2}><Input {...f('company_address')} /></Field>
        <Field label="Telefon"><Input {...f('company_phone')} /></Field>
        <Field label="E-Mail"><Input {...f('company_email')} /></Field>
        <Field label="UID-Nummer"><Input {...f('company_uid')} /></Field>
      </div>
    </Card>
  );
}

/* Preisstaffel: höchster belegter Tag und berechneter Preis für leere Tage – gleiche Regel wie der Server (pricing.js priceFor) */
const MAX_TIER_DAYS = 30;
const tierVal = (v) => (v === '' || v == null ? null : parseNum(v));
const lastTier = (list) => Math.max(0, ...list.flatMap((r) => Object.entries(r?.tiers || {}).filter(([, v]) => tierVal(v) != null).map(([k]) => Number(k) || 0)));
function calcTier(r, d) {
  const t = r?.tiers || {};
  const extra = tierVal(r?.extra_day) || 0;
  const ks = Object.keys(t).map(Number).filter((k) => k <= d && tierVal(t[k]) != null);
  if (!ks.length) return extra * d;
  const m = Math.max(...ks);
  return tierVal(t[m]) + (d - m) * extra;
}

/** Stand einer Preisliste wie vom Server geliefert (Kopf und Preise je Kategorie) */
const listState = (l) => ({
  meta: { name: l.name, valid_from: l.valid_from || '', valid_to: l.valid_to || '', is_default: l.is_default },
  rows: Object.fromEntries(l.prices.map((p) => [p.category_id, { tiers: { ...p.tiers }, extra_day: p.extra_day }]))
});
/**
 * Vergleichsstand für „geändert“ – so, wie der Server speichert: Zahlen mit Komma gelesen, leere Staffeltage weg,
 * Kategorien ohne Preis weg. Tippen und wieder Löschen gilt damit nicht als Änderung.
 */
function priceKey(m, r) {
  const cats = Object.entries(r || {})
    .map(([cid, x]) => [
      Number(cid),
      Object.entries(x?.tiers || {}).filter(([, v]) => tierVal(v) != null).map(([d, v]) => [Number(d), tierVal(v)]).sort((a, b) => a[0] - b[0]),
      tierVal(x?.extra_day) || 0
    ])
    .filter(([, t, e]) => t.length || e)
    .sort((a, b) => a[0] - b[0]);
  return JSON.stringify([m?.name || '', m?.valid_from || '', m?.valid_to || '', m?.is_default ? 1 : 0, cats]);
}

function Prices({ onDirty }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { data, reload } = useApi('/price-lists', null, ['prices']);
  const { data: cats } = useApi('/categories');
  const [sel, setSel] = useState(null);
  const [rows, setRows] = useState({});
  const [meta, setMeta] = useState({});
  const [newList, setNewList] = useState(null);
  const [busy, setBusy] = useState(false);
  // Staffeltage als Spalten: so viele, wie die Liste belegt hat (mind. eine Woche bei leerer Liste), weitere per „Staffeltag“
  const [cols, setCols] = useState(7);
  // „Gültig von/bis“ unlesbar → Speichern/Anlegen gesperrt (sonst gälte still das alte Datum)
  const [badDate, setBadDate] = useState({});
  const metaBad = !!(badDate.from || badDate.to);
  const newBad = !!(badDate.nfrom || badDate.nto);
  const bad = (k) => (b) => setBadDate((x) => ({ ...x, [k]: b }));

  /*
   * Liste übernehmen: beim ersten Laden, beim Wechsel der Liste, nach dem Speichern und beim Verwerfen. Lädt die Liste
   * live neu (Preise an einer anderen Kasse gespeichert), während hier Änderungen offen sind, bleiben die Eingaben
   * stehen – mit Hinweis. base = zuletzt übernommener Stand der gewählten Liste (Vergleich für „geändert“).
   */
  const [base, setBase] = useState(null); // { id, key }
  const [outdated, setOutdated] = useState(false);
  const dirty = !!base && base.id === sel && priceKey(meta, rows) !== base.key;
  useReportDirty(dirty, onDirty);
  const take = (l) => {
    const { meta: m, rows: r } = listState(l);
    setBase({ id: l.id, key: priceKey(m, r) });
    setOutdated(false);
    setSel(l.id);
    setMeta(m);
    setRows(r);
    setCols(lastTier(l.prices) || 7);
  };
  useEffect(() => {
    if (!data) return;
    const l = data.lists.find((x) => x.id === sel) || data.lists[0];
    if (!l) return;
    if (l.id === base?.id && dirty) {
      const { meta: m, rows: r } = listState(l);
      if (priceKey(m, r) !== base.key) setOutdated(true);
      return;
    }
    take(l);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, sel]);

  // Verwerfen: neuester Stand der gewählten Liste (auch wenn inzwischen an einer anderen Kasse geändert)
  const undo = () => {
    const l = data?.lists.find((x) => x.id === sel);
    if (l) take(l);
  };
  // Preise mit Komma („12,50“) als Zahl; leere Tage bleiben leer
  const num = (v) => (v === '' || v == null ? '' : parseNum(v));
  const save = async () => {
    if (metaBad) return toast.error(DATE_HINT);
    setBusy(true);
    try {
      await api.put(`/price-lists/${sel}`, {
        ...meta,
        valid_from: meta.valid_from || null,
        valid_to: meta.valid_to || null,
        prices: Object.entries(rows).map(([category_id, r]) => ({
          category_id: Number(category_id),
          ...r,
          tiers: Object.fromEntries(Object.entries(r.tiers || {}).map(([d, v]) => [d, num(v)])),
          extra_day: num(r.extra_day)
        }))
      });
      toast('Preisliste gespeichert');
      setBase({ id: sel, key: priceKey(meta, rows) }); // gilt als gespeichert; der neu geladene Stand wird übernommen
      reload();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };
  // Preisliste wechseln oder neu anlegen: offene Eingaben erst nach Rückfrage verwerfen
  const keepEdits = async () => dirty && !(await confirm(discardAsk('an der Preisliste')));
  const pickList = async (id) => {
    if (id === sel || (await keepEdits())) return;
    setSel(id);
  };
  // „Neue Preisliste“ steht nur ohne offene Änderungen im Kartenkopf (sonst dort Verwerfen/Speichern) – kopiert die gespeicherten Preise
  const openNew = () => setNewList({ name: '', valid_from: '', valid_to: '', copy_from: sel });
  const createList = async () => {
    if (newBad) return toast.error(DATE_HINT);
    try {
      const r = await api.post('/price-lists', newList);
      setNewList(null);
      await reload();
      setSel(r.id);
    } catch (e) {
      toast.error(e);
    }
  };
  useFKeys({
    F9: { label: 'Speichern', fn: save, disabled: !dirty || metaBad || busy },
    F12: { label: 'Änderungen verwerfen', fn: undo, disabled: !dirty }
  });

  if (!data || !cats) return <Spinner />;
  const setTier = (cid, d, v) => setRows({ ...rows, [cid]: { ...(rows[cid] || { tiers: {}, extra_day: 0 }), tiers: { ...(rows[cid]?.tiers || {}), [d]: v } } });
  const shownDays = Math.max(cols, lastTier(Object.values(rows))); // belegte Tage nie verstecken
  const addDay = () => {
    const n = shownDays + 1;
    setCols(n);
    // gleich im neuen Staffeltag der ersten Kategorie weitertippen
    setTimeout(() => document.querySelector(`.price-table tbody tr:first-child td.pc:nth-child(${n + 1}) input`)?.focus(), 0);
  };

  return (
    <div className="price-col">
      <div className="set-bar">
        <Tabs tabs={data.lists.map((l) => [l.id, <>{l.name} {l.id === data.active && <Badge color="green">aktiv</Badge>}</>])} value={sel} onChange={pickList} />
      </div>
      {/* alles in der Karte: Kopf mit Erklärung (grau = berechnet), „Neue Preisliste“ wie „Neue Kategorie“ im Kartenkopf.
          Während offener Änderungen stehen dort Verwerfen/Speichern – die neue Liste kopiert ohnehin nur Gespeichertes */}
      <Card
        title={<>Preisstaffel <span className="head-sub muted" title="Preis für die ganze Mietdauer; graue Felder: letzter Staffelpreis plus Folgetage">Gesamtpreise · grau = berechnet</span></>}
        actions={
          <>
            {!dirty && <Button variant="quiet" icon={Copy} title="Neue Preisliste als Kopie der gewählten anlegen" onClick={openNew}>Neue Preisliste</Button>}
            {shownDays < MAX_TIER_DAYS && <Button variant="quiet" icon={Plus} title={`Staffelpreis für ${shownDays + 1} Tage ergänzen`} onClick={addDay}>Staffeltag</Button>}
            <SaveActs dirty={dirty} bad={metaBad && DATE_HINT} busy={busy} onSave={save} onUndo={undo}
              note={outdated && <span className="foot-note warn" title="Inzwischen an einer anderen Kasse geändert – Speichern überschreibt diese Änderung">Anderswo geändert</span>} />
          </>
        }
        pad={false}
      >
        <div className="card-body form-grid g4 price-meta">
          <Field label="Name"><Input value={meta.name || ''} onChange={(e) => setMeta({ ...meta, name: e.target.value })} /></Field>
          <Field label="Gültig von" hint="leer = immer"><DateField value={meta.valid_from} onChange={(v) => setMeta({ ...meta, valid_from: v })} onBad={bad('from')} /></Field>
          <Field label="Gültig bis"><DateField value={meta.valid_to} onChange={(v) => setMeta({ ...meta, valid_to: v })} onBad={bad('to')} /></Field>
          <Field label="Standard" hint="Listen mit Datum haben Vorrang"><label className="check field-check"><input type="checkbox" checked={!!meta.is_default} onChange={(e) => setMeta({ ...meta, is_default: e.target.checked ? 1 : 0 })} /> Standard-Preisliste</label></Field>
        </div>
        {/* nur belegte Staffeltage; leere Felder zeigen grau den Preis, der dafür berechnet wird. Zu breit: Kategorie bleibt stehen, rechts ein Fade */}
        <div className="price-wrap scroll-fade-x">
          <table className="table price-table">
            <thead>
              <tr>
                <th>Kategorie</th>
                {[...Array(shownDays)].map((_, i) => <th key={i} className="num">{i + 1} T</th>)}
                <th className="num" title="Preis je weiterem Tag nach dem letzten Staffelpreis">Folgetag</th>
              </tr>
            </thead>
            <tbody>
              {cats.map((c) => (
                <tr key={c.id}>
                  <td><CategoryChip name={c.name} color={c.color} /></td>
                  {[...Array(shownDays)].map((_, i) => {
                    const v = rows[c.id]?.tiers?.[i + 1] ?? '';
                    const calc = v === '' ? calcTier(rows[c.id], i + 1) : 0;
                    return (
                      <td key={i} className="pc">
                        <Input inputMode="decimal" autoComplete="off" className={v === '' ? 'is-calc' : ''} placeholder={calc > 0 ? numText(round2(calc)) : '–'}
                          title={v === '' && calc > 0 ? 'berechnet aus dem letzten Staffelpreis plus Folgetage' : undefined}
                          aria-label={`${c.name}, ${i + 1} ${i ? 'Tage' : 'Tag'}`} value={numText(v)} onChange={(e) => setTier(c.id, i + 1, e.target.value)} />
                      </td>
                    );
                  })}
                  <td className="pc">
                    <Input inputMode="decimal" autoComplete="off" placeholder="–" aria-label={`${c.name}, je weiterem Tag`} value={numText(rows[c.id]?.extra_day ?? '')} onChange={(e) => setRows({ ...rows, [c.id]: { ...(rows[c.id] || { tiers: {} }), extra_day: e.target.value } })} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Modal open={!!newList} onClose={() => setNewList(null)} title="Neue Preisliste" width={560}
        footer={<><span className={`foot-note ${newBad ? 'warn' : ''}`}>{newBad ? DATE_HINT : 'Preise der gewählten Liste werden kopiert.'}</span><div className="grow" /><Button variant="ghost" onClick={() => setNewList(null)}>Abbrechen</Button><Button variant="primary" disabled={!newList?.name || newBad} onClick={createList}>Anlegen</Button></>}>
        {newList && (
          <form className="form-grid" onSubmit={(e) => { e.preventDefault(); if (newList.name && !newBad) createList(); }}>
            <button type="submit" hidden />
            <Field label="Name"><Input autoFocus value={newList.name} onChange={(e) => setNewList({ ...newList, name: e.target.value })} placeholder="z. B. Nebensaison" /></Field>
            <Field label="Gültig von"><DateField value={newList.valid_from} onChange={(v) => setNewList({ ...newList, valid_from: v })} onBad={bad('nfrom')} /></Field>
            <Field label="Gültig bis"><DateField value={newList.valid_to} onChange={(v) => setNewList({ ...newList, valid_to: v })} onBad={bad('nto')} /></Field>
          </form>
        )}
      </Modal>
    </div>
  );
}

function Categories() {
  const toast = useToast();
  const { data, reload } = useApi('/categories', null, ['categories']);
  const [edit, setEdit] = useState(null);
  if (!data) return <Spinner />;
  const save = async () => {
    try {
      // Kaution mit Komma („45,50“) als Zahl
      const body = { ...edit, deposit: parseNum(edit.deposit) };
      if (edit.id) await api.put(`/categories/${edit.id}`, body);
      else await api.post('/categories', body);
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
              <td>{c.active ? <span className="dash">–</span> : <Badge>inaktiv</Badge>}</td>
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
            <Field label="Kautionsvorschlag"><MoneyInput value={numText(edit.deposit ?? '')} ariaLabel="Kautionsvorschlag" onChange={(v) => set({ deposit: v })} /></Field>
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
              <td>{u.active ? <span className="dash">–</span> : <Badge>deaktiviert</Badge>}</td>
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
              <td className="ra-col"><button type="button" className="btn btn-sm ra show" title="Sicherungsdatei auf diesen PC speichern (ändert nichts an den Daten)" onClick={() => api.download(`/backups/${encodeURIComponent(f.name)}`)}><Download size={15} /> Herunterladen</button></td>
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
const AUDIT_ENTITY = { rental: 'Verleih', reservation: 'Reservierung', customer: 'Kunde', article: 'Artikel', user: 'Benutzer', price_list: 'Preisliste', settings: 'Einstellungen', service_order: 'Werkstatt' };
const AUDIT_KEY = {
  barcode: 'Barcode', from: 'von', to: 'nach', count: 'Anzahl', status: 'Status', file: 'Datei', article_id: 'Artikel-ID',
  discount_percent: 'Rabatt', insurance: 'Bruchschutz', late_fee: 'Verspätung', notes: 'Notiz', signature: 'Unterschrift', prices: 'Preise', persons: 'Personen', reason: 'Grund'
};
/** Wert lesbar: Zeitstempel als „06.12. 17:00“, Status deutsch, ja/nein, Listen nur als Anzahl */
function auditVal(k, v) {
  if (v == null || v === '') return '–';
  if (typeof v === 'boolean') return v ? 'ja' : 'nein';
  if (Array.isArray(v)) return `${v.length}× geändert`;
  if (typeof v === 'object') return 'geändert';
  if (k === 'discount_percent') return `${fmtPct(v)} %`;
  if (k === 'late_fee') return fmtMoney(v);
  if (['status', 'from', 'to'].includes(k) && STATUS[v]) return STATUS[v][0];
  const t = /^\d{4}-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(v));
  return t ? `${t[2]}.${t[1]}. ${t[3]}:${t[4]}` : String(v);
}
function auditDetails(raw) {
  if (!raw) return '';
  try {
    const d = JSON.parse(raw);
    if (Array.isArray(d)) return d.join(', ');
    if (d && typeof d === 'object') return Object.entries(d).map(([k, v]) => `${AUDIT_KEY[k] || k} ${auditVal(k, v)}`).join(' · ');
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
        {/* einzeilig: Bezug (z. B. „Vertrag 7“) und Details in einer Spalte, leere Teile fallen weg */}
        <table className="table lst-table">
          <thead><tr><th>Zeit</th><th>Benutzer</th><th>Aktion</th><th className="col-grow">Details</th></tr></thead>
          <tbody>
            {data.map((l) => {
              const ref = [AUDIT_ENTITY[l.entity] || l.entity, l.entity_id].filter(Boolean).join(' ');
              const det = [ref, auditDetails(l.details)].filter(Boolean).join(' · ');
              return (
                <tr key={l.id}>
                  <td className="nowrap">{listStamp(l.created_at, now)}</td>
                  <td className="nowrap">{l.user_name || '–'}</td>
                  <td className="nowrap" title={l.action}>{AUDIT_ACTION[l.action] || l.action}</td>
                  <td className="cl-flex"><span className="c2-main small" title={l.details || undefined}>{det}</span></td>
                </tr>
              );
            })}
            {!data.length && <tr className="empty-row"><td colSpan={4}>Noch keine Einträge</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
