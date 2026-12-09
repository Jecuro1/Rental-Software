import { useEffect, useMemo, useState } from 'react';
import { api } from '../../lib/api.js';
import { useDebounced } from '../../lib/hooks.js';
import { useAuth } from '../../lib/auth.jsx';
import { fmtMoney, toInput, addDays, daysBetween, round2 } from '../../lib/format.js';
import { toDate, dayTime, shortDay } from '../../lib/when.js';
import { Button, Field, Modal } from '../ui.jsx';
import { DateTimeField, DATE_HINT } from '../ListKit.jsx';

const EXT_DAYS = [1, 2, 3, 7];
// Vorzeichen mit geschütztem Leerzeichen wie bei fmtMoney („− € 12,00“ / „+ € 12,00“), bricht nicht um
const plusMoney = (v) => `${v < 0 ? '\u2212' : '+'}\u00a0${fmtMoney(Math.abs(v))}`;

/**
 * Verlängern: Schnellwahl +1/+2/+3/+7 Tage (mit Zieltag), Datum für Sonderfälle und vor dem Buchen der neue Preis.
 * Gerechnet wird wie der Server beim Verlängern (priceFor → Bruchschutz neu → recalcRental): offene, nicht getauschte
 * Positionen bekommen den Staffelpreis aus /quote, alle anderen behalten ihren Preis; Rabatt, Bruchschutz, Verspätung
 * und Schäden wie im Vertrag. Basis der Schnellwahl ist das Mietende – bei überfälligen Verträgen heute zur
 * Rückgabestunde, sonst läge „+1“ in der Vergangenheit.
 */
export default function ExtendModal({ open, r, busy, onClose, onSave }) {
  const { settings } = useAuth();
  const hour = Number(settings.return_hour ?? 17);
  const [to, setTo] = useState('');
  const [bad, setBad] = useState(false); // Datum/Uhrzeit unlesbar → Verlängern gesperrt
  const [quote, setQuote] = useState(null);
  const late = toDate(r.end_at) < new Date();
  const base = useMemo(() => (late ? addDays(new Date(), 0, hour) : toDate(r.end_at)), [late, hour, r.end_at, open]); // eslint-disable-line react-hooks/exhaustive-deps
  // überfällig und die Rückgabestunde heute noch nicht vorbei → „Heute“ als erste Wahl
  const offsets = late && base > new Date() ? [0, ...EXT_DAYS] : EXT_DAYS;

  useEffect(() => {
    if (!open) return;
    setTo(toInput(addDays(base, offsets[0] === 0 ? 0 : 1)));
    setBad(false);
    setQuote(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Staffelpreise für die neue Dauer – nur Kategorien, die der Server beim Verlängern neu berechnet
  const catIds = useMemo(() => [...new Set(r.items.filter((i) => !i.returned_at && !i.swapped_from).map((i) => i.category_id))], [r.items]);
  const dTo = useDebounced(to, 150);
  const beforeStart = !!to && !bad && toDate(to) < toDate(r.start_at);
  useEffect(() => {
    if (!open || !dTo || bad || beforeStart || !catIds.length) {
      setQuote(null);
      return;
    }
    let live = true;
    api.post('/quote', { category_ids: catIds, start_at: r.start_at, end_at: dTo }).then((q) => live && setQuote({ ...q, to: dTo }), () => live && setQuote(null));
    return () => {
      live = false;
    };
  }, [open, dTo, bad, beforeStart, catIds, r.start_at]);

  const prices = !catIds.length ? {} : quote && quote.to === to ? quote.prices : null;
  const calc = useMemo(() => {
    if (!prices || bad || beforeStart) return null;
    const sub = round2(r.items.reduce((s, i) => s + (!i.returned_at && !i.swapped_from && prices[i.category_id] != null ? prices[i.category_id] : i.price), 0));
    const dp = Number(r.discount_percent) || 0;
    const ins = r.insurance ? round2(((sub - (sub * dp) / 100) * Number(settings.insurance_percent || 0)) / 100) : Number(r.insurance_fee) || 0;
    const dmg = round2(r.items.reduce((s, i) => s + (Number(i.damage_fee) || 0), 0));
    const total = round2(sub - round2((sub * dp) / 100) + ins + (Number(r.late_fee) || 0) + dmg);
    return { total, delta: round2(total - r.total), open: round2(total - r.paid) };
  }, [prices, bad, beforeStart, r, settings.insurance_percent]);

  const days = to && !bad ? daysBetween(r.start_at, to) : null;
  const earlier = !!to && !bad && !beforeStart && toDate(to) < toDate(r.end_at);
  const note = bad ? DATE_HINT : beforeStart ? 'Mietende liegt vor der Ausgabe' : earlier ? `Früher als bisher (${dayTime(r.end_at, new Date())}) – der Vertrag wird verkürzt` : '';
  const delta = calc && Math.abs(calc.delta) > 0.009 ? calc.delta : 0;
  const save = () => !bad && !beforeStart && to && onSave(to);

  return (
    <Modal open={open} onClose={onClose} title="Mietdauer verlängern" width={560}
      footer={<><span className={`foot-note ${note ? 'warn' : ''}`}>{note}</span><div className="grow" /><Button variant="ghost" onClick={onClose}>Abbrechen</Button><Button variant="primary" loading={busy} disabled={!to || bad || beforeStart} onClick={save}>{delta ? `${earlier ? 'Ändern' : 'Verlängern'} · ${plusMoney(delta)}` : earlier ? 'Ändern' : 'Verlängern'}</Button></>}>
      <form onSubmit={(e) => { e.preventDefault(); save(); }}>
        <button type="submit" hidden />
        <span className="field-label">{late ? 'Überfällig – ab heute verlängern' : 'Verlängern um'}</span>
        <div className="ext-chips">
          {offsets.map((n) => {
            const v = toInput(addDays(base, n));
            return (
              <button key={n} type="button" className={v === to ? 'active' : ''} onClick={() => setTo(v)}>
                <b>{n === 0 ? 'Heute' : `+${n} ${n === 1 ? 'Tag' : 'Tage'}`}</b>
                <small>{n === 0 ? `bis ${String(hour).padStart(2, '0')}:00` : shortDay(addDays(base, n))}</small>
              </button>
            );
          })}
        </div>
        <div className="form-grid g2">
          <Field label="Neues Mietende"><DateTimeField label="Neues Mietende" value={to} onChange={setTo} onBad={setBad} /></Field>
          <Field label="Neue Dauer"><div className="field-val">{days && !beforeStart ? `${days} ${days === 1 ? 'Tag' : 'Tage'}` : '–'} <small>bisher {r.days}</small></div></Field>
        </div>
        <div className="ext-sum">
          <span>
            {earlier ? 'Preisänderung' : 'Aufpreis'}
            <small>{calc ? <>Miete neu {fmtMoney(calc.total)} · {calc.open > 0.009 ? `danach offen ${fmtMoney(calc.open)}` : calc.open < -0.009 ? `danach Guthaben ${fmtMoney(-calc.open)}` : 'danach alles bezahlt'}</> : bad || beforeStart ? 'Mietende prüfen' : 'wird berechnet …'}</small>
          </span>
          <b className={calc ? '' : 'dim'}>{calc ? (delta ? plusMoney(delta) : fmtMoney(0)) : '–'}</b>
        </div>
      </form>
    </Modal>
  );
}
