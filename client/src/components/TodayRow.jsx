import { Avatar } from './ui.jsx';

/**
 * Eine Zeile der Tageslisten (Theke „Heute“, Rückgabe „Offene Verträge“):
 * Uhrzeit (darunter nur ein anderer Tag bzw. „in Arbeit“), Status-Punkt, Avatar, Name + Statuszeile, rechts (breit) Erreichbarkeit und eine ruhige Aktion.
 */
export default function TodayRow({ tone, time, when, name, kind, detail, phone, hotel, action, icon: Icon, go, quiet, label }) {
  return (
    <div className={`td-row ${tone ? `is-${tone}` : ''} ${quiet ? 'quiet' : ''}`} onClick={go}>
      <span className="td-time"><b>{time}</b>{when && <span>{when}</span>}</span>
      <i className="td-dot" />
      <Avatar name={name} size={38} />
      <span className="td-main">
        <b>{name}</b>
        <span><em>{kind}</em> · {detail}</span>
      </span>
      {/* breite Bildschirme: Erreichbarkeit (bei Überfälligem gleich anrufen) */}
      <span className="td-side">{phone && <span>{phone}</span>}{hotel && <small>{hotel}</small>}</span>
      <button type="button" className="btn btn-sm td-act" aria-label={label} onClick={(e) => { e.stopPropagation(); go(); }}><Icon size={16} /> {action}</button>
    </div>
  );
}

/** ↓ aus dem leeren großen Feld springt auf den ersten Knopf der Liste */
export function intoRows(e) {
  if (e.key !== 'ArrowDown' || e.currentTarget.value) return false;
  const b = document.querySelector('.td-act');
  if (!b) return false;
  e.preventDefault();
  b.focus();
  return true;
}

/** ↑/↓ zwischen den Knöpfen der Liste, ↑ in der ersten Zeile zurück ins große Feld */
export function rowKeys(e, backTo) {
  if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return;
  const btns = [...e.currentTarget.querySelectorAll('.td-act')];
  const i = btns.indexOf(document.activeElement);
  if (i < 0) return;
  e.preventDefault();
  if (e.key === 'ArrowUp' && i === 0) return backTo();
  btns[Math.max(0, Math.min(btns.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
}
