import { useState, useEffect } from 'react';
import { Banknote, CreditCard } from 'lucide-react';
import { PAY_METHODS, fmtMoney } from '../lib/format.js';
import { Button, Input, Select } from './ui.jsx';

/** Kassieren: Betrag + Zahlart, mit Wechselgeld-Rechner für Bargeld */
export default function PaymentBox({ due, onPay, busy }) {
  const [amount, setAmount] = useState(due);
  const [method, setMethod] = useState('karte');
  const [given, setGiven] = useState('');
  useEffect(() => setAmount(due), [due]);
  const change = method === 'bar' && given ? Number(given) - Number(amount) : null;
  return (
    <div className="col gap">
      <div className="row gap">
        <Input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} style={{ fontSize: 18, fontWeight: 700, height: 42 }} />
        <Select value={method} onChange={(e) => setMethod(e.target.value)} options={PAY_METHODS} style={{ height: 42, maxWidth: 140 }} />
      </div>
      {method === 'bar' && (
        <div className="row gap">
          <Input type="number" placeholder="Gegeben" value={given} onChange={(e) => setGiven(e.target.value)} />
          <span className="nowrap">Rückgeld: <b className={change < 0 ? 'red' : 'green'}>{change == null ? '–' : fmtMoney(change)}</b></span>
        </div>
      )}
      <Button variant="success" icon={method === 'bar' ? Banknote : CreditCard} loading={busy} disabled={!Number(amount)} onClick={() => onPay({ amount: Number(amount), method })}>
        {Number(amount) < 0 ? 'Erstatten' : 'Kassieren'} {fmtMoney(amount)}
      </Button>
    </div>
  );
}
