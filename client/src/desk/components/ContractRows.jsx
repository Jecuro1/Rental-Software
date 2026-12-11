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
import { SPALTEN } from '../../lib/menu.js';
import { spread } from '../../lib/rental/money.js';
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

/* ---------------- Spalten (Ansicht anpassen › Spalten, lib/menu.js SPALTEN) ---------------- */

const COL = Object.fromEntries(SPALTEN.map((c) => [c.id, c]));
/** Grid-Template aus der Spaltenauswahl: Status + gewählte Spalten + Aktionen; „Artikel“ nimmt den Rest (Breiten: styles.css --w-<id>) */
export const gridCols = (cols) => ['var(--w-st)', ...cols.map((id) => (id === 'art' ? 'minmax(var(--w-art), 1fr)' : `var(--w-${id})`)), 'var(--w-act)'].join(' ');
/** Kopfzellen in Spaltenreihenfolge */
export const headCells = (cols) => cols.map((id) => (
  <span key={id} className={`dk-th dk-c-${id} ${COL[id]?.r ? 'r' : ''}`} role="columnheader" title={COL[id]?.head ? COL[id].label : undefined}>{COL[id]?.head || COL[id]?.label}</span>
));
/** Datenzellen in Spaltenreihenfolge: cells = { id: [Inhalt, Klasse?, Attribute?] } – fehlende Spalten bleiben leer */
export function cellsOf(cols, cells) {
  return cols.map((id) => {
    const [content = null, cls = '', attrs] = cells[id] || [];
    return <span key={id} className={`dk-td dk-c-${id} ${COL[id]?.r ? 'r' : ''} ${cls}`} role="gridcell" {...attrs}>{content}</span>;
  });
}
/** zweizeilige Zelle (Artikel, Beginn/Ende): oben die Hauptzeile, darunter leise */
export const Two = ({ top, sub }) => <span className="dk-two"><span className="dk-two-a">{top}</span>{sub != null && sub !== '' ? <span className="dk-two-b">{sub}</span> : null}</span>;
/** Betrag oder leiser Strich */
export const money = (v, strong) => (v > 0.004 ? [fmtMoney(v), strong ? 'dk-strong' : ''] : ['–', 'dk-mut']);

/**
 * Schutz und Offen eines Altverleihs anteilig je Position (centgenau): Bruchschutz r.insurance_fee nach Preis,
 * offener Saldo (nur > 0) nach Preis der noch nicht zurückgegebenen Positionen (sonst aller). → Map item.id → { schutz, offen }
 */
