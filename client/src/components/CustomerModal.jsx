import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { SKIER_TYPES, fmtDin, numOrEmpty, numText, parsePct, badPct } from '../lib/format.js';
import { calculateDin, ageFrom, oddMeasures, DEFAULT_SKIER_TYPE } from '../lib/din.js';
import { Button, Field, Input, Kbd, Modal, Select, useToast, PercentInput } from './ui.jsx';
import { DateField, DATE_HINT } from './ListKit.jsx';
import { isSaveKey } from '../lib/fkeys.jsx';

export const COUNTRIES = [['AT', 'Österreich'], ['DE', 'Deutschland'], ['CH', 'Schweiz'], ['IT', 'Italien'], ['NL', 'Niederlande'], ['BE', 'Belgien'], ['GB', 'Großbritannien'], ['FR', 'Frankreich'], ['DK', 'Dänemark'], ['SE', 'Schweden'], ['PL', 'Polen'], ['CZ', 'Tschechien'], ['US', 'USA'], ['XX', 'Sonstiges']];
export const LANGS = [['de', 'Deutsch'], ['en', 'Englisch'], ['nl', 'Niederländisch'], ['fr', 'Französisch'], ['it', 'Italienisch']];

export const EMPTY_CUSTOMER = { first_name: '', last_name: '', country: 'AT', language: 'de', discount_percent: 0 };

/** Fahrkönnen kurz (I-, I, II, III) mit Langtext als Tooltip */
const TYPES = SKIER_TYPES.map(([v, l]) => [v, l.split(' ')[1], l]);

/**
 * Feld mit Einheit rechts im Feld (cm, kg, EU, mm; Prozent: PercentInput).
 * dec: Nachkommastellen mit Komma (Gewicht, Schuh) – Textfeld, weil type="number" je nach Browsersprache das Komma verschluckt.
 */
const Unit = ({ u, dec, value, odd, ...p }) => {
  // odd: unplausibler Wert (z. B. 8,4 kg) – gelb umrandet, Speichern bleibt möglich
  const m = odd ? { className: 'bad', 'aria-invalid': true, title: `${odd} – ungewöhnlich, bitte prüfen` } : {};
  return <span className="unit-in">{dec ? <Input inputMode="decimal" autoComplete="off" value={numText(value)} {...m} {...p} /> : <Input type="number" value={value} {...m} {...p} />}<i>{u}</i></span>;
};

/** zum Speichern: Maße und Stammrabatt mit Komma („72,5“, „7,5“) als Zahl; leerer Rabatt = 0 */
export const customerBody = (c) => ({ ...c, weight_kg: numOrEmpty(c.weight_kg), shoe_size: numOrEmpty(c.shoe_size), discount_percent: parsePct(c.discount_percent) });
/** Stammrabatt außerhalb 0–100 % oder unlesbar → Hinweistext (der Rabatt geht als Vorgabe in jeden Verleih des Kunden), sonst '' */
export const discountProblem = (v) => (badPct(v) ? 'Stammrabatt nur 0–100 %' : '');

/**
 * Kundenformular. part: 'all' (Dialog: beide Abschnitte), 'base' (Stammdaten) oder 'body' (Körperdaten).
 * Stammdaten in 5 Zeilen, E-Mail und Hotel über zwei Spalten (nichts wird abgeschnitten).
 * onBadDate(true|false): Geburtsdatum gerade unlesbar – die Maske sperrt dann Speichern.
 */
