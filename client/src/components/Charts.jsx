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
export function BarChart({ data, x = 'day', y = 'amount', height = 260, color = 'var(--primary)', format = fmtMoney, labelFn }) {
  if (!data?.length) return <div className="empty">Noch keine Daten</div>;
  const val = (d) => Number(d?.[y]) || 0;
  const max = Math.max(...data.map(val), 1);
  const ticks = niceTicks(max);
  const top = Math.max(max, ticks.at(-1) || 0);
  // Wert über der Säule, wenn Platz ist: wenige Tage, oder keine Nachbarsäule, oder der höchste Wert
  const showVal = (i) => val(data[i]) > 0 && (data.length <= 16 || (!(val(data[i - 1]) > 0) && !(val(data[i + 1]) > 0)) || val(data[i]) === max);
  return (
    <div className="bchart" style={{ height }}>
      <div className="bchart-plot">
        <div className="bchart-tick base" style={{ bottom: 0 }}><span>{shortMoney(0)}</span></div>
        {ticks.map((t) => (
          <div key={t} className="bchart-tick" style={{ bottom: `${(t / top) * 100}%` }}><span>{shortMoney(t)}</span></div>
        ))}
        <div className="bchart-bars">
          {data.map((d, i) => (
            <div key={i} className="bchart-slot" title={`${labelFn ? labelFn(d[x]) : d[x]}: ${format(val(d))}`}>
              {val(d) > 0 && (
                <i style={{ height: `${(val(d) / top) * 100}%`, background: color }}>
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
        <div key={i} className="muted small" style={{ flex: 1, textAlign: 'center', visibility: shown(i) ? 'visible' : 'hidden' }}>
          {labelFn ? labelFn(d[x]) : d[x]}
        </div>
      ))}
    </div>
  );
}

/** Horizontale Balken (z.B. Umsatz je Kategorie) */
export function HBars({ data, label = 'name', value = 'revenue', color = 'color', format = fmtMoney }) {
  const max = Math.max(...data.map((d) => d[value] || 0), 1);
  return (
    <div className="col gap">
      {data.map((d, i) => (
        <div key={i}>
          <div className="row between small">
            <span className="strong">{d[label]}</span>
            <span>{format(d[value])}</span>
          </div>
          <div className="bar mt" style={{ marginTop: 5 }}>
            <i style={{ width: `${((d[value] || 0) / max) * 100}%`, background: d[color] || 'var(--primary)' }} />
          </div>
        </div>
      ))}
    </div>
  );
}
