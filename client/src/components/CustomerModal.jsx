import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { SKIER_TYPES, fmtDin } from '../lib/format.js';
import { calculateDin, ageFrom } from '../lib/din.js';
import { Button, Field, Input, Modal, Select, useToast } from './ui.jsx';
import { DateField } from './ListKit.jsx';

export const COUNTRIES = [['AT', 'Österreich'], ['DE', 'Deutschland'], ['CH', 'Schweiz'], ['IT', 'Italien'], ['NL', 'Niederlande'], ['BE', 'Belgien'], ['GB', 'Großbritannien'], ['FR', 'Frankreich'], ['DK', 'Dänemark'], ['SE', 'Schweden'], ['PL', 'Polen'], ['CZ', 'Tschechien'], ['US', 'USA'], ['XX', 'Sonstiges']];
export const LANGS = [['de', 'Deutsch'], ['en', 'Englisch'], ['nl', 'Niederländisch'], ['fr', 'Französisch'], ['it', 'Italienisch']];

export const EMPTY_CUSTOMER = { first_name: '', last_name: '', country: 'AT', language: 'de', discount_percent: 0 };

/** Fahrkönnen kurz (I-, I, II, III) mit Langtext als Tooltip */
const TYPES = SKIER_TYPES.map(([v, l]) => [v, l.split(' ')[1], l]);

/** Feld mit Einheit rechts im Feld (cm, kg, EU, mm, %) */
const Unit = ({ u, ...p }) => (
  <span className="unit-in"><Input type="number" {...p} /><i>{u}</i></span>
);

/**
 * Kundenformular. part: 'all' (Dialog: beide Abschnitte), 'base' (Stammdaten) oder 'body' (Körperdaten).
 * Stammdaten in 5 Zeilen, E-Mail und Hotel über zwei Spalten (nichts wird abgeschnitten).
 */
export function CustomerFields({ c, set, autoFocus = true, part = 'all' }) {
  const f = (k) => ({ value: c[k] ?? '', onChange: (e) => set({ ...c, [k]: e.target.value }) });
  const type = c.skier_type == null ? '' : String(c.skier_type);
  const onTypeKey = (e) => {
    const i = TYPES.findIndex(([v]) => v === type);
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = TYPES[Math.max(0, Math.min(TYPES.length - 1, (i < 0 ? 0 : i + step)))];
    set({ ...c, skier_type: next[0] });
    e.currentTarget.querySelector(`[data-v="${next[0]}"]`)?.focus();
  };
  const din = c.weight_kg && c.sole_length_mm
    ? calculateDin({ weightKg: Number(c.weight_kg), heightCm: Number(c.height_cm) || null, age: ageFrom(c.birth_date), skierType: type || '1', soleLengthMm: Number(c.sole_length_mm) })
    : null;

  const base = (
    <div className="cf-grid">
      <Field label="Vorname"><Input autoFocus={autoFocus} {...f('first_name')} /></Field>
      <Field label="Nachname *"><Input {...f('last_name')} /></Field>
      <Field label="Telefon"><Input type="tel" {...f('phone')} /></Field>
      <Field label="Geburtsdatum"><DateField value={c.birth_date || ''} onChange={(v) => set({ ...c, birth_date: v })} /></Field>
      <Field label="E-Mail" className="cf-2"><Input type="email" {...f('email')} /></Field>
      <Field label="Hotel / Unterkunft" className="cf-2"><Input {...f('hotel')} /></Field>
      <Field label="Straße" className="cf-2"><Input {...f('street')} /></Field>
      <Field label="PLZ / Ort" className="cf-2">
        <div className="cf-zip"><Input aria-label="PLZ" {...f('zip')} /><Input aria-label="Ort" {...f('city')} /></div>
      </Field>
      <Field label="Land"><Select options={COUNTRIES} {...f('country')} /></Field>
      <Field label="Sprache"><Select options={LANGS} {...f('language')} /></Field>
      <Field label="Ausweis-Nr."><Input {...f('id_document')} /></Field>
      <Field label="Firma"><Input {...f('company')} /></Field>
      <Field label="Stammrabatt"><Unit u="%" min="0" max="100" {...f('discount_percent')} /></Field>
      <Field label="Notizen" className="cf-2"><textarea className="input" rows={1} placeholder="z. B. Hinweis für die Theke" {...f('notes')} /></Field>
      <div className="cf-checks">
        <label className="check"><input type="checkbox" checked={!!c.gdpr_consent} onChange={(e) => set({ ...c, gdpr_consent: e.target.checked ? 1 : 0 })} /> DSGVO-Einwilligung</label>
        <label className={`check check-danger ${c.blocked ? 'on' : ''}`}><input type="checkbox" checked={!!c.blocked} onChange={(e) => set({ ...c, blocked: e.target.checked ? 1 : 0 })} /> <span>gesperrt</span></label>
      </div>
    </div>
  );

  const body = (
    <div className="cf-body">
      <Field label="Größe"><Unit u="cm" {...f('height_cm')} /></Field>
      <Field label="Gewicht"><Unit u="kg" {...f('weight_kg')} /></Field>
      <Field label="Schuhgröße"><Unit u="EU" step="0.5" {...f('shoe_size')} /></Field>
      <Field label="Sohlenlänge"><Unit u="mm" {...f('sole_length_mm')} /></Field>
      <div className="field">
        <span className="field-label">Fahrkönnen</span>
        <div className="seg-type" role="radiogroup" aria-label="Fahrkönnen" onKeyDown={onTypeKey}>
          {TYPES.map(([v, l, t]) => (
            <button key={v} type="button" role="radio" data-v={v} aria-checked={type === v} tabIndex={type === v || (!type && v === '1') ? 0 : -1}
              className={type === v ? 'active' : ''} title={t} onClick={() => set({ ...c, skier_type: type === v ? '' : v })}>{l}</button>
          ))}
        </div>
      </div>
      <div className="field cf-z" title={din ? `Code ${din.code} – Vorschlag nach ISO 11088, vom Techniker prüfen` : 'Gewicht und Sohlenlänge eingeben'}>
        <span className="field-label">Z-Wert</span>
        <b className={din?.din == null ? 'none' : ''}>{din?.din == null ? '–' : fmtDin(din.din)}</b>
      </div>
    </div>
  );

  return (
    <div className="cust-frm">
      {part === 'all' && <div className="frm-sec">Stammdaten</div>}
      {part !== 'body' && base}
      {part === 'all' && <div className="frm-sec">Körperdaten <span>für die Bindungseinstellung</span></div>}
      {part !== 'base' && body}
    </div>
  );
}

export default function CustomerModal({ open, customer, onClose, onSaved }) {
  const toast = useToast();
  const [c, setC] = useState(EMPTY_CUSTOMER);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setC(customer || EMPTY_CUSTOMER);
  }, [open, customer]);

  const save = async () => {
    if (!c.last_name) return toast.error('Nachname fehlt');
    setBusy(true);
    try {
      const saved = c.id ? await api.put(`/customers/${c.id}`, c) : await api.post('/customers', c);
      toast(c.id ? 'Kunde gespeichert' : `Kunde ${saved.customer_no} angelegt`);
      onSaved?.(saved);
      onClose();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={c.id ? `Kunde bearbeiten · ${c.customer_no}` : 'Neuer Kunde'}
      width={800}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" loading={busy} onClick={save}>Speichern</Button>
        </>
      }
    >
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <CustomerFields c={c} set={setC} />
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
