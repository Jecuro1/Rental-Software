/**
 * Dialoge der Altvertrags-Zeilen auf dem Hauptbildschirm (SPEC §4.7, §4.12, §5.5):
 * „Zurück mit Schaden“, „Preis ändern“ (nur Leitung), „Gutschrift vorzeitige Rückgabe“, „Z-Wert korrigieren – <Person>“.
 * Nur Oberfläche: gebucht wird über desk/useOpenDevices (Aufrufer). Alle Eingabefelder erkennen Scans (onScan → Warteschlange
 * der Rückfrage, §4.10) und behalten ihren Wert.
 */
import { useEffect, useState } from 'react';
import { Button, Field, Input, Modal, MoneyInput, useScanGuard } from '../../components/ui.jsx';
import { fmtMoney, fmtDin, parseNum } from '../../lib/format.js';
import { dinOf, oddOf, readPrice } from '../../lib/rental/model.js';
import { itemLabel } from '../contracts.js';

const tage = (n) => `${n} ${n === 1 ? 'Tag' : 'Tage'}`;
const what = (it) => (it ? `${it.barcode} ${itemLabel(it)}` : '');

/** Zurück mit Schaden (Zeile „verliehen“ gewählt): Vermerk + Gebühr, bucht genau diese Position */
export function DamageDialog({ item, busy, onClose, onSave, onScan }) {
  const [note, setNote] = useState('');
  const [fee, setFee] = useState('');
  const guard = useScanGuard();
  useEffect(() => {
    if (item) {
      setNote('');
      setFee('');
    }
  }, [item]);
  return (
    <Modal
      open={!!item}
      onClose={onClose}
      title="Zurück mit Schaden"
      width={480}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Abbrechen</Button>
          <Button variant="danger" loading={busy} onClick={() => onSave({ note, fee })}>Mit Schaden zurückbuchen</Button>
        </>
      }
    >
      <p className="muted">{what(item)} – Artikel geht in die Werkstatt.</p>
      <Field label="Was ist kaputt?">
        <Input
          autoFocus
          aria-label="Was ist kaputt?"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => {
            const hit = guard(e);
            if (hit) {
              e.preventDefault();
              setNote(hit.before);
              onScan?.(hit.code);
            }
          }}
        />
      </Field>
      <Field label="Gebühr">
        <MoneyInput ariaLabel="Schadensgebühr" value={fee} onChange={setFee} onScan={(code, before) => { setFee(before); onScan?.(code); }} />
      </Field>
    </Modal>
  );
}

/**
 * Preis einer Altposition (§5.5, nur Leitung – der Aufrufer öffnet den Dialog nur mit Recht). Streng gelesen mit readPrice
 * wie die neue Zeile: „45,-“ → 45, „0“ bleibt bewusst möglich, Unlesbares („abc“) sperrt den Knopf und wird nie still € 0.
 */
export function PriceDialog({ item, busy, onClose, onSave, onScan }) {
  const [v, setV] = useState('');
  useEffect(() => {
    if (item) setV(String(item.price ?? '').replace('.', ','));
  }, [item]);
  const n = readPrice(v);
  const bad = n === undefined;
  const unreadable = bad && v.trim() !== '';
  return (
    <Modal
      open={!!item}
      onClose={onClose}
      title="Preis ändern"
      width={440}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" loading={busy} disabled={bad} onClick={() => n !== undefined && onSave(n)}>Preis speichern</Button>
        </>
      }
    >
      <p className="muted">{what(item)} · bisher {fmtMoney(item?.price || 0)}</p>
      <Field label="Preis" hint={unreadable ? 'Betrag nicht lesbar – z. B. 25 oder 25,50' : 'Verlängern setzt den Preis auf den Listenpreis zurück.'}>
        <MoneyInput autoFocus ariaLabel="Preis" value={v} onChange={setV} read={readPrice} invalid={unreadable} onScan={(code, before) => { setV(before); onScan?.(code); }} />
      </Field>
    </Modal>
  );
}

/** Gutschrift vorzeitige Rückgabe (§5.5): nur der Vorschlag, kein freies Feld */
export function CreditDialog({ info, busy, onClose, onSave }) {
  const q = info?.q;
  return (
    <Modal
      open={!!info}
      onClose={onClose}
      title="Gutschrift vorzeitige Rückgabe"
      width={480}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" loading={busy} onClick={onSave}>Gutschrift buchen</Button>
        </>
      }
    >
      {q && (
        <>
          <p>{what(info.item)}</p>
          <p className="dk-credit">
            Gebucht <b>{fmtMoney(q.booked)}</b> für {tage(q.bookedDays)} · genutzt {tage(q.usedDays)} · neu <b>{fmtMoney(q.suggest)}</b> · Gutschrift <b>{fmtMoney(q.credit)}</b>
          </p>
          <p className="muted">Ein Guthaben wird beim Kassieren erstattet.</p>
        </>
      )}
    </Modal>
  );
}