export function oldShares(r) {
  const items = r.items || [];
  const price = items.map((it) => Number(it.price) || 0);
  const schutz = spread(Number(r.insurance_fee) || 0, price);
  const bal = r.status === 'cancelled' ? 0 : Math.max(0, balanceOf(r));
  const open = items.map((it) => !it.returned_at);
  const offen = spread(bal, open.some(Boolean) ? price.map((x, i) => (open[i] ? x || 0.01 : 0)) : price);
  return new Map(items.map((it, i) => [it.id, { schutz: schutz[i], offen: offen[i] }]));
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
export function HeadRow({ row, sel, onSelect, onKey, menuOpen, setMenu, late, waived, onHead, onJump, narrow, now = new Date() }) {
  const { r, mode } = row;
  const items = r.items || [];
  const back = items.filter((i) => i.returned_at).length;
  const open = isOpen(r);
  const over = open && openItems(r).length > 0 && toDate(r.end_at) < now;
  // überfällige Geräte beim Namen (der klebende Kopf verdeckt beim Rollen die Zeilen): Klick rollt zu ihnen
  const overNames = over ? openItems(r).map((it) => [it.brand, it.model].filter(Boolean).join(' ') || it.category_name) : [];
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
          : over ? (
            <button type="button" tabIndex={-1} className="dk-tag danger dk-over-jump" title={`überfällig seit ${when(r.end_at)}: ${overNames.join(', ')} – Klick springt zu ${overNames.length === 1 ? 'der Zeile' : 'den Zeilen'}`}
              onClick={(e) => { e.stopPropagation(); onJump?.(); }}>
              {overNames.length} überfällig
            </button>
          )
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

/** Positionszeile „verliehen“ / „zurück“ – Spalten nach der Auswahl cols (gridCols), share = { schutz, offen } (oldShares) */
export function OldRow({ row, cols, share, plName, sel, onSelect, onKey, menuOpen, setMenu, flash, manager, reissued, onRow, now = new Date() }) {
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
  const cells = {
    per: [<><span className="dk-ini" data-pc={p ? pcOf(pIdx) : '0'}>{ini}</span><span className="dk-ell" title={name}>{p ? firstName(name) : name}</span></>, 'dk-per'],
    nr: [it.barcode, 'dk-code'],
    art: [<>
      <CatIcon name={it.category_name} size={16} />
      <Two
        top={<>
          <b className="dk-ell">{model || it.category_name}</b>
          {/* Abweichung als Pille hinter dem Namen (DESIGN-B §3.5): zurück bzw. überfällig */}
          {!out ? <span className="dk-st-pill" data-st="back" aria-hidden="true">{st}</span> : over ? <span className="dk-st-pill" data-st="overdue" aria-hidden="true">überfällig</span> : null}
          {flags.swapped && <span className="dk-tag">getauscht</span>}
          {flags.damage && <span className="dk-tag danger">Schaden</span>}
          {flags.reissued && <span className="dk-tag acc">wieder ausgegeben</span>}
        </>}
        sub={[size, model ? it.category_name : ''].filter(Boolean).join(' · ')}
      />
    </>, 'dk-bez', { title: [model || it.category_name, size, it.category_name].filter(Boolean).join(' · ') }],
    z: [it.needs_din && it.din != null ? <span className="dk-zpill">{fmtDin(it.din)}</span> : it.needs_din ? fmtDin(it.din) : '–', it.din == null ? 'dk-mut' : ''],
    zeit: [<Two top={when(it.issued_at || r.start_at)} sub={<>{out ? when(r.end_at) : when(it.returned_at)}{over ? <b className="dk-over-n">+{overDays} T</b> : null}</>} />, over ? 'dk-zeit dk-over' : 'dk-zeit',
      { title: `Beginn ${when(it.issued_at || r.start_at)} · ${out ? 'Ende' : 'zurück'} ${out ? when(r.end_at) : when(it.returned_at)}${over ? ` · ${overDays} ${overDays === 1 ? 'Tag' : 'Tage'} überfällig` : ''}` }],
    tage: [r.days],
    pl: [plName || '–', plName ? 'dk-ell' : 'dk-mut'],
    menge: ['1'],
    lp: ['–', 'dk-mut', { title: 'Listenpreis wird beim Verleih nicht gespeichert' }],
    rp: [Number(r.discount_percent) ? fmtPct(r.discount_percent) : '–', 'dk-mut'],
    betrag: [fmtMoney(it.price), 'dk-amtc'],
    schutz: money(share?.schutz),
    offen: money(share?.offen, true),
    anm: [flags.damage ? it.damage_note || 'Schaden' : '', 'dk-mut dk-ell'],
    ben: [r.user_name || '–', 'dk-mut dk-ell'],
    vtr: [r.contract_no, 'dk-mut']
  };
  return (
    <div className="dk-row" data-st={out ? 'out' : 'back'} data-over={over || undefined} data-row={row.key} role="row" aria-selected={sel} tabIndex={sel ? 0 : -1}
      onClick={onSelect} onDoubleClick={() => setMenu(true)} onKeyDown={onKey} title={`${it.barcode} · ${model || it.category_name} · ${r.contract_no}`}>
      <StCell st={out ? (over ? 'overdue' : 'out') : 'back'} label={st} />
      {cellsOf(cols, cells)}
      <span className="dk-td dk-act" role="gridcell">
        <Menu open={menuOpen} setOpen={(v) => { onSelect(); setMenu(v); }} items={rowActions(row, { manager, reissued })} onPick={(k) => onRow(k, row)} label={`Aktionen ${it.barcode}`} />
      </span>
      {flash != null && <i className="dk-flash" key={flash} aria-hidden="true" />}
    </div>
  );
}

export { itemLabel };
