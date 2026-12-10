/**
 * Dialoge der Menüleiste (MENUE-SPEC §10): „Beleg drucken …“ (B1, Datei), „Z-Wert-Rechner“ (B12, Kunden › Bindung) und
 * „Über AlpinRent“ (B14, Hilfe). Alle ohne Serveränderung – nur vorhandene Endpunkte.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Printer, Copy, Receipt, ReceiptText, Gauge, Info, History } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi, useDebounced } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { useLiveStatus } from '../lib/live.jsx';
import { fmtMoney, fmtDin, customerName, parseNum, ROLE_LABEL, SKIER_TYPES } from '../lib/format.js';
import { DEFAULT_SKIER_TYPE } from '../lib/din.js';
import { getProfile, ROLES } from '../lib/station.js';
import { listStamp } from './ListKit.jsx';
import { useNow } from '../lib/when.js';
import { Modal, Field, Input, Select, Button, SearchBox, Spinner, EmptyState, useToast } from './ui.jsx';
import { openPrint } from '../pages/RentalDetail.jsx';
import pkg from '../../package.json';

const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/* ---------------- B1 Beleg drucken (Verleih wählen) ---------------- */

/** Ausdrucke je Verleih: Text, Symbol, Anhang an /print/contract/<id> */
const REPRINTS = [
  ['Duplikat', Copy, '?copy=1'],
  ['Verleihschein', Printer, ''],
  ['Rechnung A4', Receipt, '?doc=rechnung&nurBelege=1'],
  ['Rechnung Bon', ReceiptText, '?doc=rechnung&nurBelege=1&format=bon']
];

