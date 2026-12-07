import { fmtMoney } from '../lib/format.js';

/** ganze Euro, kurz: „€ 2.224“ */
const euro0 = new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 0 });
const shortMoney = (v) => euro0.format(Math.round(v));

/** 2–3 runde Hilfslinien (z.B. 1.000 / 2.000 / 3.000) */
function niceTicks(max) {
  const rough = max / 2.5;
  const mag = 10 ** Math.floor(Math.log10(rough || 1));
  const n = rough / mag;
  const step = (n < 1.5 ? 1 : n < 3.5 ? 2 : n < 7.5 ? 5 : 10) * mag;
  const ticks = [];
  for (let t = step; t < max + step && ticks.length < 4; t += step) ticks.push(t);
  return ticks;
}

/** Schlankes Säulendiagramm ohne externe Bibliothek: Grundlinie, Hilfslinien mit Beträgen, Wert über der Säule */
export function BarChart({ data, x = 'day', y = 'amount', height = 260, format = fmtMoney, labelFn }) {
  if (!data?.length) return <div className="chart-empty">Noch keine Daten</div>;
  const val = (d) => Number(d?.[y]) || 0;
  const max = Math.max(...data.map(val), 1);
  const ticks = niceTicks(max);
  const top = Math.max(max, ticks.at(-1) || 0);
  // Wert über der Säule, wenn Platz ist: wenige Tage, oder keine Nachbarsäule, oder der höchste Wert
  const showVal = (i) => val(data[i]) > 0 && (data.length <= 16 || (!(val(data[i - 1]) > 0) && !(val(data[i + 1]) > 0)) || val(data[i]) === max);
  // viele Tage: schmalere Abstände, damit die Säulen sichtbar bleiben
  const gap = data.length > 90 ? 1 : data.length > 40 ? 2 : 4;
  return (
    <div className="bchart" style={{ height }}>
      <div className="bchart-plot">
        <div className="bchart-tick base" style={{ bottom: 0 }}><span>{shortMoney(0)}</span></div>
        {ticks.map((t) => (
          <div key={t} className="bchart-tick" style={{ bottom: `${(t / top) * 100}%` }}><span>{shortMoney(t)}</span></div>
        ))}
        <div className="bchart-bars" style={{ gap }}>
          {data.map((d, i) => (
            <div key={i} className="bchart-slot" title={`${labelFn ? labelFn(d[x]) : d[x]}: ${format(val(d))}`}>
              {val(d) > 0 && (
                <i style={{ height: `${(val(d) / top) * 100}%` }}>
                  {showVal(i) && <em>{shortMoney(val(d))}</em>}
                </i>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function BarLabels({ data, x = 'day', labelFn }) {
  if (!data?.length) return null;
  const step = Math.ceil(data.length / 10);
  const last = data.length - 1;
  // jede step-te Beschriftung, vom letzten (aktuellen) Tag aus gezählt – so bleiben die Abstände gleich
  const shown = (i) => (last - i) % step === 0;
  return (
    <div className="row bar-labels">
      {data.map((d, i) => (
        <div key={i} style={{ visibility: shown(i) ? 'visible' : 'hidden' }}>
          {labelFn ? labelFn(d[x]) : d[x]}
        </div>
      ))}
    </div>
  );
}

/**
 * Horizontale Balken (z.B. Umsatz je Kategorie): Name, Anteil und Betrag in einer Zeile, darunter ein feiner Balken.
 * Farbe nur, wenn die Daten eine eigene haben (Kategorien) – sonst die Akzentfarbe.
 * all: vollständige Liste, wenn data nur die ersten Einträge zeigt – Anteile beziehen sich dann auf alle.
 */
export function HBars({ data, all = data, label = 'name', value = 'revenue', color = 'color', format = fmtMoney, empty = 'Keine Daten im Zeitraum' }) {
  if (!data?.length) return <div className="chart-empty">{empty}</div>;
  const max = Math.max(...all.map((d) => d[value] || 0), 1);
  const total = all.reduce((s, d) => s + (d[value] || 0), 0);
  return (
    <div className="hbars">
      {data.map((d, i) => (
        <div key={i} className="hb">
          <div className="hb-t">
            <span className="hb-n">{d[label]}</span>
            {total > 0 && all.length > 1 && <small>{Math.round(((d[value] || 0) / total) * 100)} %</small>}
            <b>{format(d[value])}</b>
          </div>
          <div className="bar">
            <i style={{ width: `${((d[value] || 0) / max) * 100}%`, background: d[color] || undefined }} />
          </div>
        </div>
      ))}
    </div>
  );
}
