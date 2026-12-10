/**
 * Altverträge im Positionsraster (SPEC §3.2/§3.3, DESIGN §1.7/§2.6): je Vertrag eine rowgroup mit klebendem Vertragskopf
 * (contract_no · ausgegeben · überfällig seit … · Fortschritt „x von y zurück“ · Geld · Kaution · „Alle zurück“ · „⋯“) und
 * darunter die Positionen „verliehen“ / „zurück HH:MM“. Geschlossene Verträge nur mit Saldo/Kaution zeigen nur den Kopf.
 * Der Kopf ist eine Zeile ohne gridcell (role=rowheader), damit Tests nur Positionszeilen zählen.
 * Aktionen gehen als onRow(action, row) / onHead(action, rental) an den Bildschirm – hier wird nichts gebucht.
 */
import { Fragment } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { fmtMoney, fmtTime, fmtDin, fmtPct } from '../../lib/format.js';
import { shortDay, toDate, dayDiff, isoDay } from '../../lib/when.js';
import { rowFlags, personInitials } from '../../lib/rental/model.js';
import { Popover } from '../../components/ui.jsx';
import CatIcon from '../../components/CatIcon.jsx';
import { openItems, balanceOf, depositOpen, depositShort, isOpen, itemLabel } from '../contracts.js';
import { hasDeposit } from '../../components/rental/leftOpen.js';
import { firstName } from './FormBand.jsx';

const when = (v) => (v ? `${shortDay(toDate(v))} ${fmtTime(v)}` : '–');
const dm = (v) => toDate(v).toLocaleDateString('de-AT', { day: '2-digit', month: '2-digit' });
const isToday = (v, now = new Date()) => !!v && isoDay(toDate(v)) === isoDay(now);

/** Personenfarbe 1–6 nach Reihenfolge in der Gruppe (DESIGN-B §1.5; Gruppenleiter = 1) */
export const pcOf = (i) => String((Math.max(0, i) % 6) + 1);

/** Statusspalte: nur ein Symbol (Form + Farbe), das Wort steht in aria-label und title (DESIGN-B §3.5) */
export function StCell({ st, label }) {
  return (
    <span className="dk-td dk-c-st" role="gridcell" aria-label={label} title={label}>
      <i className="dk-sym" data-st={st} aria-hidden="true" />
    </span>
  );
}

/** Zeilen der angezeigten Altverträge: Kopf + (bei 'full') Positionen in Serverreihenfolge */
export function contractRows(shown) {
  const rows = [];
  for (const { rental: r, mode } of shown) {
    rows.push({ kind: 'head', key: `h${r.id}`, r, mode });
    if (mode !== 'full') continue;
    for (const it of r.items || []) rows.push({ kind: it.returned_at ? 'back' : 'out', key: `o${it.id}`, r, it });
  }
  return rows;
}

/** Text der Statuszelle „zurück 14:22“ (heute) bzw. „zurück 05.12.“ */
export const backText = (at) => (isToday(at) ? `zurück ${fmtTime(at)}` : `zurück ${dm(at)}`);

/** Person der Position (rental.persons), sonst „Weitere Artikel“ */
export const personOf = (r, it) => r.persons?.find((p) => p.id === it.person_id) || null;

/**
 * Menüpunkte einer Positionszeile (§3.2) – gesperrte Punkte bleiben sichtbar mit Grund (G11).
 * ctx: { manager, reissued (Set) }. Ergebnis [{ key, label, reason?, danger? }].
 */
