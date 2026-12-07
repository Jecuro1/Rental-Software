import { Undo2 } from 'lucide-react';
import { Avatar } from './ui.jsx';
import { fmtMoney, fmtTime, customerName } from '../lib/format.js';
import { toDate, dayDiff, dayWord, since, until } from '../lib/when.js';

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
      {/* Erreichbarkeit (bei Überfälligem gleich anrufen) – auf schmalen Bildschirmen schmaler, das volle Hotel im Tooltip */}
      <span className="td-side" title={[phone, hotel].filter(Boolean).join(' · ') || undefined}>{phone && <span>{phone}</span>}{hotel && <small>{hotel}</small>}</span>
      <button type="button" className="btn btn-sm td-act" aria-label={label} onClick={(e) => { e.stopPropagation(); go(); }}><Icon size={16} /> {action}</button>
    </div>
  );
}

/**
 * Offener Vertrag (Zeile aus /rentals?filter=open) als Rückgabe-Zeile – gleich auf der Theke („Heute“) und in der Rückgabe:
 * unter der Uhrzeit nur ein anderer Tag („gestern“, „Fr 04.12.“), „überfällig“ sagen Punkt und Satz;
 * Detail: Vertrag · offene Artikel (bei Teilrückgabe „x von y“) · offener Betrag.
 */
export function openRow(r, now) {
  const at = toDate(r.end_at);
  const late = at < now;
  const bal = r.total - r.paid;
  return {
    tone: late ? 'danger' : '',
    time: fmtTime(r.end_at),
    when: dayDiff(now, at) === 0 ? '' : dayWord(at, now),
    name: customerName(r),
    kind: late ? `Rückgabe überfällig ${since(at, now)}` : `Rückgabe ${until(at, now)}`,
    detail: [r.contract_no, r.items_out < r.items ? `${r.items_out} von ${r.items} Artikeln offen` : `${r.items_out} Artikel offen`, bal > 0.009 && `${fmtMoney(bal)} offen`].filter(Boolean).join(' · '),
    phone: r.phone,
    hotel: r.hotel,
    action: 'Rücknehmen',
    icon: Undo2,
    label: `Rücknehmen ${r.contract_no}`
  };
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
