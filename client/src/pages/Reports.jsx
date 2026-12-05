import { useState } from 'react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { fmtMoney, fmtDate, toDateInput, addDays, articleLabel } from '../lib/format.js';
import { Card, Input, Spinner, CategoryChip, TB } from '../components/ui.jsx';
import { BarChart3, Download, Euro, FileText, Calculator, CalendarClock, Layers, Tags, Users, Globe, Trophy, Archive } from 'lucide-react';
import { BarChart, BarLabels, HBars } from '../components/Charts.jsx';
import { TYPE_LABEL } from './Cash.jsx';

export default function Reports() {
  const [from, setFrom] = useState(toDateInput(addDays(new Date(), -30)));
  const [to, setTo] = useState(toDateInput(new Date()));
  const { data } = useApi('/reports', { from, to }, ['payments']);
  const { data: cats } = useApi('/categories', null, ['categories']);
  const preset = (days) => { setFrom(toDateInput(addDays(new Date(), -days))); setTo(toDateInput(new Date())); };
  // nur Anzeige: welcher Schnellzeitraum entspricht gerade Von/Bis?
  const isPreset = (days) => to === toDateInput(new Date()) && from === toDateInput(addDays(new Date(), -days));
  if (!data) return <Spinner />;
  const t = data.totals;
  // Kategoriefarben aus den Stammdaten (auch für Kategorien ohne Umsatz im Zeitraum)
  const catColor = Object.fromEntries([...(cats || []), ...(data.byCategory || [])].filter((c) => c.color).map((c) => [c.name, c.color]));
  // alle Tage des Zeitraums anzeigen (auch umsatzlose)
  const byDay = [];
  const amounts = Object.fromEntries(data.byDay.map((d) => [d.day, d.amount]));
  for (let d = new Date(data.from + 'T12:00'), end = new Date(data.to + 'T12:00'); d <= end && byDay.length < 400; d.setDate(d.getDate() + 1)) {
    const k = toDateInput(d);
    byDay.push({ day: k, amount: amounts[k] || 0 });
  }

  return (
    <div className="page">
      <div className="toolbar">
        <span className="title"><BarChart3 size={18} /> Statistik</span>
        <div className="vsep" />
        <span className="muted small">Von</span>
        <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 140 }} />
        <span className="muted small">bis</span>
        <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 140 }} />
        <div className="segmented">
          <button className={isPreset(0) ? 'active' : ''} onClick={() => preset(0)}>Heute</button>
          <button className={isPreset(7) ? 'active' : ''} onClick={() => preset(7)}>7 Tage</button>
          <button className={isPreset(30) ? 'active' : ''} onClick={() => preset(30)}>30 Tage</button>
          <button className={isPreset(180) ? 'active' : ''} onClick={() => preset(180)}>Saison</button>
        </div>
        <div className="grow" />
        <TB icon={Download} onClick={() => api.download(`/payments/export.csv?from=${from}&to=${to}`)}>Kassenbuch CSV</TB>
      </div>
      <div className="stat-row">
        {/* Kennzahlen: neutrale Symbolkachel wie in den Kartenköpfen, die große Zahl trägt die Hierarchie */}
        <div className="stat-box"><span>Mietumsatz (Verträge)</span><b>{fmtMoney(t.revenue)}</b><i className="card-ico"><Euro size={15} strokeWidth={2} /></i></div>
        <div className="stat-box"><span>Verträge</span><b>{t.rentals}</b><i className="card-ico"><FileText size={15} strokeWidth={2} /></i></div>
        <div className="stat-box"><span>Ø Vertragswert</span><b>{fmtMoney(t.avg_value)}</b><i className="card-ico"><Calculator size={15} strokeWidth={2} /></i></div>
        <div className="stat-box"><span>Ø Mietdauer</span><b>{String(t.avg_days ?? '–').replace('.', ',')} Tage</b><i className="card-ico"><CalendarClock size={15} strokeWidth={2} /></i></div>
      </div>
      <div className="grid" style={{ gridTemplateColumns: '2fr 1fr' }}>
        <Card title="Einnahmen pro Tag (alle Bereiche)" icon={BarChart3}>
          <BarChart data={byDay} height={200} labelFn={(d) => d.slice(8, 10) + '.' + d.slice(5, 7)} />
          <BarLabels data={byDay} labelFn={(d) => d.slice(8, 10) + '.' + d.slice(5, 7)} />
        </Card>
        <Card title="Einnahmen nach Bereich" icon={Layers}>
          <HBars data={data.byType.map((x) => ({ name: TYPE_LABEL[x.ref_type] || x.ref_type, revenue: x.amount }))} />
        </Card>
      </div>
      <div className="grid g3">
        <Card title="Umsatz je Kategorie" icon={Tags}><HBars data={data.byCategory} /></Card>
        <Card title="Nach Mitarbeiter" icon={Users}><HBars data={data.byUser} /></Card>
        <Card title="Nach Herkunftsland" icon={Globe}><HBars data={data.byCountry} label="country" /></Card>
      </div>
      <div className="grid g2">
        <Card title="Top-Artikel (Umsatz gesamt)" icon={Trophy} pad={false}>
          <table className="table">
            <thead><tr><th>Artikel</th><th>Kategorie</th><th className="num">Einsätze</th><th className="num">Umsatz</th><th className="num">Amort.</th></tr></thead>
            <tbody>
              {data.topArticles.map((a) => (
                <tr key={a.id}>
                  <td className="ellipsis rep-art" title={articleLabel(a)}><span className="col-barcode">{a.barcode}</span> <span className="col-article">{articleLabel(a)}</span></td>
                  <td><CategoryChip name={a.category} color={catColor[a.category]} /></td>
                  <td className="num">{a.rental_count}</td><td className="num strong">{fmtMoney(a.revenue)}</td><td className="num">{a.roi != null ? `${a.roi} %` : <span className="dash">–</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="Ladenhüter (am längsten nicht verliehen)" icon={Archive} pad={false}>
          <table className="table">
            <thead><tr><th>Artikel</th><th>Kategorie</th><th>Zuletzt verliehen</th></tr></thead>
            <tbody>
              {data.idle.map((a) => (
                <tr key={a.id}>
                  <td className="ellipsis rep-art" title={articleLabel(a)}><span className="col-barcode">{a.barcode}</span> <span className="col-article">{articleLabel(a)}</span></td>
                  <td><CategoryChip name={a.category} color={catColor[a.category]} /></td>
                  <td className={a.last_rental ? '' : 'muted'}>{a.last_rental ? fmtDate(a.last_rental) : 'noch nie'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
}
