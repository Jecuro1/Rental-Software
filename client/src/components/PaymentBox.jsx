import { useState, useEffect } from 'react';
import { PAY_METHODS, fmtMoney, fmtNum, parseNum } from '../lib/format.js';
import { Button, MoneyInput } from './ui.jsx';

/** Kassieren / Erstatten: Betrag + Art, Wechselgeld-Rechner für Bargeld (Aufbau wie die Kasse der Theke) */
export default function PaymentBox({ due, onPay, busy }) {
  const [amount, setAmount] = useState(() => fmtNum(due));
  const [method, setMethod] = useState('karte');
  const [given, setGiven] = useState('');
  useEffect(() => setAmount(fmtNum(due)), [due]);
  const n = Math.round(parseNum(amount) * 100) / 100;
  const change = method === 'bar' && given ? parseNum(given) - n : null;
  return (
    <div className="co-sec">
      <div className="co-sec-l">{n < 0 ? 'Erstattung' : 'Zahlung'}</div>
      <div className="co-dep">
        <MoneyInput value={amount} ariaLabel="Betrag" onChange={setAmount} />
        <span className="sel-l">
          <span aria-hidden="true">Art</span>
          <select className="input" value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Zahlart">
            {PAY_METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </span>
      </div>
      {method === 'bar' && n > 0 && (
        <>
          <label className="co-field"><span>Gegeben</span><MoneyInput value={given} placeholder="Betrag" onChange={setGiven} /></label>
          <div className="co-field"><span>Rückgeld</span><b className={`co-change ${change < 0 ? 'bad' : ''}`}>{change == null ? '–' : fmtMoney(change)}</b></div>
        </>
      )}
      <Button variant="primary" className="w100" loading={busy} disabled={!n} onClick={() => onPay({ amount: n, method })}>
        {fmtMoney(Math.abs(n))} {n < 0 ? 'erstatten' : 'kassieren'}
      </Button>
    </div>
  );
}
