import { useState } from 'react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { fmtMoney, fmtDate, toDateInput, addDays, articleLabel } from '../lib/format.js';
import { Card, Field, Input, Spinner, Button, CategoryChip } from '../components/ui.jsx';
import { BarChart, BarLabels, HBars } from '../components/Charts.jsx';
import { TYPE_LABEL } from './Cash.jsx';

export default function Reports() {
  const [from, setFrom] = useState(toDateInput(addDays(new Date(), -30)));
  const [to, setTo] = useState(toDateInput(new Date()));
  const { data } = useApi('/reports', { from, to }, ['payments']);
  const preset = (days) => { setFrom(toDateInput(addDays(new Date(), -days))); setTo(toDateInput(new Date())); };
  if (!data) return <Spinner />;
  const t = data.totals;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Auswertungen</h1>
          <p>{fmtDate(data.from)} – {fmtDate(data.to)}</p>
        </div>
        <div className="row gap" style={{ alignItems: 'flex-end' }}>
          <Button size="sm" onClick={() => preset(7)}>7 Tage</Button>
          <Button size="sm" onClick={() => preset(30)}>30 Tage</Button>
          <Button size="sm" onClick={() => preset(180)}>Saison</Button>
          <Field label="Von"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Bis"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
      </div>
      <div className="grid g4">
        <Card><div className="kpi-label">Mietumsatz (Verträge)</div><div className="big-num">{fmtMoney(t.revenue)}</div></Card>
        <Card><div className="kpi-label">Verträge</div><div className="big-num">{t.rentals}</div></Card>
        <Card><div className="kpi-label">Ø Vertragswert</div><div className="big-num">{fmtMoney(t.avg_value)}</div></Card>
        <Card><div className="kpi-label">Ø Mietdauer</div><div className="big-num">{t.avg_days} Tage</div></Card>
      </div>
      <div className="grid mt-l" style={{ gridTemplateColumns: '2fr 1fr' }}>
        <Card title="Einnahmen pro Tag (alle Bereiche)">
          <BarChart data={data.byDay} labelFn={(d) => d.slice(8, 10) + '.' + d.slice(5, 7)} />
          <BarLabels data={data.byDay} labelFn={(d) => d.slice(8, 10) + '.' + d.slice(5, 7)} />
        </Card>
        <Card title="Einnahmen nach Bereich">
          <HBars data={data.byType.map((x) => ({ name: TYPE_LABEL[x.ref_type] || x.ref_type, revenue: x.amount }))} />
        </Card>
      </div>
      <div className="grid g3 mt-l">
        <Card title="Umsatz je Kategorie"><HBars data={data.byCategory} /></Card>
        <Card title="Nach Mitarbeiter"><HBars data={data.byUser} /></Card>
        <Card title="Nach Herkunftsland"><HBars data={data.byCountry} label="country" /></Card>
      </div>
      <div className="grid g2 mt-l">
        <Card title="Top-Artikel (Umsatz gesamt)" pad={false}>
          <table className="table">
            <thead><tr><th>Artikel</th><th className="right">Einsätze</th><th className="right">Umsatz</th><th className="right">Amort.</th></tr></thead>
            <tbody>
              {data.topArticles.map((a) => (
                <tr key={a.id}><td><span className="mono muted">{a.barcode}</span> {articleLabel(a)}<div><CategoryChip name={a.category} /></div></td><td className="right">{a.rental_count}</td><td className="right">{fmtMoney(a.revenue)}</td><td className="right">{a.roi != null ? `${a.roi} %` : '–'}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="Ladenhüter (am längsten nicht verliehen)" pad={false}>
          <table className="table">
            <thead><tr><th>Artikel</th><th>Kategorie</th><th>Zuletzt verliehen</th></tr></thead>
            <tbody>
              {data.idle.map((a) => (
                <tr key={a.id}><td><span className="mono muted">{a.barcode}</span> {articleLabel(a)}</td><td>{a.category}</td><td>{a.last_rental ? fmtDate(a.last_rental) : 'noch nie'}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
      <div className="muted small mt">Tipp: Rohdaten als CSV unter Kasse, Kunden und Inventar exportierbar. <a href="#" onClick={(e) => { e.preventDefault(); api.download(`/payments/export.csv?from=${from}&to=${to}`); }}>Kassenbuch exportieren</a></div>
    </>
  );
}