export function CustomerFields({ c, set, autoFocus = true, part = 'all', onBadDate }) {
  const f = (k) => ({ value: c[k] ?? '', onChange: (e) => set({ ...c, [k]: e.target.value }) });
  const type = c.skier_type == null ? '' : String(c.skier_type);
  const onTypeKey = (e) => {
    // Enter speichert wie in jedem anderen Feld (sonst löste Enter einen Klick auf den gewählten Knopf aus)
    if (e.key === 'Enter') {
      e.preventDefault();
      e.currentTarget.closest('form')?.requestSubmit();
      return;
    }
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    // vom fokussierten Knopf aus zählen: ohne Wahl ist „I“ fokussiert (nicht I-), Pfeil rechts ergibt also II
    const from = e.target.closest?.('[data-v]')?.dataset.v ?? (type || DEFAULT_SKIER_TYPE);
    const i = Math.max(0, TYPES.findIndex(([v]) => v === from));
    const next = TYPES[Math.max(0, Math.min(TYPES.length - 1, i + step))];
    set({ ...c, skier_type: next[0] });
    e.currentTarget.querySelector(`[data-v="${next[0]}"]`)?.focus();
  };
  const din = numOrEmpty(c.weight_kg) && c.sole_length_mm
    ? calculateDin({ weightKg: numOrEmpty(c.weight_kg), heightCm: Number(c.height_cm) || null, age: ageFrom(c.birth_date), skierType: type || DEFAULT_SKIER_TYPE, soleLengthMm: Number(c.sole_length_mm) })
    : null;
  // unplausible Maße (8,4 kg, Sohle 2450 mm): Felder gelb, statt Z-Vorschlag „prüfen“ – gleiche Grenzen wie im Verleih
  const odd = oddMeasures({ birthYear: c.birth_date ? Number(String(c.birth_date).slice(0, 4)) : '', heightCm: c.height_cm, weightKg: numOrEmpty(c.weight_kg), soleLengthMm: c.sole_length_mm });
  const oddOf = (k) => odd.find((o) => o.field === k)?.text;

  const base = (
    <div className="cf-grid">
      <Field label="Vorname"><Input autoFocus={autoFocus} {...f('first_name')} /></Field>
      <Field label="Nachname *"><Input {...f('last_name')} /></Field>
      <Field label="Telefon"><Input type="tel" {...f('phone')} /></Field>
      <Field label="Geburtsdatum"><DateField value={c.birth_date || ''} onChange={(v) => set({ ...c, birth_date: v })} onBad={onBadDate} /></Field>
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
      <Field label="Stammrabatt"><PercentInput value={c.discount_percent ?? ''} inputClassName={badPct(c.discount_percent) ? 'bad' : ''} aria-invalid={badPct(c.discount_percent) || undefined} onChange={(v) => set({ ...c, discount_percent: v })} /></Field>
      <Field label="Notizen" className="cf-2"><textarea className="input" rows={1} placeholder="z. B. Hinweis für das Personal" {...f('notes')} /></Field>
      <div className="cf-checks">
        <label className="check"><input type="checkbox" checked={!!c.gdpr_consent} onChange={(e) => set({ ...c, gdpr_consent: e.target.checked ? 1 : 0 })} /> DSGVO-Einwilligung</label>
        <label className={`check check-danger ${c.blocked ? 'on' : ''}`}><input type="checkbox" checked={!!c.blocked} onChange={(e) => set({ ...c, blocked: e.target.checked ? 1 : 0 })} /> <span>gesperrt</span></label>
      </div>
    </div>
  );

  const body = (
    <div className="cf-body">
      <Field label="Größe"><Unit u="cm" odd={oddOf('height_cm')} {...f('height_cm')} /></Field>
      <Field label="Gewicht"><Unit u="kg" dec odd={oddOf('weight_kg')} {...f('weight_kg')} /></Field>
      <Field label="Schuhgröße"><Unit u="EU" dec {...f('shoe_size')} /></Field>
      <Field label="Sohlenlänge"><Unit u="mm" odd={oddOf('sole_length_mm')} {...f('sole_length_mm')} /></Field>
      <div className="field">
        <span className="field-label">Fahrkönnen</span>
        <div className="seg-type" role="radiogroup" aria-label="Fahrkönnen" onKeyDown={onTypeKey}>
          {/* kein Fahrkönnen gewählt: Typ I ist angenommen (gleicher Z-Wert wie im Verleih) – nur umrandet, nicht gefüllt */}
          {TYPES.map(([v, l, t]) => (
            <button key={v} type="button" role="radio" data-v={v} aria-checked={type === v} tabIndex={type === v || (!type && v === DEFAULT_SKIER_TYPE) ? 0 : -1}
              className={type === v ? 'active' : !type && v === DEFAULT_SKIER_TYPE ? 'assumed' : ''} title={!type && v === DEFAULT_SKIER_TYPE ? `${t} – angenommen, bitte fragen` : t}
              /* abwählen nur per Mausklick auf die gewählte Stufe – Enter/Leertaste (detail 0) heben die Wahl nie auf */
              onClick={(e) => set({ ...c, skier_type: type === v && e.detail > 0 ? '' : v })}>{l}</button>
          ))}
        </div>
      </div>
      <div className="field cf-z" title={din && odd.length ? `Maße prüfen: ${odd.map((o) => o.text).join(', ')} – damit wäre der Z-Wert falsch` : din ? `Code ${din.code} – Vorschlag nach ISO 11088, vom Techniker prüfen${type ? '' : ' · Fahrkönnen Typ I angenommen'}` : 'Gewicht und Sohlenlänge eingeben'}>
        <span className="field-label">Z-Wert</span>
        <b className={din?.din == null ? 'none' : odd.length ? 'odd' : ''}>{din?.din == null ? '–' : odd.length ? 'prüfen' : fmtDin(din.din)}</b>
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
  const [badDate, setBadDate] = useState(false);
  useEffect(() => {
    if (open) setC(customer || EMPTY_CUSTOMER);
    setBadDate(false);
  }, [open, customer]);

  // F9 und Strg+S speichern auch im Dialog (die Masken-Tasten ruhen bei offenem Dialog, lib/fkeys.jsx – dort ist die Taste
  // schon preventDefault) – immer mit dem neuesten Stand; nicht, wenn darüber noch ein Dialog liegt
  const saveRef = useRef(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      const f9 = e.key === 'F9' && !e.ctrlKey && !e.altKey && !e.metaKey;
      if (!(f9 || isSaveKey(e))) return;
      e.preventDefault();
      if (e.repeat || document.querySelectorAll('.modal-backdrop').length > 1) return;
      saveRef.current?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const save = async () => {
    if (busy) return;
    if (badDate) return toast.error(DATE_HINT);
    if (!c.last_name) return toast.error('Nachname fehlt');
    if (discountProblem(c.discount_percent)) return toast.error(discountProblem(c.discount_percent));
    setBusy(true);
    try {
      const saved = c.id ? await api.put(`/customers/${c.id}`, customerBody(c)) : await api.post('/customers', customerBody(c));
      toast(c.id ? 'Kunde gespeichert' : `Kunde ${saved.customer_no} angelegt`);
      onSaved?.(saved);
      onClose();
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(false);
    }
  };

  saveRef.current = save;
  const badDisc = discountProblem(c.discount_percent);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={c.id ? `Kunde bearbeiten · ${c.customer_no}` : 'Neuer Kunde'}
      width={800}
      footer={
        <>
          {/* unlesbares Datum oder Stammrabatt außerhalb 0–100 %: Hinweis und Speichern gesperrt – wie „Vertrag anpassen“ und Stammdaten */}
          {badDate ? <span className="foot-note warn">{DATE_HINT}</span> : badDisc && <span className="foot-note warn">{badDisc}</span>}
          <div className="grow" />
          <Button variant="ghost" onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" loading={busy} disabled={badDate || !!badDisc} onClick={save} title="Speichern (F9)">Speichern <Kbd>F9</Kbd></Button>
        </>
      }
    >
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <CustomerFields c={c} set={setC} onBadDate={setBadDate} />
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
