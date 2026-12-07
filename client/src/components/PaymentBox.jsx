import { useState, useEffect } from 'react';
import { PAY_METHODS, fmtMoney, fmtNum, parseNum, round2 } from '../lib/format.js';
import { Button, MoneyInput, useConfirm } from './ui.jsx';

/**
 * Kassieren / Erstatten: Betrag + Art, Wechselgeld-Rechner für Bargeld (Aufbau wie die Kasse der Theke).
 * Mehr als offen (bzw. mehr erstattet als Guthaben) bucht nicht still: Rückfrage wie beim Abschließen im Verleih,
 * Enter/Esc = auf den offenen Betrag korrigieren. Bar: ein Schein im Feld „Betrag“ meint „Gegeben“ – beim Verlassen dorthin.
 */
export default function PaymentBox({ due, onPay, busy }) {
  const confirm = useConfirm();
  const [amount, setAmount] = useState(() => fmtNum(due));
  const [method, setMethod] = useState('karte');
  const [given, setGiven] = useState('');
  useEffect(() => setAmount(fmtNum(due)), [due]);
  const n = Math.round(parseNum(amount) * 100) / 100;
  const change = method === 'bar' && given ? parseNum(given) - n : null;
  const refund = n < 0;
  // zu viel: kassieren über den offenen Saldo hinaus bzw. erstatten über das Guthaben hinaus
  const over = due > 0.009 && n > 0 ? round2(n - due) : due < -0.009 && refund ? round2(due - n) : 0;
  const tooMuch = over > 0.009;

  // Bar, „Gegeben“ noch leer und mehr als offen eingetippt → Betrag nach „Gegeben“, Betrag wieder der offene Saldo
  const onAmountBlur = (e) => {
    if (!e.target.closest('.money-in')) return;
    if (method === 'bar' && given === '' && due > 0.009 && n > due + 0.009) {
      setGiven(fmtNum(n));
      setAmount(fmtNum(due));
    }
  };

  const pay = async () => {
    if (tooMuch) {
      const ok = await confirm({
        title: refund ? 'Mehr als Guthaben' : 'Mehr als offen',
        message: refund
          ? `Eingetragen sind ${fmtMoney(-n)} Erstattung, Guthaben nur ${fmtMoney(-due)}. Trotzdem erstatten?`
          : `Eingetragen sind ${fmtMoney(n)}, offen ${fmtMoney(due)}. Die ${fmtMoney(over)} mehr als Guthaben des Kunden buchen?`,
        ok: refund ? 'Trotzdem erstatten' : 'Als Guthaben buchen',
        cancel: `Auf ${fmtMoney(Math.abs(due))} korrigieren`,
        danger: true
      });
      if (!ok) {
        setAmount(fmtNum(due));
        return;
      }
    }
    onPay({ amount: n, method });
  };

  return (
    <div className="co-sec">
      <div className="co-sec-l">{refund ? 'Erstattung' : 'Zahlung'}</div>
      <div className="co-dep" onBlur={onAmountBlur}>
        <MoneyInput value={amount} ariaLabel="Betrag" inputClassName={tooMuch ? 'bad' : ''} onChange={setAmount} />
        <span className="sel-l">
          <span aria-hidden="true">Art</span>
          <select className="input" value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Zahlart">
            {PAY_METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </span>
      </div>
      {tooMuch && (
        <div className="cta-reason warn" role="status">
          {fmtMoney(over)} {refund ? 'mehr als Guthaben' : `mehr als offen${method === 'bar' ? ' – in „Gegeben“ eintragen' : ''}`}
        </div>
      )}
      {method === 'bar' && n > 0 && (
        <>
          <label className="co-field"><span>Gegeben</span><MoneyInput value={given} placeholder="Betrag" onChange={setGiven} /></label>
          <div className="co-field"><span>Rückgeld</span><b className={`co-change ${change < 0 ? 'bad' : ''}`}>{change == null ? '–' : fmtMoney(change)}</b></div>
        </>
      )}
      <Button variant="primary" className="w100" loading={busy} disabled={!n} onClick={pay}>
        {fmtMoney(Math.abs(n))} {refund ? 'erstatten' : 'kassieren'}
      </Button>
    </div>
  );
}
