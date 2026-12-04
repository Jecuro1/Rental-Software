import { useState } from 'react';
import { Printer, Download, ArrowDownToLine, ArrowUpFromLine, ShoppingBag } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtMoney, fmtDateTime, fmtDate, toDateInput, PAY_METHODS } from '../lib/format.js';
import { Button, Card, Field, Input, Modal, Badge, Spinner, Menu, useToast } from '../components/ui.jsx';

export const TYPE_LABEL = { rental: 'Miete', service: 'Service', depot: 'Depot', sale: 'Verkauf', reservation: 'Anzahlung', deposit: 'Kaution', deposit_return: 'Kaution zurück', cash_in: 'Einlage', cash_out: 'Entnahme' };
const METHOD = Object.fromEntries(PAY_METHODS);

export default function Cash() {
  const toast = useToast();
  const nav = useNavigate();
  const { can, settings, user } = useAuth();
  const [from, setFrom] = useState(toDateInput(new Date()));
  const [to, setTo] = useState(toDateInput(new Date()));
  const { data, reload } = useApi('/payments', { date: from, to }, ['payments']);
  const [move, setMove] = useState(null);
  if (!data) return <Spinner />;

  const saveMove = async () => {
    try {
      await api.post('/payments/cash', { amount: move.dir * Math.abs(Number(move.amount)), text: move.text });
      toast('Gebucht');
      setMove(null);
      reload();
    } catch (e) {
      toast.error(e);
    }
  };

  return (
    <>
      <div className="page-head no-print">
        <div>
          <h1>Kasse</h1>
          <p>Kassenbuch, Tagesabschluss (Z-Bericht) und Umsatzsteuer-Aufteilung.</p>
        </div>
        <div className="row gap wrap" style={{ alignItems: 'flex-end' }}>
          <Button variant="primary" icon={ShoppingBag} onClick={() => nav('/shop')}>Verkauf (Shop)</Button>
          <Field label="Von"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Bis"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          <Menu items={[
            can('manager') && ['Bargeld-Einlage', ArrowDownToLine, () => setMove({ dir: 1, amount: '', text: 'Wechselgeld-Einlage' })],
            can('manager') && ['Bargeld-Entnahme', ArrowUpFromLine, () => setMove({ dir: -1, amount: '', text: 'Entnahme / Bankeinzahlung' })],
            can('manager') && ['Kassenbuch als CSV', Download, () => api.download(`/payments/export.csv?from=${from}&to=${to}`)]
          ]} />
          <Button icon={Printer} onClick={() => window.print()}>Tagesabschluss drucken</Button>
        </div>
      </div>

      <div className="print-only">
        <h1>Tagesabschluss {fmtDate(from)}{from !== to ? ` – ${fmtDate(to)}` : ''}</h1>
        <p>{settings.company_name} · {settings.company_address} · UID {settings.company_uid}<br />Erstellt {fmtDateTime(new Date())} von {user.display_name}</p>
      </div>

      <div className="grid g4">
        <Card><div className="kpi-label">Umsatz (ohne Kautionen)</div><div className="big-num">{fmtMoney(data.revenue)}</div></Card>
        <Card><div className="kpi-label">Bargeld-Saldo (inkl. Kaution, Ein-/Auszahlungen)</div><div className="big-num">{fmtMoney(data.cash_total)}</div></Card>
        <Card>
          <div className="kpi-label">Nach Zahlart</div>
          {Object.entries(data.by_method).map(([k, v]) => <div key={k} className="sum-line"><span>{METHOD[k]}</span><b>{fmtMoney(v)}</b></div>)}
        </Card>
        <Card>
          <div className="kpi-label">Nach Bereich</div>
          {Object.entries(data.by_type).map(([k, v]) => <div key={k} className="sum-line"><span>{TYPE_LABEL[k] || k}</span><b>{fmtMoney(v)}</b></div>)}
        </Card>
      </div>

      <Card title="Umsatzsteuer" className="mt-l" pad={false}>
        <table className="table">
          <thead><tr><th>Steuersatz</th><th className="right">Brutto</th><th className="right">Netto</th><th className="right">USt.</th></tr></thead>
          <tbody>
            {Object.entries(data.by_tax).map(([k, v]) => (
              <tr key={k}><td>{k} %</td><td className="right">{fmtMoney(v.gross)}</td><td className="right">{fmtMoney(v.net)}</td><td className="right">{fmtMoney(v.tax)}</td></tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card title={`Buchungen (${data.rows.length})`} className="mt-l" pad={false}>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Zeit</th><th>Bereich</th><th>Text</th><th>Kunde</th><th>Mitarbeiter</th><th>Zahlart</th><th className="right">Betrag</th></tr></thead>
            <tbody>
              {data.rows.map((p) => (
                <tr key={p.id}>
                  <td className="nowrap">{fmtDateTime(p.created_at)}</td>
                  <td><Badge>{TYPE_LABEL[p.ref_type] || p.ref_type}</Badge></td>
                  <td>{p.text}</td>
                  <td>{[p.first_name, p.last_name].filter(Boolean).join(' ')}</td>
                  <td className="muted">{p.user_name}</td>
                  <td>{METHOD[p.method]}</td>
                  <td className={`right strong ${p.amount < 0 ? 'red' : ''}`}>{fmtMoney(p.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="print-only" style={{ marginTop: 60 }}>
        <div className="row gap-l"><div className="grow sig-line" style={{ borderTop: '1px solid #000' }}>Kassenstand gezählt</div><div className="grow sig-line" style={{ borderTop: '1px solid #000' }}>Unterschrift</div></div>
      </div>

      <Modal open={!!move} onClose={() => setMove(null)} title={move?.dir > 0 ? 'Bargeld-Einlage' : 'Bargeld-Entnahme'} width={420}
        footer={<Button variant="primary" onClick={saveMove}>Buchen</Button>}>
        {move && (
          <div className="col gap">
            <Field label="Betrag €"><Input type="number" autoFocus value={move.amount} onChange={(e) => setMove({ ...move, amount: e.target.value })} /></Field>
            <Field label="Text"><Input value={move.text} onChange={(e) => setMove({ ...move, text: e.target.value })} /></Field>
          </div>
        )}
      </Modal>
    </>
  );
}
