import { useLayoutEffect, useRef, useState } from 'react';
import { useAuth } from '../../lib/auth.jsx';
import { fmtMoney, fmtPct, fmtNum, round2, parsePct, parseNum } from '../../lib/format.js';
import { Button, Field, Input, Modal, PercentInput, MoneyInput } from '../ui.jsx';

/**
 * Vertrag anpassen: Rabatt, Bruchschutz, Notiz, bei gebuchter Verspätung auch diese (senken/erlassen) – Speichern rechts unten
 * wie in allen Dialogen. Gesendet wird nur, was sich geändert hat: der Server lehnt für Mitarbeiter jeden Rabatt über 20 % ab,
 * auch einen unveränderten (z. B. 25 % Stammrabatt Partnerhotel) – sonst ließen sich Notiz, Bruchschutz und Verspätung nicht ändern.
 */
export default function AdjustModal({ open, r, busy, onClose, onSave }) {
  const { settings, can } = useAuth();
  const [d, setD] = useState(r.discount_percent);
  const [ins, setIns] = useState(!!r.insurance);
  const [notes, setNotes] = useState(r.notes || '');
  // Stand beim Öffnen – Vergleichsbasis für „geändert“ (nicht der live neu geladene Vertrag)
  const [was, setWas] = useState(() => ({ d: Number(r.discount_percent) || 0, ins: !!r.insurance, notes: r.notes || '' }));
  // Verspätung: Betrag beim Öffnen (Obergrenze) und Eingabe; 0 oder leer = ganz erlassen
  const [lateWas, setLateWas] = useState(0);
  const [late, setLate] = useState('');
  // nur beim Öffnen befüllen: Live-Neuladen des Vertrags (Änderung an einer anderen Kasse) darf Getipptes nicht überschreiben;
  // vor dem ersten Zeichnen (sonst blitzte kurz der Stand vom letzten Öffnen samt Hinweis auf)
  const rRef = useRef(r);
  rRef.current = r;
  useLayoutEffect(() => {
    if (!open) return;
    const x = rRef.current;
    setD(x.discount_percent);
    setIns(!!x.insurance);
    setNotes(x.notes || '');
    setWas({ d: Number(x.discount_percent) || 0, ins: !!x.insurance, notes: x.notes || '' });
    setLateWas(Number(x.late_fee) || 0);
    setLate(fmtNum(x.late_fee));
  }, [open]);
  // Rabatt nur 0–100 % (über 100 ergäbe einen negativen Vertrag, negativ einen versteckten Aufschlag); leer = 0,
  // Komma erlaubt („5,5“), Unlesbares sperrt Speichern
  const dNum = parsePct(d);
  const badD = !Number.isFinite(dNum) || dNum < 0 || dNum > 100;
  const dChanged = !badD && Math.abs(dNum - was.d) > 0.0001;
  // Mitarbeiter: Rabatt über 20 % nur durch Leitung (Regel des Servers) – gleich im Feld zeigen statt Fehlermeldung nach dem Speichern
  const staffD = dChanged && dNum > 20 && !can('manager');
  // Verspätung nur senken (0 bis gebuchter Betrag) – Unlesbares sperrt Speichern statt still 0 zu werden
  const showLate = lateWas > 0;
  const lNum = round2(parseNum(late));
  const badL = showLate && (!/^[\d\s.,€]*$/.test(String(late)) || lNum < 0 || lNum > lateWas + 0.009);
  const save = () => {
    if (badD || staffD || badL) return;
    const body = {};
    if (dChanged) body.discount_percent = dNum;
    if (ins !== was.ins) body.insurance = ins;
    if (notes !== was.notes) body.notes = notes;
    if (showLate && Math.abs(lNum - lateWas) > 0.009) body.late_fee = lNum;
    if (!Object.keys(body).length) return onClose();
    onSave(body);
  };
  const warn = badD ? 'Rabatt nur 0–100 %' : staffD ? 'Rabatt über 20 % nur durch Leitung' : badL ? `Verspätung nur 0 bis ${fmtMoney(lateWas)}` : '';
  return (
    <Modal open={open} onClose={onClose} title="Verleih anpassen" width={520}
      footer={<>{warn && <span className="foot-note warn">{warn}</span>}<div className="grow" /><Button variant="ghost" onClick={onClose}>Abbrechen</Button><Button variant="primary" loading={busy} disabled={badD || staffD || badL} onClick={save}>Speichern</Button></>}>
      <form className="form-grid g2" onSubmit={(e) => { e.preventDefault(); save(); }} noValidate>
        <button type="submit" hidden />
        <Field label="Rabatt"><PercentInput autoFocus value={d} inputClassName={badD || staffD ? 'bad' : ''} aria-invalid={badD || staffD || undefined} onChange={setD} /></Field>
        {/* gleicher Schalter und gleiche Angabe wie in der Kasse des Verleihs */}
        <Field label="Bruchschutz">
          <span className="switch-row field-check">
            <span className="switch"><input type="checkbox" checked={ins} onChange={(e) => setIns(e.target.checked)} aria-label="Bruchschutz" /><i /></span>
            <span>{fmtPct(settings.insurance_percent)} % vom Mietpreis</span>
          </span>
        </Field>
        {showLate && (
          <Field label="Verspätung" hint={`gebucht ${fmtMoney(lateWas)} · 0 = erlassen`}>
            <MoneyInput value={late} ariaLabel="Verspätung" inputClassName={badL ? 'bad' : ''} onChange={setLate} />
          </Field>
        )}
        <Field label="Notiz zum Verleih" span={2}><Input value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </form>
    </Modal>
  );
}
