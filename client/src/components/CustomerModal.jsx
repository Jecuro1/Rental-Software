import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { SKIER_TYPES } from '../lib/format.js';
import { Button, Input, Modal, Select, useToast } from './ui.jsx';

export const COUNTRIES = [['AT', 'Österreich'], ['DE', 'Deutschland'], ['CH', 'Schweiz'], ['IT', 'Italien'], ['NL', 'Niederlande'], ['BE', 'Belgien'], ['GB', 'Großbritannien'], ['FR', 'Frankreich'], ['DK', 'Dänemark'], ['SE', 'Schweden'], ['PL', 'Polen'], ['CZ', 'Tschechien'], ['US', 'USA'], ['XX', 'Sonstiges']];
export const LANGS = [['de', 'Deutsch'], ['en', 'Englisch'], ['nl', 'Niederländisch'], ['fr', 'Französisch'], ['it', 'Italienisch']];

export const EMPTY_CUSTOMER = { first_name: '', last_name: '', country: 'AT', language: 'de', discount_percent: 0 };

export function CustomerFields({ c, set, autoFocus = true }) {
  const f = (k) => ({ value: c[k] ?? '', onChange: (e) => set({ ...c, [k]: e.target.value }) });
  return (
    <div className="frm cust-frm">
      <div className="frm-sec">Stammdaten</div>
      <label>Vorname</label><Input autoFocus={autoFocus} {...f('first_name')} />
      <label>Nachname *</label><Input {...f('last_name')} />
      <label>Telefon</label><Input {...f('phone')} />
      <label>E-Mail</label><Input type="email" {...f('email')} />
      <label>Hotel / Unterkunft</label><Input {...f('hotel')} />
      <label>Geburtsdatum</label><Input type="date" {...f('birth_date')} />
      <label>Straße</label><Input {...f('street')} />
      <label>PLZ / Ort</label>
      <div className="row gap-s"><Input {...f('zip')} style={{ width: 70, flex: 'none' }} /><Input {...f('city')} /></div>
      <label>Land</label><Select options={COUNTRIES} {...f('country')} />
      <label>Sprache</label><Select options={LANGS} {...f('language')} />
      <label>Ausweis-Nr.</label><Input {...f('id_document')} />
      <label>Firma</label><Input {...f('company')} />
      <label>Stammrabatt %</label><Input type="number" min="0" max="100" {...f('discount_percent')} />
      <span />
      <div className="row gap">
        <label className="check"><input type="checkbox" checked={!!c.gdpr_consent} onChange={(e) => set({ ...c, gdpr_consent: e.target.checked ? 1 : 0 })} /> DSGVO-Einwilligung</label>
        <label className="check"><input type="checkbox" checked={!!c.blocked} onChange={(e) => set({ ...c, blocked: e.target.checked ? 1 : 0 })} /> <span className="red">gesperrt</span></label>
      </div>
      <div className="frm-sec">Körperdaten (Bindungseinstellung)</div>
      <label>Größe cm</label><Input type="number" {...f('height_cm')} />
      <label>Gewicht kg</label><Input type="number" {...f('weight_kg')} />
      <label>Schuhgröße EU</label><Input type="number" step="0.5" {...f('shoe_size')} />
      <label>Sohlenlänge mm</label><Input type="number" {...f('sole_length_mm')} />
      <label>Fahrkönnen</label><Select placeholder="–" options={SKIER_TYPES} {...f('skier_type')} />
      <span /><span />
      <label>Notizen</label><textarea className="input span3" rows={2} {...f('notes')} />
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