const FIELDS = [
  ['birth_year', 'Jahrgang'],
  ['height_cm', 'Größe (cm)'],
  ['weight_kg', 'Gewicht (kg)'],
  ['sole_length_mm', 'Sohle (mm)'],
  ['skier_type', 'Können']
];

/**
 * Z-Wert korrigieren (§4.12): Maße aus rental.persons vorbelegt, Z-Wert wie im Entwurf (dinOf) oder „Selbst eingeben“.
 * shoe: nach einem Schuhtausch – Sohle leer und Pflicht („Sohlenlänge des neuen Schuhs“), kein „Später“.
 * Alle Felder erkennen Scans (§4.10): das Feld behält seinen Wert, der Code wartet über onScan bis nach dem Dialog.
 * Unplausible Maße (oddOf, gleiche Grenzen wie im Band) markieren das Feld, die Anzeige zeigt „Z-Wert prüfen“ und
 * „Z-Wert speichern“ bleibt gesperrt – außer der Z-Wert wird selbst eingegeben. Speichern nur per Klick (kein Enter).
 */
export function DinDialog({ open, person, shoe, busy, onClose, onSave, onScan }) {
  const [f, setF] = useState({});
  const [manual, setManual] = useState(false);
  const [own, setOwn] = useState('');
  const guard = useScanGuard();
  useEffect(() => {
    if (!open || !person) return;
    setF(Object.fromEntries(FIELDS.map(([k]) => [k, person[k] == null ? '' : String(person[k])]).map(([k, v]) => [k, shoe && k === 'sole_length_mm' ? '' : v])));
    setManual(false);
    setOwn(person.din != null ? String(person.din).replace('.', ',') : '');
  }, [open, person, shoe]);
  /** onKeyDown eines Feldes: Scan erkannt → Wert davor zurück, Code in die Warteschlange der Rückfrage */
  const scanKey = (put) => (e) => {
    const hit = guard(e);
    if (hit) {
      e.preventDefault();
      put(hit.before);
      onScan?.(hit.code);
    }
  };
  const calc = dinOf({ ...f, din_manual: false }).din;
  const odd = oddOf(f);
  const oddText = (k) => odd.find((o) => o.field === k)?.text;
  const din = manual ? (own.trim() ? parseNum(own) : null) : calc;
  // Sohle fehlt: nach einem Schuhtausch immer Pflicht, sonst nur für die Berechnung nötig
  const soleMissing = (!!shoe || !manual) && !String(f.sole_length_mm || '').trim();
  const bad = soleMissing || (!manual && odd.length > 0) || din == null || !Number.isFinite(din) || din <= 0;
  const name = person?.name || 'Person';
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Z-Wert korrigieren – ${name}`}
      width={560}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" loading={busy} disabled={bad} onClick={() => !bad && onSave(din)}>Z-Wert speichern</Button>
        </>
      }
    >
      {shoe && <p className="dk-din-shoe">Schuh getauscht – Sohlenlänge des neuen Schuhs eingeben, dann Bindung neu einstellen.</p>}
      <div className="dk-din-grid">
        {FIELDS.map(([k, label]) => {
          const warn = oddText(k) || (k === 'sole_length_mm' && soleMissing ? 'Sohle fehlt' : null);
          return (
            <Field key={k} label={label} hint={warn ? (oddText(k) ? 'prüfen' : 'fehlt') : null}>
              <Input
                aria-label={label}
                inputMode={k === 'skier_type' ? 'text' : 'decimal'}
                autoComplete="off"
                autoFocus={shoe ? k === 'sole_length_mm' : k === 'birth_year'}
                className={warn ? 'bad' : ''}
                aria-invalid={!!warn || undefined}
                title={warn ? `${warn} – bitte prüfen` : undefined}
                value={f[k] ?? ''}
                onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))}
                onKeyDown={scanKey((v) => setF((x) => ({ ...x, [k]: v })))}
              />
            </Field>
          );
        })}
      </div>
      <label className="dk-din-own">
        <input type="checkbox" checked={manual} onChange={(e) => setManual(e.target.checked)} /> Selbst eingeben
      </label>
      {manual ? (
        <Field label="Z-Wert"><Input aria-label="Z-Wert" inputMode="decimal" autoComplete="off" value={own} onChange={(e) => setOwn(e.target.value)} onKeyDown={scanKey(setOwn)} /></Field>
      ) : odd.length ? (
        <p className="dk-din-v dk-din-odd" role="status">Z-Wert <b>prüfen</b><span className="muted"> · unplausibel: {odd.map((o) => o.text).join(', ')}</span></p>
      ) : (
        <p className="dk-din-v">Z-Wert <b>{calc != null ? fmtDin(calc) : '–'}</b>{person?.din != null ? <span className="muted"> · bisher {fmtDin(person.din)}</span> : null}</p>
      )}
      <p className="muted">Gespeichert wird nur der Z-Wert (für alle Positionen dieser Person) – die Maße im Verleih bleiben.</p>
    </Modal>
  );
}
