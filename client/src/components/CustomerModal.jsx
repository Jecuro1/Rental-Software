import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { SKIER_TYPES } from '../lib/format.js';
import { Button, Field, Input, Modal, Select, useToast } from './ui.jsx';

export const COUNTRIES = [['AT', 'Österreich'], ['DE', 'Deutschland'], ['CH', 'Schweiz'], ['IT', 'Italien'], ['NL', 'Niederlande'], ['BE', 'Belgien'], ['GB', 'Großbritannien'], ['FR', 'Frankreich'], ['DK', 'Dänemark'], ['SE', 'Schweden'], ['PL', 'Polen'], ['CZ', 'Tschechien'], ['US', 'USA'], ['XX', 'Sonstiges']];
export const LANGS = [['de', 'Deutsch'], ['en', 'Englisch'], ['nl', 'Niederländisch'], ['fr', 'Französisch'], ['it', 'Italienisch']];

export const EMPTY_CUSTOMER = { first_name: '', last_name: '', country: 'AT', language: 'de', discount_percent: 0 };

export function CustomerFields({ c, set, autoFocus = true }) {
  const f = (k) => ({ value: c[k] ?? '', onChange: (e) => set({ ...c, [k]: e.target.value }) });
  return (
    <div className="cust-frm">
      <div className="frm-sec">Stammdaten</div>
      <div className="cf-grid">
        <Field label="Vorname"><Input autoFocus={autoFocus} {...f('first_name')} /></Field>
        <Field label="Nachname *"><Input {...f('last_name')} /></Field>
        <Field label="Telefon"><Input {...f('phone')} /></Field>
        <Field label="E-Mail"><Input type="email" {...f('email')} /></Field>
        <Field label="Hotel / Unterkunft"><Input {...f('hotel')} /></Field>
        <Field label="Geburtsdatum"><Input type="date" {...f('birth_date')} /></Field>
        <Field label="Straße"><Input {...f('street')} /></Field>
        <Field label="PLZ / Ort">
          <div className="row gap-s"><Input {...f('zip')} style={{ width: 68, flex: 'none' }} /><Input {...f('city')} /></div>
        </Field>
        <Field label="Land"><Select options={COUNTRIES} {...f('country')} /></Field>
        <Field label="Sprache"><Select options={LANGS} {...f('language')} /></Field>
        <Field label="Ausweis-Nr."><Input {...f('id_document')} /></Field>
        <Field label="Firma"><Input {...f('company')} /></Field>
        <Field label="Stammrabatt %"><Input type="number" min="0" max="100" {...f('discount_percent')} /></Field>
        <div className="cf-checks">
          <label className="check"><input type="checkbox" checked={!!c.gdpr_consent} onChange={(e) => set({ ...c, gdpr_consent: e.target.checked ? 1 : 0 })} /> DSGVO-Einwilligung</label>
          <label className={`check check-danger ${c.blocked ? 'on' : ''}`}><input type="checkbox" checked={!!c.blocked} onChange={(e) => set({ ...c, blocked: e.target.checked ? 1 : 0 })} /> <span>gesperrt</span></label>
        </div>
      </div>
      <div className="frm-sec">Körperdaten (Bindungseinstellung)</div>
      <div className="cf-grid">
        <Field label="Größe cm"><Input type="number" {...f('height_cm')} /></Field>
        <Field label="Gewicht kg"><Input type="number" {...f('weight_kg')} /></Field>
        <Field label="Schuhgröße EU"><Input type="number" step="0.5" {...f('shoe_size')} /></Field>
        <Field label="Sohlenlänge mm"><Input type="number" {...f('sole_length_mm')} /></Field>
        <Field label="Fahrkönnen" className="cf-skill"><Select placeholder="–" options={SKIER_TYPES} {...f('skier_type')} /></Field>
        <Field label="Notizen" className="cf-notes"><textarea className="input" rows={1} {...f('notes')} /></Field>
      </div>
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
      width={760}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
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
