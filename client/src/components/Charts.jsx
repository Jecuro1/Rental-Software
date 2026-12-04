import { fmtMoney } from '../lib/format.js';

/** Schlankes Balkendiagramm ohne externe Bibliothek */
export function BarChart({ data, x = "day", y = "amount", height = 260, color = 'var(--primary)', format = fmtMoney, labelFn }) {
  if (!data?.length) return <div className="empty">Noch keine Daten</div>;
  const max = Math.max(...data.map((d) => d[y]), 1);
  const w = 100 / data.length;
  return (
    <svg className="chart" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" style={{ height }}>
      {data.map((d, i) => {
        const h = ((d[y] || 0) / max) * (height - 34);
        return (
          <g key={i}>
            <title>{`${labelFn ? labelFn(d[x]) : d[x]}: ${format(d[y])}`}</title>
            <rect x={i * w + w * 0.18} y={height - 20 - h} width={w * 0.64} height={Math.max(h, 0.5)} rx="0.8" fill={color} opacity={i === data.length - 1 ? 1 : 0.75} />
          </g>
        );
      })}
    </svg>
  );
}

export function BarLabels({ data, x = 'day', labelFn }) {
  if (!data?.length) return null;
  const step = Math.ceil(data.length / 10);
  return (
    <div className="row" style={{ marginTop: -18 }}>
      {data.map((d, i) => (
        <div key={i} className="muted small" style={{ flex: 1, textAlign: 'center', visibility: i % step ? 'hidden' : 'visible' }}>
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