export function rowActions(row, { manager, reissued }) {
  const { r, it } = row;
  const flags = rowFlags(it, r, reissued);
  const lead = manager ? null : 'Nur Leitung';
  const p = personOf(r, it);
  const hasDin = !!p && (r.items || []).some((x) => x.person_id === p.id && x.needs_din);
  if (row.kind === 'out') {
    const open = isOpen(r);
    return [
      { key: 'return', label: 'Zurück', reason: open ? null : 'Verleih ist nicht offen' },
      { key: 'damage', label: 'Zurück mit Schaden …', reason: open ? null : 'Verleih ist nicht offen' },
      { key: 'swap', label: 'Tauschen', reason: open ? null : 'Verleih ist nicht offen' },
      { key: 'din', label: 'Z-Wert korrigieren', reason: hasDin ? null : 'Kein Z-Wert nötig' },
      { key: 'person', label: 'Person übernehmen' },
      { key: 'price', label: 'Preis ändern', reason: lead },
      {
        key: 'remove',
        label: 'Position stornieren',
        danger: true,
        reason: lead || (it.swapped_from ? 'Getauschte Position' : !isToday(it.issued_at) ? 'Nur am Ausgabetag' : null)
      }
    ];
  }
  const today = isToday(it.returned_at);
  return [
    {
      key: 'reissue',
      label: 'Rückgabe irrtümlich – wieder ausgeben',
      reason: flags.reissued ? 'Schon wieder ausgegeben' : flags.swapped ? 'Getauschte Position' : flags.damage ? 'Mit Schaden zurück' : !today ? 'Nur am Rückgabetag' : r.status === 'cancelled' ? 'Verleih storniert' : null
    },
    {
      key: 'credit',
      label: 'Gutschrift vorzeitige Rückgabe',
      reason: flags.swapped ? 'Getauschte Position' : flags.reissued ? 'Wieder ausgegeben' : !(Number(it.price) > 0) ? 'Preis ist 0' : null
    },
    { key: 'price', label: 'Preis ändern', reason: lead },
    { key: 'person', label: 'Person übernehmen' },
    { key: 'open', label: 'Verleih öffnen' }
  ];
}

/** Menüpunkte des Vertragskopfs (§3.2) */
export function headActions(r, { late, waived }) {
  const open = isOpen(r);
  const n = openItems(r).length;
  const lateOn = Number(r.late_fee) > 0 || (late != null && late > 0);
  return [
    { key: 'all', label: 'Alle zurück', reason: open && n ? null : 'Keine offenen Geräte' },
    { key: 'extend', label: 'Verlängern', reason: open && n ? null : 'Verleih ist nicht offen' },
    { key: 'waive', label: 'Verspätung erlassen', reason: waived ? 'Schon erlassen' : lateOn ? null : 'Keine Verspätung' },
    { key: 'adjust', label: 'Anpassen', reason: r.status === 'cancelled' ? 'Verleih storniert' : null },
    { key: 'dup', label: 'Verleihschein Duplikat' },
    { key: 'open', label: 'Verleih öffnen' }
  ];
}

function Menu({ open, setOpen, items, onPick, label = 'Aktionen' }) {
  return (
    <span className="pop-anchor">
      <button type="button" tabIndex={-1} className="dk-rowact" aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpen(!open); }}>
        <MoreHorizontal size={16} />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} align="right" width={300} className="dk-menu">
        {items.map((a) => (
          <button key={a.key} type="button" className={`menu-row ${a.danger ? 'danger' : ''}`} disabled={!!a.reason} title={a.reason || undefined}
            onClick={(e) => { e.stopPropagation(); setOpen(false); onPick(a.key); }}>
            {a.label}{a.reason ? <small className="dk-why">{a.reason}</small> : null}
          </button>
        ))}
      </Popover>
    </span>
  );
}

