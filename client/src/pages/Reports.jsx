import { useState } from 'react';
import { Download } from 'lucide-react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/hooks.js';
import { useFKeys } from '../lib/fkeys.jsx';
import { fmtMoney, fmtDate, toDateInput, addDays } from '../lib/format.js';
import { dayDiff, toDate, useNow } from '../lib/when.js';
import { Card, Spinner, CategoryChip, Segmented } from '../components/ui.jsx';
import { RangeChip, rangeLabel, listStamp } from '../components/ListKit.jsx';
import { BarChart, BarLabels, HBars } from '../components/Charts.jsx';
import CatIcon from '../components/CatIcon.jsx';
import { COUNTRIES } from '../components/CustomerModal.jsx';
import { TYPE_LABEL } from './Cash.jsx';

/** Schnellwahl: n Tage bis heute */
const SEGS = [['0', 'Heute'], ['7', '7 Tage'], ['30', '30 Tage'], ['180', 'Saison']];
const COUNTRY = Object.fromEntries(COUNTRIES);
const SHORT = 10; // Tabellen zeigen zuerst 10 Zeilen
const SHORT_CAT = 6; // Kategorien neben dem Tagesdiagramm: zuerst 6 (gleiche Höhe wie das Diagramm)
const LIMIT = 25; // Serverlimit /reports für Top-Artikel und Ladenhüter – volle Liste heißt nicht „alle“

const span = (days) => [toDateInput(addDays(new Date(), -days)), toDateInput(new Date())];
const artName = (a) => [a.brand, a.model].filter(Boolean).join(' ') || a.category;
const artSub = (a) => [a.barcode && `Nr. ${a.barcode}`, a.length_cm ? `${a.length_cm} cm` : '', a.size].filter(Boolean).join(' · ');