/** Liste der letzten Verleihe (7 Tage, neueste zuerst; mit Suchbegriff alle Treffer) – Enter druckt das Duplikat der gewählten Zeile */
export function ReprintDialog({ open, onClose }) {
  const now = useNow();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const from = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() - 7);
    return isoDay(d);
  }, []);
  const { data, loading } = useApi(open ? '/rentals' : null, dq ? { q: dq, limit: 200 } : { from, limit: 200 }, ['rentals']);
  const rows = useMemo(() => [...(data || [])].sort((a, b) => b.id - a.id).slice(0, 30), [data]);
  const [sel, setSel] = useState(0);
  const listRef = useRef(null);
  useEffect(() => {
    if (open) {
      setQ('');
      setSel(0);
    }
  }, [open]);
  useEffect(() => setSel(0), [dq]);
  const print = (r, suffix) => {
    if (!r) return;
    onClose();
    openPrint(`/print/contract/${r.id}${suffix}`);
  };
  const onKey = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setSel((i) => Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      print(rows[sel], '?copy=1');
    }
  };
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [sel]);
  return (
    <Modal open={open} onClose={onClose} title="Beleg drucken" icon={<History size={18} />} width={860}
      footer={<><span className="foot-note">↑ ↓ wählen · Enter druckt das Duplikat</span><div className="grow" /><Button variant="ghost" onClick={onClose}>Schließen</Button></>}>
      <div className="rp-dlg">
        <SearchBox value={q} onChange={setQ} placeholder="Verleih-Nr. oder Name …" autoFocus onKeyDown={onKey} />
        <div className="rp-list" role="listbox" aria-label="Letzte Verleihe" ref={listRef}>
          {!data && loading ? <Spinner /> : null}
          {data && !rows.length ? <EmptyState compact icon={History} title={dq ? 'Kein Verleih gefunden' : 'Keine Verleihe in den letzten 7 Tagen'}>{dq ? 'Suche anpassen' : 'Mit der Suche ältere finden'}</EmptyState> : null}
          {rows.map((r, i) => (
            <div key={r.id} role="option" aria-selected={i === sel} className={`rp-row ${i === sel ? 'sel' : ''}`} onClick={() => setSel(i)} onDoubleClick={() => print(r, '?copy=1')}>
              <div className="rp-t">
                <b>{r.contract_no}</b> <span>{customerName(r)}</span>
                <span className="rp-sub">{listStamp(r.start_at, now)} · {fmtMoney(r.total)}{r.status === 'cancelled' ? ' · storniert' : ''}</span>
              </div>
              <div className="rp-acts">
                {REPRINTS.map(([label, Icon, sfx]) => (
                  <button key={label} type="button" className="btn btn-sm" title={`${label} ${r.contract_no} drucken`} aria-label={`${label} ${r.contract_no}`} onClick={(e) => { e.stopPropagation(); print(r, sfx); }}>
                    <Icon size={15} /> {label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}

/* ---------------- B12 Z-Wert-Rechner ---------------- */

const num = (v) => (String(v ?? '').trim() === '' ? null : parseNum(v));
const pickFields = (p) => ({
  weight_kg: p?.weight_kg ?? '',
  height_cm: p?.height_cm ?? '',
  birth_year: p?.birth_year ?? '',
  skier_type: p?.skier_type || DEFAULT_SKIER_TYPE,
  sole_length_mm: p?.sole_length_mm ?? ''
});

/**
 * Rechnet über den Server (POST /din, dieselbe Tabelle wie beim Speichern). person: Maße der gewählten Person der Theke
 * (vorbelegt); onApply(fields, din): nur auf der Theke mit Person – übernimmt Maße und Z-Wert in die Person.
 */
export function ZwertDialog({ open, onClose, person, onApply }) {
  const toast = useToast();
  const [f, setF] = useState(pickFields(null));
  const [res, setRes] = useState(null);
  useEffect(() => {
    if (open) {
      setF(pickFields(person));
      setRes(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const ready = num(f.weight_kg) > 0 && num(f.sole_length_mm) > 0;
  // bei jeder Änderung neu rechnen (kurz verzögert), nur mit Gewicht und Sohle
  const key = JSON.stringify(f);
  const dkey = useDebounced(key, 250);
  useEffect(() => {
    if (!open) return;
    if (!ready) return setRes(null);
    let live = true;
    const age = num(f.birth_year) ? new Date().getFullYear() - num(f.birth_year) : null;
    api.post('/din', { weight_kg: num(f.weight_kg), height_cm: num(f.height_cm), age, skier_type: f.skier_type, sole_length_mm: num(f.sole_length_mm) })
      .then((r) => live && setRes(r))
      .catch((e) => live && toast.error(e));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dkey, open]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open={open} onClose={onClose} title="Z-Wert-Rechner" icon={<Gauge size={18} />} width={600}
      footer={
        <>
          <span className="foot-note">Vorschlag nach ISO 11088 – Einstellung immer am Prüfgerät kontrollieren.</span>
          <div className="grow" />
          <Button variant="ghost" onClick={onClose}>Schließen</Button>
          {onApply && <Button variant="primary" disabled={!res || res.din == null} onClick={() => { onApply(f, res); onClose(); }}>Für {person?.name || 'Person'} übernehmen</Button>}
        </>
      }>
      <div className="zw-dlg">
        <form className="form-grid g2" onSubmit={(e) => e.preventDefault()}>
          <Field label="Gewicht"><span className="unit-in"><Input autoFocus inputMode="decimal" aria-label="Gewicht" value={f.weight_kg} onChange={set('weight_kg')} /><i>kg</i></span></Field>
          <Field label="Größe"><span className="unit-in"><Input inputMode="numeric" aria-label="Größe" value={f.height_cm} onChange={set('height_cm')} /><i>cm</i></span></Field>
          <Field label="Jahrgang"><Input inputMode="numeric" aria-label="Jahrgang" placeholder="z. B. 1985" value={f.birth_year} onChange={set('birth_year')} /></Field>
          <Field label="Sohlenlänge"><span className="unit-in"><Input inputMode="numeric" aria-label="Sohlenlänge" value={f.sole_length_mm} onChange={set('sole_length_mm')} /><i>mm</i></span></Field>
          <Field label="Fahrkönnen" span={2}><Select aria-label="Fahrkönnen" value={f.skier_type} onChange={set('skier_type')} options={SKIER_TYPES} /></Field>
        </form>
        <div className="zw-res" aria-live="polite">
          <span className="zw-l">Z-Wert</span>
          <b className="zw-v" data-empty={!res || res.din == null || undefined}>{res && res.din != null ? fmtDin(res.din) : '–'}</b>
          <span className="zw-c">{res?.code ? `Code ${res.code}` : ready ? (res?.error || '') : 'Gewicht und Sohlenlänge eingeben'}</span>
        </div>
      </div>
    </Modal>
  );
}

/* ---------------- B14 Über AlpinRent ---------------- */

export function AboutDialog({ open, onClose }) {
  const now = useNow();
  const { user, can, settings } = useAuth();
  const { connected, online } = useLiveStatus();
  const { data: backups } = useApi(open && can('admin') ? '/backups' : null);
  const station = (typeof localStorage !== 'undefined' && localStorage.getItem('alpinrent.station')) || 'Arbeitsplatz';
  const role = Object.fromEntries(ROLES)[getProfile().role];
  const last = backups?.files?.[0];
  const rows = [
    ['Version', pkg.version],
    ['Server', connected ? `verbunden · ${online.length} ${online.length === 1 ? 'Platz' : 'Plätze'} online` : 'getrennt – verbinde …'],
    ['Arbeitsplatz', `${station} · ${role}`],
    ['Angemeldet', `${user?.display_name} · ${ROLE_LABEL[user?.role] || ''}`],
    ['Firma', settings?.company_name || '–'],
    ...(can('admin') ? [['Letzte Datensicherung', backups ? (last ? listStamp(last.created_at, now) : 'noch keine') : '…']] : [])
  ];
  return (
    <Modal open={open} onClose={onClose} title="Über AlpinRent" icon={<Info size={18} />} width={520}
      footer={<><div className="grow" /><Button variant="primary" onClick={onClose}>Schließen</Button></>}>
      <p className="ab-lead">Verleih-Programm für Ski, Snowboard, Schuhe, Helme und Bikes – läuft lokal im Laden, ohne Cloud.</p>
      <dl className="ab-list">
        {rows.map(([k, v]) => (
          <div key={k}><dt>{k}</dt><dd className={k === 'Server' ? (connected ? 'ok' : 'warn') : undefined}>{v}</dd></div>
        ))}
      </dl>
    </Modal>
  );
}