/** Vertragskopf */
export function HeadRow({ row, sel, onSelect, onKey, menuOpen, setMenu, late, waived, onHead, narrow, now = new Date() }) {
  const { r, mode } = row;
  const items = r.items || [];
  const back = items.filter((i) => i.returned_at).length;
  const open = isOpen(r);
  const over = open && openItems(r).length > 0 && toDate(r.end_at) < now;
  const bal = balanceOf(r);
  const lateBooked = Number(r.late_fee) || 0;
  const dep = hasDeposit(r);
  const actions = headActions(r, { late, waived });
  const canAll = !actions[0].reason;
  // Geld rechts (DESIGN 2.7): gebuchte Verspätung · kommende (≈ +, Bernstein) · Saldo · Kaution – mit Trennpunkten
  const amounts = [
    lateBooked > 0.009 && <span className="dk-amt dk-late">Verspätung {fmtMoney(lateBooked)}</span>,
    late != null && late > 0.009 && !waived && <span className="dk-amt dk-late-soon" title="Verspätung bei Rückgabe jetzt (Schätzung, noch nicht gebucht)">≈ + {fmtMoney(late)} Verspätung</span>,
    waived && <span className="dk-amt dk-mut">Verspätung erlassen</span>,
    r.status !== 'cancelled' && (bal > 0.009 ? <span className="dk-amt sum dk-owe">{fmtMoney(bal)} offen</span> : bal < -0.009 ? <span className="dk-amt sum dk-credit-v">Guthaben {fmtMoney(-bal)}</span> : <span className="dk-amt dk-ok">bezahlt</span>),
    dep && <span className={`dk-amt ${depositOpen(r) ? 'dk-dep' : 'dk-mut'}`}>{depositOpen(r) ? `${depositShort(r)} hinterlegt` : 'Kaution zurückgegeben'}</span>
  ].filter(Boolean);
  return (
    <div className={`dk-sec dk-sec-old ${mode === 'head' ? 'dk-sec-only' : ''}`} data-row={row.key} data-over={over || undefined} role="row" aria-selected={sel} tabIndex={sel ? 0 : -1}
      onClick={onSelect} onDoubleClick={() => setMenu(true)} onKeyDown={onKey} title={`${r.contract_no} · ${r.status === 'cancelled' ? 'storniert' : open ? 'offen' : 'abgeschlossen'}`}>
      <div className="dk-sec-in" role="rowheader">
        <b>{r.contract_no}</b>
        {!narrow && <span className="dk-mut">ausgegeben {when(r.start_at)}</span>}
        {r.status === 'cancelled' ? <span className="dk-tag danger">storniert</span>
          : over ? <span className="dk-tag danger">überfällig seit {when(r.end_at)}</span>
            : open ? <span className="dk-mut">bis {when(r.end_at)}</span> : <span className="dk-tag">abgeschlossen</span>}
        {items.length > 0 && (
          <span className="dk-prog" title={`${back} von ${items.length} zurück`}>
            <i className="dk-prog-bar" aria-hidden="true"><i style={{ width: `${Math.round((back / items.length) * 100)}%` }} /></i>
            {back} von {items.length} zurück
          </span>
        )}
        <span className="dk-sp" />
        {amounts.map((a, i) => <Fragment key={i}>{i > 0 && <i className="dk-dot" aria-hidden="true" />}{a}</Fragment>)}
        {canAll && (
          <button type="button" tabIndex={-1} className="dk-sec-btn" onClick={(e) => { e.stopPropagation(); onHead('all', r); }}>Alle zurück</button>
        )}
        <Menu open={menuOpen} setOpen={setMenu} items={actions} onPick={(k) => onHead(k, r)} label={`Aktionen ${r.contract_no}`} />
      </div>
    </div>
  );
}