export default function Reports() {
  const now = useNow();
  const [[from, to], setRange] = useState(() => span(30));
  const [rangeOpen, setRangeOpen] = useState(false);
  const [more, setMore] = useState({});
  const { data } = useApi('/reports', { from, to }, ['payments']);
  const { data: cats } = useApi('/categories', null, ['categories']);
  useFKeys({ F12: { label: 'Zeitraum', fn: () => setRangeOpen((v) => !v) } });
  const seg = SEGS.find(([d]) => { const [a, b] = span(Number(d)); return a === from && b === to; })?.[0];

  const head = (
    <div className="toolbar">
      <span className="title">Statistik</span>
      <Segmented value={seg || ''} onChange={(d) => setRange(span(Number(d)))} items={SEGS.map(([d, l]) => [d, l])} />
      <RangeChip from={from} to={to} onChange={(f, t) => setRange([f, t])} open={rangeOpen} setOpen={setRangeOpen} title="Auswertung im Zeitraum" fixed label={seg ? '' : rangeLabel(from, to)} />
      <div className="tb-spacer" />
      <button type="button" className="btn btn-head" onClick={() => api.download(`/payments/export.csv?from=${from}&to=${to}`)}><Download size={17} /> Kassenbuch als CSV</button>
    </div>
  );
  if (!data) return <div className="page fill">{head}<Spinner /></div>;

  const t = data.totals;
  // Top-Artikel nur mit Umsatz – sonst füllt die Liste mit nie verliehenen Artikeln auf (die zugleich Ladenhüter sind)
  const top = data.topArticles.filter((a) => a.revenue > 0);
  // Kategoriefarben aus den Stammdaten (auch für Kategorien ohne Umsatz im Zeitraum)
  const catColor = Object.fromEntries([...(cats || []), ...(data.byCategory || [])].filter((c) => c.color).map((c) => [c.name, c.color]));
  // alle Tage des Zeitraums anzeigen (auch umsatzlose)
  const byDay = [];
  const amounts = Object.fromEntries(data.byDay.map((d) => [d.day, d.amount]));
  for (let d = new Date(data.from + 'T12:00'), end = new Date(data.to + 'T12:00'); d <= end && byDay.length < 400; d.setDate(d.getDate() + 1)) {
    const k = toDateInput(d);
    byDay.push({ day: k, amount: amounts[k] || 0 });
  }
  const income = byDay.reduce((s, d) => s + d.amount, 0);
  const dm = (d) => `${d.slice(8, 10)}.${d.slice(5, 7)}.`;
  const period = data.from === data.to ? fmtDate(data.from) : `${fmtDate(data.from)} – ${fmtDate(data.to)}`;
  const cut = (key, list, n = SHORT) => (more[key] ? list : list.slice(0, n));
  const moreBtn = (key, list, n = SHORT) => list.length > n && (
    <button type="button" className="link-btn rep-more" onClick={() => setMore({ ...more, [key]: !more[key] })}>{more[key] ? 'Weniger zeigen' : `Weitere ${list.length - n} zeigen`}</button>
  );
  // Amortisation gibt es nur bei Artikeln mit Einkaufspreis – ohne solche bleibt die Spalte weg
  const hasRoi = top.some((a) => a.roi != null);
  const ago = (at) => {
    const d = dayDiff(toDate(at), now);
    return d <= 0 ? 'heute' : d === 1 ? 'gestern' : `vor ${d} Tagen`;
  };

  return (
    <div className="page fill">
      {head}
      {/* Karten scrollen unter dem stehenden Kopf – ohne Fade: eine Maske machte die Glaskarten am Rand durchsichtig */}
      <div className="rep-body">
        <section className="kpi-strip surface">
          <div className="kpi"><span>Mietumsatz</span><b>{bigMoney(t.revenue)}</b><small>Verleihe mit Beginn im Zeitraum</small></div>
          <div className="kpi"><span>Verleihe</span><b>{t.rentals}</b><small>{period}</small></div>
          <div className="kpi"><span>Ø Wert</span><b>{bigMoney(t.avg_value)}</b><small>je Verleih</small></div>
          <div className="kpi"><span>Ø Mietdauer</span><b>{String(t.avg_days ?? '–').replace('.', ',')} <em>Tage</em></b><small>je Verleih</small></div>
        </section>

        <div className="rep-grid rep-2">
          <Card title={<>Einnahmen pro Tag <span className="head-sub muted">{fmtMoney(income)} · alle Bereiche</span></>}>
            <BarChart data={byDay} height={210} labelFn={dm} />
            <BarLabels data={byDay} labelFn={dm} />
          </Card>
          <Card title="Mietumsatz je Kategorie">
            <HBars data={cut('cat', data.byCategory, SHORT_CAT)} all={data.byCategory} />
            {moreBtn('cat', data.byCategory, SHORT_CAT)}
          </Card>
        </div>
        {/* drei kleine Karten gleich hoch nebeneinander */}
        <div className="rep-grid rep-3">
          <Card title="Einnahmen nach Bereich">
            <HBars data={data.byType.map((x) => ({ name: TYPE_LABEL[x.ref_type] || x.ref_type, revenue: x.amount }))} />
          </Card>
          <Card title="Mietumsatz je Mitarbeiter"><HBars data={data.byUser} /></Card>
          <Card title="Mietumsatz je Herkunftsland"><HBars data={data.byCountry.map((x) => ({ ...x, name: COUNTRY[x.country] || x.country }))} /></Card>
        </div>
        <div className="rep-grid rep-2e">
          <Card title={<>Top-Artikel <span className="head-sub muted">{top.length >= LIMIT ? `die ${LIMIT} umsatzstärksten seit Anschaffung` : 'Umsatz seit Anschaffung'}</span></>} pad={false}>
            <table className="table t2 lst-table">
              <thead><tr><th className="col-grow">Artikel</th><th>Kategorie</th><th className="num">Einsätze</th><th className="num">Umsatz</th>{hasRoi && <th className="num" title="Umsatz im Verhältnis zum Einkaufspreis">Amort.</th>}</tr></thead>
              <tbody>
                {cut('top', top).map((a) => (
                  <tr key={a.id}>
                    <td className="cl-flex"><ArtCell a={a} /></td>
                    <td className="nowrap"><CategoryChip name={a.category} color={catColor[a.category]} dot /></td>
                    <td className="num">{a.rental_count}</td>
                    <td className="num strong">{fmtMoney(a.revenue)}</td>
                    {hasRoi && <td className="num">{a.roi != null ? `${a.roi} %` : <span className="dash">–</span>}</td>}
                  </tr>
                ))}
                {!top.length && <tr className="empty-row slim"><td colSpan={hasRoi ? 5 : 4}>Noch kein Umsatz</td></tr>}
              </tbody>
            </table>
            {moreBtn('top', top)}
          </Card>
          <Card title={<>Ladenhüter <span className="head-sub muted">{data.idle.length >= LIMIT ? `die ${LIMIT} am längsten nicht verliehenen` : 'am längsten nicht verliehen'}</span></>} pad={false}>
            <table className="table t2 lst-table">
              <thead><tr><th style={{ width: '50%' }}>Artikel</th><th>Kategorie</th><th className="num">Zuletzt verliehen</th></tr></thead>
              <tbody>
                {cut('idle', data.idle).map((a) => (
                  <tr key={a.id}>
                    <td className="cl-flex"><ArtCell a={a} /></td>
                    <td className="nowrap"><CategoryChip name={a.category} color={catColor[a.category]} dot /></td>
                    <td className="num nowrap">
                      {a.last_rental ? <><span className="c2-main">{ago(a.last_rental)}</span><span className="c2-sub">{listStamp(a.last_rental, now, false)}</span></> : <span className="muted">noch nie</span>}
                    </td>
                  </tr>
                ))}
                {!data.idle.length && <tr className="empty-row slim"><td colSpan={3}>Alle Artikel sind unterwegs</td></tr>}
              </tbody>
            </table>
            {moreBtn('idle', data.idle)}
          </Card>
        </div>
      </div>
    </div>
  );
}

/** großer Betrag: das €-Zeichen kleiner (60 %), die Zahl trägt */
function bigMoney(v) {
  const s = fmtMoney(v);
  return s.startsWith('€') ? <><span className="cur">€</span>{s.slice(1)}</> : s;
}

function ArtCell({ a }) {
  return (
    <div className="who">
      <span className="hist-ico"><CatIcon name={a.category} size={18} /></span>
      <div className="who-t">
        <b className="c2-main">{artName(a)}</b>
        <span className="c2-sub">{artSub(a)}</span>
      </div>
    </div>
  );
}
