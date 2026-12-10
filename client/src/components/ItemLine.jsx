import { Check, Wrench } from 'lucide-react';
import { fmtMoney } from '../lib/format.js';
import { stamp, toDate } from '../lib/when.js';
import { CatSquare } from './CatIcon.jsx';

/**
 * Artikel eines Vertrags nach Personen (Reihenfolge wie im Vertrag).
 * keepEmpty: auch Personen ohne Artikel (Vertragsdetail – Maße bleiben sichtbar).
 */
export function groupByPerson(r, keepEmpty = false) {
  if (!r) return [];
  const items = r.items || [];
  const persons = r.persons || [];
  const g = persons.map((p) => ({ id: p.id, name: p.name || 'Person', person: p, items: items.filter((i) => i.person_id === p.id) }));
  const rest = items.filter((i) => !persons.some((p) => p.id === i.person_id));
  if (rest.length) g.push({ id: 0, name: persons.length ? 'Weitere Artikel' : 'Artikel', person: null, items: rest });
  return keepEmpty ? g : g.filter((x) => x.items.length);
}

/** zurück mehr als 15 Min. vor dem Abschluss – also bei einem früheren Besuch (Teilrückgabe) */
const earlier = (at, closedAt) => !closedAt || toDate(closedAt) - toDate(at) > 15 * 60000;

/**
 * Eine Vertragsposition (Rückgabe, Vertragsdetail): Haken-Kreis · Symbol · Kategorie · Modell + Größe · Barcode · Zustand [· Preis].
 * Der Haken-Kreis nimmt den Artikel zurück (falls onReturn), „Zurück“ und weitere Aktionen erscheinen bei Hover/Fokus.
 * quiet: Vertrag ist ganz zurück (Rückgabe fertig) – das sagen Kopf und Kasse schon; die Zeile zeigt dann nur den Haken
 * und gedämpft die Uhrzeit, mit closedAt (Abschluss) nur bei Artikeln, die bei einem früheren Besuch zurückkamen.
 */
export default function ItemLine({ it, now, onReturn, busy, flash, price, actions, quiet, closedAt }) {
  const done = !!it.returned_at;
  const model = [it.brand, it.model].filter(Boolean).join(' ');
  const size = [it.length_cm && `${it.length_cm} cm`, it.size].filter(Boolean).join(' · ');
  const back = onReturn && !done ? () => onReturn(it) : null;
  return (
    <div className={`il ${done ? 'done' : ''} ${flash ? 'flash' : ''} ${price != null ? 'with-price' : actions ? 'with-acts' : ''}`} data-il={it.id}>
      {back ? (
        <button type="button" className="il-check" disabled={busy} onClick={back} title="Zurücknehmen" aria-label={`${it.barcode} zurücknehmen`}><Check size={14} strokeWidth={3} /></button>
      ) : (
        <span className={`il-check ${done ? 'on' : ''}`}><Check size={14} strokeWidth={3} /></span>
      )}
      <CatSquare name={it.category_name} color={it.category_color} />
      <span className="ln-cat">{it.category_name}</span>
      <span className="ln-art"><b>{model || it.category_name}</b>{size && <span className="ln-size"> · {size}</span>}</span>
      {it.damage_note ? <span className="pill warn il-dmg" title={it.damage_note}><Wrench size={12} /> {it.damage_note}</span> : <span />}
      <span className="ln-code">{it.barcode}</span>
      <span className="il-state">
        {done && quiet ? (
          earlier(it.returned_at, closedAt) && <span className="il-at" title={`zurück ${stamp(it.returned_at, now)} – vor dem Abschluss`}>{stamp(it.returned_at, now)}</span>
        ) : done ? (
          <span className="ok-txt">zurück {stamp(it.returned_at, now)}</span>
        ) : (
          <>
            {actions}
            {back && <button type="button" className="il-act" disabled={busy} onClick={back}>Zurück</button>}
          </>
        )}
      </span>
      {price != null && <span className="il-price">{fmtMoney(price)}</span>}
    </div>
  );
}