/** Positionszeile „verliehen“ / „zurück“ */
export function OldRow({ row, sel, onSelect, onKey, menuOpen, setMenu, flash, manager, reissued, onRow, now = new Date() }) {
  const { r, it } = row;
  const p = personOf(r, it);
  const name = p?.name || 'Weitere Artikel';
  // Kürzel wie die Personen-Chips (personInitials): gleiche Anfangsbuchstaben im selben Verleih → zwei Buchstaben
  const pIdx = p ? r.persons.indexOf(p) : -1;
  const ini = (p && personInitials(r.persons)[pIdx]) || name.trim().charAt(0).toUpperCase();
  const flags = rowFlags(it, r, reissued);
  const out = row.kind === 'out';
  const over = out && isOpen(r) && toDate(r.end_at) < now;
  const overDays = over ? Math.max(1, dayDiff(toDate(r.end_at), now)) : 0;
  const model = [it.brand, it.model].filter(Boolean).join(' ');
  const size = [it.length_cm && `${it.length_cm} cm`, it.size].filter(Boolean).join(' · ');
  const st = out ? 'verliehen' : backText(it.returned_at);
  return (
    <div className="dk-row" data-st={out ? 'out' : 'back'} data-row={row.key} role="row" aria-selected={sel} tabIndex={sel ? 0 : -1}
      onClick={onSelect} onDoubleClick={() => setMenu(true)} onKeyDown={onKey} title={`${it.barcode} · ${model || it.category_name} · ${r.contract_no}`}>
      <StCell st={out ? (over ? 'overdue' : 'out') : 'back'} label={st} />
      <span className="dk-td dk-per" role="gridcell"><span className="dk-ini" data-pc={p ? pcOf(pIdx) : '0'}>{ini}</span><span className="dk-ell" title={name}>{p ? firstName(name) : name}</span></span>
      <span className="dk-td dk-code" role="gridcell">{it.barcode}</span>
      <span className="dk-td dk-bez" role="gridcell">
        <CatIcon name={it.category_name} size={16} />
        <span className="dk-ell"><b>{model || it.category_name}</b><span className="dk-bez-suffix"> · {it.category_name}</span></span>
        {/* Abweichung als Pille hinter dem Namen (DESIGN-B §3.5): zurück bzw. überfällig */}
        {!out ? <span className="dk-st-pill" data-st="back" aria-hidden="true">{st}</span> : over ? <span className="dk-st-pill" data-st="overdue" aria-hidden="true">überfällig</span> : null}
        {flags.swapped && <span className="dk-tag">getauscht</span>}
        {flags.damage && <span className="dk-tag danger">Schaden</span>}
        {flags.reissued && <span className="dk-tag acc">wieder ausgegeben</span>}
      </span>
      <span className="dk-td dk-ell" role="gridcell">{size || '–'}</span>
      <span className={`dk-td r ${it.din == null ? 'dk-mut' : ''}`} role="gridcell">{it.needs_din && it.din != null ? <span className="dk-zpill">{fmtDin(it.din)}</span> : it.needs_din ? fmtDin(it.din) : '–'}</span>
      <span className="dk-td dk-c-kat dk-mut dk-ell" role="gridcell">{it.category_name}</span>
      <span className="dk-td dk-c-beg" role="gridcell">{when(it.issued_at || r.start_at)}</span>
      <span className={`dk-td dk-c-end ${over ? 'dk-over' : ''}`} role="gridcell">{out ? when(r.end_at) : when(it.returned_at)}{over ? <b className="dk-over-n">+{overDays} T</b> : null}</span>
      <span className="dk-td r" role="gridcell">{r.days}</span>
      <span className="dk-td r dk-mut" role="gridcell">{Number(r.discount_percent) ? fmtPct(r.discount_percent) : '–'}</span>
      <span className="dk-td r dk-amtc" role="gridcell">{fmtMoney(it.price)}</span>
      <span className="dk-td dk-c-anm dk-mut dk-ell" role="gridcell">{flags.damage ? it.damage_note || 'Schaden' : ''}</span>
      <span className="dk-td dk-c-vtr dk-mut" role="gridcell">{r.contract_no}</span>
      <span className="dk-td dk-act" role="gridcell">
        <Menu open={menuOpen} setOpen={(v) => { onSelect(); setMenu(v); }} items={rowActions(row, { manager, reissued })} onPick={(k) => onRow(k, row)} label={`Aktionen ${it.barcode}`} />
      </span>
      {flash != null && <i className="dk-flash" key={flash} aria-hidden="true" />}
    </div>
  );
}

export { itemLabel };
