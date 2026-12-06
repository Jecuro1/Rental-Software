import { useState } from 'react';
import { Printer, Download, BanknoteArrowDown, BanknoteArrowUp, Wallet, Receipt, CreditCard, Layers, Percent } from 'lucide-react';
import { useFKeys } from '../lib/fkeys.jsx';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtMoney, fmtDateTime, fmtDate, toDateInput, addDays, PAY_METHODS } from '../lib/format.js';
import { Button, Card, Input, Modal, Badge, Spinner, TB, useToast, moneyTone, EmptyState } from '../components/ui.jsx';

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
  useFKeys({
    F9: { label: 'Tagesabschluss', fn: () => window.print(), go: true },
    F10: { label: 'Einlage', fn: () => setMove({ dir: 1, amount: '', text: 'Wechselgeld-Einlage' }), disabled: !can('manager') },
    F11: { label: 'Entnahme', fn: () => setMove({ dir: -1, amount: '', text: 'Entnahme / Bankeinzahlung' }), disabled: !can('manager') },
  });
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

  const setRange = (a, b) => {
    setFrom(toDateInput(a));
    setTo(toDateInput(b));
  };
  const now = new Date();
  const monday = addDays(now, -((now.getDay() + 6) % 7));
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  // nur Anzeige: welcher Schnellzeitraum entspricht gerade Von/Bis? (eigene Datumswerte, unabhängig von now/monday)
  const day = (n) => toDateInput(addDays(new Date(), n));
  const todayS = day(0);
  const wd = (new Date().getDay() + 6) % 7;
  const presetOn = (a, b) => (from === a && to === b ? 'active' : '');

  return (
    <div className="page fill">
      <div className="toolbar no-print">
        <span className="title"><Wallet size={18} /> Kasse</span>
        <div className="vsep" />
        <TB icon={Printer} fk="F9" onClick={() => window.print()}>Tagesabschluss</TB>
        {can('manager') && <TB icon={BanknoteArrowDown} fk="F10" onClick={() => setMove({ dir: 1, amount: '', text: 'Wechselgeld-Einlage' })}>Einlage</TB>}
        {can('manager') && <TB icon={BanknoteArrowUp} fk="F11" onClick={() => setMove({ dir: -1, amount: '', text: 'Entnahme / Bankeinzahlung' })}>Entnahme</TB>}
        {can('manager') && <TB icon={Download} onClick={() => api.download(`/payments/export.csv?from=${from}&to=${to}`)}>CSV-Export</TB>}
        <div className="vsep" />
        <span className="muted small tb-lbl">Zeitraum</span>
        <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 140 }} />
        <span className="muted small">bis</span>
        <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 140 }} />
        <div className="segmented">
          <button className={presetOn(todayS, todayS)} onClick={() => setRange(now, now)}>Heute</button>
          <button className={presetOn(day(-1), day(-1))} onClick={() => setRange(addDays(now, -1), addDays(now, -1))}>Gestern</button>
          <button className={presetOn(day(-wd), todayS)} onClick={() => setRange(monday, now)}>Woche</button>
          <button className={presetOn(toDateInput(new Date(new Date().getFullYear(), new Date().getMonth(), 1)), todayS)} onClick={() => setRange(first, now)}>Monat</button>
        </div>
      </div>

      <div className="print-only">
        <h1>Tagesabschluss {fmtDate(from)}{from !== to ? ` – ${fmtDate(to)}` : ''}</h1>
        <p>{settings.company_name} · {settings.company_address} · UID {settings.company_uid}<br />Erstellt {fmtDateTime(new Date())} von {user.display_name}</p>
      </div>

      <div className="cash-grid">
        <Card title={`Kassenbuch · ${data.rows.length} Buchungen`} icon={Receipt} className="fill" pad={false}>
          <table className="table t2">
            <thead><tr><th>Zeit</th><th>Buchung</th><th>Bereich</th><th>Zahlart</th><th className="num">Betrag</th></tr></thead>
            <tbody>
              {data.rows.map((p) => (
                <tr key={p.id} className={p.ref_type === 'rental' && p.ref_id ? 'clickable' : ''} onDoubleClick={() => p.ref_type === 'rental' && p.ref_id && nav(`/vertraege/${p.ref_id}`)}>
                  <td className="nowrap">{fmtDateTime(p.created_at)}</td>
                  <td>
                    <span className="c2-main">{p.text}</span>
                    {(p.first_name || p.last_name) && <span className="c2-sub">{[p.first_name, p.last_name].filter(Boolean).join(' ')}</span>}
                  </td>
                  <td className="nowrap"><Badge>{TYPE_LABEL[p.ref_type] || p.ref_type}</Badge></td>
                  <td className="nowrap">
                    <span className="c2-main">{METHOD[p.method]}</span>
                    <span className="c2-sub">{p.user_name}</span>
                  </td>
                  <td className={`num strong ${p.amount < 0 ? 'red' : ''}`}>{fmtMoney(p.amount)}</td>
                </tr>
              ))}
              {!data.rows.length && <tr className="empty-row tall"><td colSpan={5}><EmptyState icon={Receipt} title="Keine Buchungen im Zeitraum">Oben einen anderen Zeitraum wählen – Heute, Gestern, Woche oder Monat</EmptyState></td></tr>}
            </tbody>
            {data.rows.length > 0 && (
              <tfoot><tr><td colSpan={4}>Summe aller Buchungen</td><td className="num">{fmtMoney(data.rows.reduce((s, p) => s + p.amount, 0))}</td></tr></tfoot>
            )}
          </table>
        </Card>

        <div className="cash-side">
          <Card title="Abschluss" icon={Wallet}>
            <div className={`lcd ${moneyTone(data.revenue)}`}><small>Umsatz (ohne Kaution)</small><b>{fmtMoney(data.revenue)}</b></div>
            <div className={`lcd mt ${data.cash_total < -0.009 ? 'lcd-neg' : 'soft'}`}><small>Bargeld-Saldo</small><b>{fmtMoney(data.cash_total)}</b></div>
          </Card>
          {data.rows.length > 0 && <>
          <Card title="Nach Zahlart" icon={CreditCard}>
            <table className="sum-tab"><tbody>
              {Object.entries(data.by_method).map(([k, v]) => <tr key={k}><td>{METHOD[k] || k}</td><td>{fmtMoney(v)}</td></tr>)}
              {!Object.keys(data.by_method).length && <tr><td colSpan={2} className="sum-empty"><EmptyState compact icon={CreditCard} title="Keine Zahlungen im Zeitraum" /></td></tr>}
            </tbody></table>
          </Card>
          <Card title="Nach Bereich" icon={Layers}>
            <table className="sum-tab"><tbody>
              {Object.entries(data.by_type).map(([k, v]) => <tr key={k}><td>{TYPE_LABEL[k] || k}</td><td>{fmtMoney(v)}</td></tr>)}
              {!Object.keys(data.by_type).length && <tr><td colSpan={2} className="sum-empty"><EmptyState compact icon={Layers} title="Keine Umsätze im Zeitraum" /></td></tr>}
            </tbody></table>
          </Card>
          <Card title="Umsatzsteuer" icon={Percent} pad={false}>
            <table className="table">
              <thead><tr><th>Satz</th><th className="num">Brutto</th><th className="num">Netto</th><th className="num">USt.</th></tr></thead>
              <tbody>
                {Object.entries(data.by_tax).map(([k, v]) => (
                  <tr key={k}><td>{k} %</td><td className="num">{fmtMoney(v.gross)}</td><td className="num">{fmtMoney(v.net)}</td><td className="num">{fmtMoney(v.tax)}</td></tr>
                ))}
                {!Object.keys(data.by_tax).length && <tr className="empty-row slim"><td colSpan={4}><EmptyState compact icon={Percent} title="Keine Umsätze im Zeitraum" /></td></tr>}
              </tbody>
            </table>
          </Card>
          </>}
        </div>
      </div>

      <div className="print-only" style={{ marginTop: 60 }}>
        <div className="row gap-l"><div className="grow sig-line" style={{ borderTop: '1px solid #000' }}>Kassenstand gezählt</div><div className="grow sig-line" style={{ borderTop: '1px solid #000' }}>Unterschrift</div></div>
      </div>

      <Modal open={!!move} onClose={() => setMove(null)} title={move?.dir > 0 ? 'Bargeld-Einlage' : 'Bargeld-Entnahme'} width={420}
        footer={<><Button onClick={() => setMove(null)}>Abbrechen</Button><Button variant="primary" onClick={saveMove}>Buchen</Button></>}>
        {move && (
          <div className="frm one">
            <label>Betrag</label><span className="money-in"><i>€</i><Input type="number" autoFocus className="right" placeholder="0,00" value={move.amount} onChange={(e) => setMove({ ...move, amount: e.target.value })} /></span>
            <label>Text</label><Input value={move.text} onChange={(e) => setMove({ ...move, text: e.target.value })} />
          </div>
        )}
      </Modal>
    </div>
  );
}
