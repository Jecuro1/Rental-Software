/**
 * Positionsraster (DESIGN §1.7/§2.6–2.8, SPEC §3): Div-Grid role=grid „Positionen“ mit klebendem Kopf, je Vertrag eine
 * rowgroup mit Abschnittszeile, darunter die Geisterzeile (aria-hidden, kein role=row).
 * Oben die Altverträge des Kunden (desk/components/ContractRows: Vertragskopf + „verliehen“/„zurück“), darunter der Block
 * „Neuer Verleih“ (Entwurfszeilen „neu“ und reservierte Plätze „reserviert“). Über dem Raster die Leisten (fremde
 * Verträge, keine Live-Verbindung), unten schwebend das Hinweisband.
 * Tastatur (§3.4): ↑/↓, Bild↑/↓ (10 Zeilen), Pos1/Ende, Esc bzw. ↑ in der ersten Zeile → Scanfeld, Enter → Zeilenmenü
 * (nie eine Buchung), Entf → Zeile „neu“/„reserviert“ entfernen (Fokus auf die Nachbarzeile); Vertragsköpfe sind wählbar.
 */
import { useEffect, useRef, useState } from 'react';
import { MoreHorizontal, ScanBarcode, ChevronRight, PenLine } from 'lucide-react';
import NoteBand from './NoteBand.jsx';
import { fmtMoney, fmtTime, fmtDin, fmtPct, parsePct, round2, customerName } from '../../lib/format.js';
import { shortDay, toDate } from '../../lib/when.js';
import { dinOf, oddOf, readPrice, moveItem, personInitials, rowFlags } from '../../lib/rental/model.js';
import { Popover, useToast } from '../../components/ui.jsx';
import CatIcon from '../../components/CatIcon.jsx';
import { Thumb } from '../../components/ImageBox.jsx';
import { articleImage } from '../../lib/images.js';
import { firstName } from './FormBand.jsx';
import { HeadRow, OldRow, StCell, pcOf, gridCols, headCells, cellsOf, Two, money, oldShares } from './ContractRows.jsx';
import { spread } from '../../lib/rental/money.js';

const when = (v) => (v ? `${shortDay(toDate(v))} ${fmtTime(v)}` : '–');
const posLabel = (n) => `${n} ${n === 1 ? 'Position' : 'Positionen'}`;

/** Legende im Kopf als ruhige Pille: Punkt in Statusfarbe, Wort, Zahl */
function Lg({ st, n, children }) {
  return (
    <span className="dk-lg" data-st={st} data-zero={n ? undefined : '1'}>
      <i aria-hidden="true" />{children} <b>{n}</b>
    </span>
  );
}

/** Rasterfuß (ersetzt die frühere Statuszeile): links Summen bzw. Anzahl, rechts die wichtigsten Tasten */
export function GridFoot({ children, right }) {
  return (
    <div className="dk-gfoot">
      <span className="dk-gf-l">{children}</span>
      <span className="dk-sp" />
      {right || (
        <span className="dk-gf-keys" aria-hidden="true">
          {FOOT_KEYS.map(([k, t, wide]) => <span key={k} className={wide ? 'wide' : undefined}><kbd>{k}</kbd> {t}</span>)}
        </span>
      )}
    </div>
  );
}
const FOOT_KEYS = [['F9', 'Kassieren'], ['F10', 'Person'], ['F11', 'Ohne Barcode'], ['F12', 'Schließen'], ['Strg+↑↓', 'Person', true]];

const tage = (n) => `${n} ${n === 1 ? 'Tag' : 'Tage'}`;
/** wirksamer Prozentsatz (0–100), sonst 0 – wie lib/rental/money.js */
const pctOk = (v) => {
  const p = parsePct(v ?? '');
  return Number.isFinite(p) && p > 0 && p <= 100 ? p : 0;
};
/**
 * Betrag einer neuen Zeile nach Rabatt, wie der Server rechnet (lib/rental/money.js): der Umsatzart-Rabatt steckt schon
 * in priceOf (nicht bei Handpreis), der Gesamtrabatt wirkt zusätzlich auf jede Zeile – auch auf Handpreise.
 * Ergebnis { price (vor Gesamtrabatt), net, base (Listen- bzw. Handpreis), pct (wirksamer Rabatt der Zeile), cat, glob }
 */
export function rowMoney(totals, catDiscount, it) {
  const manual = it.price_override != null && it.price_override !== '';
  const price = totals.priceOf(it);
  const glob = totals.badDiscount ? 0 : pctOk(totals.pct);
  const cat = manual ? 0 : pctOk(catDiscount?.[it.category_id]);
  const net = glob ? round2(price * (1 - glob / 100)) : price;
  return { price, net, base: manual ? price : totals.listOf(it), pct: round2(100 - (100 - cat) * (1 - glob / 100)), cat, glob };
}
const pName = (p, i) => p.name || `Person ${i + 1}`;

/** Zeilen des Entwurfs in Anzeige-Reihenfolge (je Person: Artikel, dann reservierte Plätze) */
export function draftRows(persons) {
  const rows = [];
  persons.forEach((p, pi) => {
    for (const it of p.items) rows.push({ kind: 'neu', key: `n${it.id}`, id: it.id, pi, p, it });
    p.wanted.forEach((w, wi) => rows.push({ kind: 'res', key: `w${p.key}-${wi}`, pi, wi, p, w }));
  });
  return rows;
}

/**
 * Geld der neuen Zeilen wie angezeigt: Betrag nach Rabatt (rowMoney) – der Rabatt-Restcent (Summe der Zeilen ≠ Summe nach
 * Rabatt) geht auf die letzte Zeile der letzten Person mit Artikeln, damit Σ Zeilen = Σ Personen = Summe. Dazu Schutz und
 * Offen anteilig (centgenau, spread). → Map item.id → { ...rowMoney, net (bereinigt), schutz, offen }
 */
export function draftMoney(persons, totals, catDiscount) {
  const items = persons.flatMap((p) => p.items);
  const ms = items.map((it) => rowMoney(totals, catDiscount, it));
  const netSum = round2(totals.subtotal - totals.discountAmt);
  if (ms.length) ms.at(-1).net = round2(ms.at(-1).net + round2(netSum - ms.reduce((t, m) => t + m.net, 0)));
  const schutz = spread(totals.insuranceFee, ms.map((m) => m.net));
  const offen = spread(totals.toPay, ms.map((m, i) => m.net + schutz[i]));
  return new Map(items.map((it, i) => [it.id, { ...ms[i], schutz: schutz[i], offen: offen[i] }]));
}

export default function PositionsGrid({ d, sel, setSel, priceEdit, setPriceEdit, focusScan, onPickWanted, onWithoutBarcode, note, onNoteClose, old = [], late, waived, reissued, manager, flashOld, onRow, onHead, strips, narrow, stale, cols: colsIn = [], plOf = () => '', userName = '', periodBad }) {
  const { s, totals, days } = d;
  const { persons, active, start, end, reservation, catDiscount } = s;
  const rows = draftRows(persons);
  const wrapRef = useRef(null);
  const [menu, setMenu] = useState(null); // key der Zeile mit offenem Menü
  const tIdx = Math.min(active, Math.max(0, persons.length - 1));
  const target = persons[tIdx];
  const count = { neu: rows.filter((r) => r.kind === 'neu').length, res: rows.filter((r) => r.kind === 'res').length, out: old.filter((r) => r.kind === 'out').length, back: old.filter((r) => r.kind === 'back').length };
  // Altverträge als Gruppen: [{ head, rows }]
  const groups = [];
  for (const r of old) {
    if (r.kind === 'head') groups.push({ head: r, rows: [] });
    else groups.at(-1)?.rows.push(r);
  }
  // Geld je neuer Zeile (bereinigter Restcent, Schutz, Offen) – Zeilen, Personensummen und Summe passen auf den Cent
  const dm = draftMoney(persons, totals, catDiscount);
  // Personensummen mit Vornamen wie Personenspalte und Chips (DESIGN 2.7: „Max € 190,00 · Lena € 171,00 · Summe …“)
  // Summen nach Rabatt (Zeilenbeträge wie angezeigt)
  const sums = persons.map((p, i) => [firstName(pName(p, i)), round2(p.items.reduce((t, it) => t + dm.get(it.id).net, 0)), p.items.length, i]).filter(([, , n]) => n);
  const netSum = round2(totals.subtotal - totals.discountAmt);
  const inis = personInitials(persons);
  // Spalte „Anmerkung“ nur, wenn eine Zeile eine hat (Preis von Hand, veralteter Preis, Schaden) – sonst fällt sie weg
  const manual = (it) => it.price_override != null && it.price_override !== '';
  const hasAnm = rows.some((r) => r.kind === 'neu' && (stale?.get(r.id) || manual(r.it)))
    || old.some((r) => r.kind !== 'head' && rowFlags(r.it, r.r, reissued).damage);
  // Spalten nach „Ansicht anpassen › Spalten“ (Rolle); ein gemeinsames Template für Kopf und alle Zeilen
  const cols = colsIn.filter((id) => id !== 'anm' || hasAnm);
  const shares = new Map(groups.map(({ head }) => [head.r.id, oldShares(head.r)]));
  const plNew = plOf(start);

  // gescannte/getroffene Zeile in Sicht rollen (rein optisch). Abstand zu Fade und Hinweisband regelt scroll-padding von
  // .dk-gwrap (styles.css). Erscheint das Band erst danach (z. B. Reservierungshinweis), wird die Zeile erneut gerollt.
  const flash = d.flash;
  const lastHit = useRef(null);
  // Danach auf Zeilengrenzen einrasten: ragt unter dem klebenden Spalten- bzw. Verleihkopf noch der Rest einer
  // weggerollten Zeile hervor (halber Avatar, halbe Pille), wird um diesen Rest weitergerollt – die Zielzeile bleibt sichtbar.
  const snap = () => {
    const w = wrapRef.current;
    if (!w) return;
    let edge = w.getBoundingClientRect().top + (w.querySelector('.dk-ghead')?.offsetHeight || 0);
    for (const sec of w.querySelectorAll('.dk-sec')) {
      const b = sec.getBoundingClientRect();
      if (Math.abs(b.top - edge) < 1.5) edge = b.bottom;
    }
    const cut = [...w.querySelectorAll('.dk-row')].find((r) => {
      const b = r.getBoundingClientRect();
      return b.top < edge - 1 && b.bottom > edge + 1;
    });
    if (!cut) return;
    const b = cut.getBoundingClientRect();
    const before = w.scrollTop;
    w.scrollTop = before + Math.ceil(b.bottom - edge);
    // ganz unten geht es nicht weiter: dann die angeschnittene Zeile ganz zeigen (die Zielzeile rückt höchstens eine Zeile tiefer)
    if (w.scrollTop - before < b.bottom - edge - 1) w.scrollTop = before - Math.ceil(edge - b.top);
  };
  // Nur rollen, wenn die Zeile nicht ganz frei sichtbar ist: unter dem klebenden Spaltenkopf und einem gerade klebenden
  // Verleihkopf, über dem Fade bzw. dem Hinweisband (gleiche Abstände wie scroll-padding in styles.css)
  const visible = (el) => {
    const w = wrapRef.current;
    const wb = w.getBoundingClientRect();
    let top = wb.top + (w.querySelector('.dk-ghead')?.offsetHeight || 0);
    for (const sec of w.querySelectorAll('.dk-sec')) {
      const b = sec.getBoundingClientRect();
      if (b.top <= top + 1.5 && b.bottom > top) top = b.bottom;
    }
    const bottom = wb.bottom - parseFloat(getComputedStyle(w).scrollPaddingBottom || '0');
    const b = el.getBoundingClientRect();
    return b.top >= top - 1 && b.bottom <= bottom + 1;
  };
  const toView = (key) => {
    const el = wrapRef.current?.querySelector(`[data-row="${key}"]`);
    if (!el || visible(el)) return;
    el.scrollIntoView({ block: 'nearest' });
    snap();
  };
  // Klick auf „n überfällig: …“ im Verleihkopf: zur ersten überfälligen Zeile rollen und sie wählen
  const jumpOver = (head) => {
    const first = old.find((r) => r.kind === 'out' && r.r.id === head.r.id);
    const el = first && wrapRef.current?.querySelector(`[data-row="${first.key}"]`);
    if (!el) return;
    setSel(first.key);
    if (!visible(el)) {
      el.scrollIntoView({ block: 'nearest' });
      snap();
    }
  };
  useEffect(() => {
    if (flash) toView((lastHit.current = `n${flash.id}`));
  }, [flash]);
  useEffect(() => {
    if (flashOld) toView((lastHit.current = `o${flashOld.id}`));
  }, [flashOld]);
  const hasNote = !!note;
  useEffect(() => {
    if (hasNote && lastHit.current) toView(lastHit.current);
  }, [hasNote]);
  // gewählte Zeile (z. B. Vertragskopf nach R2) in Sicht
  useEffect(() => {
    if (sel && sel[0] === 'h') toView(sel);
  }, [sel]);

  const rowEls = () => [...(wrapRef.current?.querySelectorAll('[data-row]') || [])];
  const focusRow = (el) => {
    if (!el) return;
    setSel(el.dataset.row);
    el.focus();
  };
  const remove = (r) => {
    if (r.kind === 'neu') d.removeItem(r.pi, r.id);
    else d.updatePerson(r.pi, { wanted: r.p.wanted.filter((_, j) => j !== r.wi) });
  };
  const onKey = (r) => (e) => {
    // Strg/Alt + Taste gehört den Kürzeln des Schirms (Strg+↑/↓ = Person) – die Zeilenauswahl bleibt dabei stehen
    if (e.target !== e.currentTarget || e.ctrlKey || e.altKey || e.metaKey) return;
    const els = rowEls();
    const i = els.indexOf(e.currentTarget);
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[e.key];
    if (step) {
      e.preventDefault();
      if (e.key === 'ArrowUp' && i === 0) return focusScan();
      focusRow(els[Math.max(0, Math.min(els.length - 1, i + step))]);
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      focusRow(e.key === 'Home' ? els[0] : els.at(-1));
    } else if (e.key === 'Escape') {
      e.preventDefault();
      focusScan();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (r.kind === 'res') onPickWanted(r.pi, r.w.category_id);
      else setMenu(r.key);
    } else if (e.key === 'Delete' && (r.kind === 'neu' || r.kind === 'res')) {
      e.preventDefault();
      const n = els[i + 1] || els[i - 1];
      remove(r);
      setTimeout(() => (n?.isConnected ? focusRow(n) : focusScan()), 0);
    }
  };

  return (
    <div className="dk-gridcard dk-card">
      <div className="dk-gbar">
        <span className="dk-gbar-t">Positionen</span>
        {s.customer && <span className="dk-gbar-m">{customerName(s.customer)}{persons.length > 1 ? ` · ${persons.length} Personen` : ''}</span>}
        <span className="dk-sp" />
        <span className="dk-legend" aria-label="Legende">
          <Lg st="neu" n={count.neu}>Neu</Lg>
          <Lg st="out" n={count.out}>Verliehen</Lg>
          <Lg st="back" n={count.back}>Zurück</Lg>
          <Lg st="res" n={count.res}>Reserviert</Lg>
        </span>
      </div>
      {strips}
      <div className="dk-gwrap scroll-fade fade-b" ref={wrapRef}>
        <div className="dk-grid" role="grid" aria-label="Positionen" aria-rowcount={rows.length + old.length + 1} style={{ '--dk-cols': gridCols(cols) }}>
          <div className="dk-ghead" role="row">
            <span className="dk-th dk-c-st" role="columnheader" aria-label="Status" title="Status" />
            {headCells(cols)}
            <span className="dk-th" role="columnheader"><span className="sr-only">Aktionen</span></span>
          </div>
          {groups.map(({ head, rows: rs }) => (
            <div key={head.key} className="dk-rg" role="rowgroup" aria-label={head.r.contract_no}>
              <HeadRow
                row={head}
                sel={sel === head.key}
                onSelect={() => setSel(head.key)}
                onKey={onKey(head)}
                menuOpen={menu === head.key}
                setMenu={(v) => setMenu(v ? head.key : null)}
                late={late?.get(head.r.id)}
                waived={!!waived?.has(head.r.id)}
                onHead={(k, r) => { setMenu(null); onHead(k, r); }}
                onJump={() => jumpOver(head)}
                narrow={narrow}
              />
              {rs.map((r) => (
                <OldRow
                  key={r.key}
                  row={r}
                  cols={cols}
                  share={shares.get(head.r.id)?.get(r.it.id)}
                  plName={plOf(head.r.start_at)}
                  sel={sel === r.key}
                  onSelect={() => setSel(r.key)}
                  onKey={onKey(r)}
                  menuOpen={menu === r.key}
                  setMenu={(v) => setMenu(v ? r.key : null)}
                  flash={flashOld?.id === r.it.id ? flashOld.n : null}
                  manager={manager}
                  reissued={reissued}
                  onRow={(k, row) => { setMenu(null); onRow(k, row); }}
                />
              ))}
            </div>
          ))}
          {rows.length > 0 && (
            <div className="dk-rg" role="rowgroup" aria-label="Neuer Verleih">
              <div className="dk-sec dk-sec-new" role="row">
                <div className="dk-sec-in" role="rowheader">
                  <b>Neuer Verleih</b>
                  <i className="dk-dot" />
                  <span>{when(start)} → {when(end)}</span>
                  <i className="dk-dot" />
                  <span>{tage(days)}</span>
                  {reservation && <><i className="dk-dot" /><span>aus Reservierung {reservation.reservation_no}{count.res ? ` (${count.res} ${count.res === 1 ? 'Platz' : 'Plätze'} offen)` : ''}</span></>}
                  <span className="dk-sp" />
                  {periodBad ? <span className="dk-amt sum dk-bad" title="Zeitraum ungültig – noch kein Betrag">Summe –</span> : <>
                    {totals.insuranceFee > 0 && <span className="dk-amt dk-amt-n" title="Bruchschutz kommt beim Kassieren dazu">+ Schutz {fmtMoney(totals.insuranceFee)}</span>}
                    <span className="dk-amt sum" title={totals.discountAmt > 0 ? `${fmtMoney(totals.subtotal)} − Rabatt ${fmtMoney(totals.discountAmt)}` : undefined}>Summe {fmtMoney(netSum)}</span>
                  </>}
                </div>
              </div>
              {rows.map((r) => (
                <Row
                  key={r.key}
                  r={r}
                  d={d}
                  cols={cols}
                  m={r.kind === 'neu' ? dm.get(r.id) : null}
                  plName={plNew}
                  userName={userName}
                  periodBad={periodBad}
                  sel={sel === r.key}
                  target={r.pi === tIdx}
                  start={start}
                  end={end}
                  days={days}
                  flash={flash && r.kind === 'neu' && flash.id === r.id ? flash.n : null}
                  editing={priceEdit === r.id}
                  setEditing={(v) => setPriceEdit(v ? r.id : null)}
                  menuOpen={menu === r.key}
                  setMenu={(v) => setMenu(v ? r.key : null)}
                  onSelect={() => setSel(r.key)}
                  onKey={onKey(r)}
                  remove={() => remove(r)}
                  onPickWanted={onPickWanted}
                  focusScan={focusScan}
                  stale={r.kind === 'neu' ? stale?.get(r.id) : null}
                />
              ))}
            </div>
          )}
          <div className="dk-ghost" aria-hidden="true">
            <ScanBarcode size={16} className="dk-ghost-ico" />
            <span className="dk-ghost-t">
              {target ? <>Nächsten Artikel scannen – wird <b data-pc={pcOf(tIdx)} title={pName(target, tIdx)}>{firstName(pName(target, tIdx))}</b> zugeordnet.</> : s.customer ? <>Nächsten Artikel scannen – wird <b data-pc="1" title={customerName(s.customer)}>{firstName(customerName(s.customer))}</b> zugeordnet.</> : 'Artikel scannen – ohne Kunde entsteht „Person 1“.'}
            </span>
            <span className="dk-sp" />
            <button type="button" tabIndex={-1} className="dk-ghost-btn" onClick={onWithoutBarcode} title="Artikel ohne Barcode wählen (F11)">Ohne Barcode</button>
          </div>
        </div>
      </div>
      <NoteBand note={note} onClose={onNoteClose} />
      <GridFoot>
        {sums.length > 1 ? sums.map(([n, v, , k]) => (
          // Schlüssel über den Personen-Index: Vornamen können sich wiederholen
          <span key={k} className="dk-gf-per"><span className="dk-ini" data-pc={pcOf(k)} aria-hidden="true">{inis[k]}</span>{n} <b>{periodBad ? '–' : fmtMoney(v)}</b></span>
        )) : <span>{posLabel(rows.length + old.filter((r) => r.kind !== 'head').length)}</span>}
      </GridFoot>
    </div>
  );
}

function Row({ r, d, cols, m, plName, userName, periodBad, sel, target, start, end, days, flash, editing, setEditing, menuOpen, setMenu, onSelect, onKey, remove, onPickWanted, focusScan, stale }) {
  const { p, pi } = r;
  const persons = d.s.persons;
  const name = pName(p, pi);
  const short = firstName(name);
  // Kürzel wie die Personen-Chips (DESIGN §2.15): „Mi“/„Ma“ bei gleichem Anfangsbuchstaben, Namenlose „P“ bzw. „P2“
  const ini = personInitials(persons)[pi] || name.trim().charAt(0).toUpperCase();
  const per = [<><span className="dk-ini" data-pc={pcOf(pi)}>{ini}</span><span className="dk-ell" title={name}>{short}</span></>, 'dk-per', { 'data-target': target || undefined }];
  const zeit = [<Two top={when(start)} sub={when(end)} />, `dk-zeit ${periodBad ? 'dk-bad' : ''}`, { title: periodBad ? 'Ende liegt vor dem Beginn – Zeitraum ändern' : `Beginn ${when(start)} · Ende ${when(end)}` }];
  if (r.kind === 'res') {
    const w = r.w;
    const cells = {
      per,
      nr: ['–', 'dk-mut'],
      art: [<><CatIcon name={w.category_name} size={16} /><Two top={<span className="dk-ell">{w.category_name} – reservierter Platz</span>} sub="passenden Artikel scannen oder wählen" /></>, 'dk-bez res'],
      zeit: [zeit[0], `${zeit[1]} dk-mut`, zeit[2]],
      tage: [days, 'dk-mut'],
      pl: [plName || '–', 'dk-mut dk-ell'],
      // „Wählen“ in der (bei Plätzen leeren) Betrag-Spalte: breiter als die schmale Aktionsspalte
      betrag: [<button type="button" tabIndex={-1} className="dk-pick" onClick={(e) => { e.stopPropagation(); onPickWanted(pi, w.category_id); }}>Wählen</button>],
      ben: [userName, 'dk-mut dk-ell'],
      vtr: ['neu', 'dk-mut']
    };
    return (
      <div className="dk-row" data-st="res" data-row={r.key} role="row" aria-selected={sel} tabIndex={sel ? 0 : -1} onClick={onSelect} onDoubleClick={() => setMenu(true)} onKeyDown={onKey}
        title="Reserviert – passenden Artikel scannen oder „Wählen“ · Entf streicht den Platz">
        <StCell st="res" label="reserviert" />
        {cellsOf(cols, cells)}
        <span className="dk-td dk-act" role="gridcell" />
      </div>
    );
  }
  const it = r.it;
  const pd = dinOf(p);
  const odd = oddOf(p).length && !p.din_manual;
  const z = !it.needs_din ? '–' : pd.din == null ? 'fehlt' : odd ? 'prüfen' : fmtDin(pd.din);
  const size = [it.length_cm && `${it.length_cm} cm`, it.size].filter(Boolean).join(' · ');
  const model = [it.brand, it.model].filter(Boolean).join(' ');
  const overridden = it.price_override != null && it.price_override !== '';
  const price = m.price;
  const pctTitle = m.pct > 0 ? [m.cat && `Umsatzart ${fmtPct(m.cat)} %`, m.glob && `Gesamtrabatt ${fmtPct(m.glob)} %`].filter(Boolean).join(' · ') : 'kein Rabatt';
  const setPrice = (v) => d.updatePerson(pi, { items: p.items.map((y) => (y.id === it.id ? { ...y, price_override: v } : y)) });
  const bad = ['–', 'dk-bad', { title: 'Zeitraum ungültig – noch kein Betrag' }];
  const cells = {
    per,
    nr: [it.barcode, 'dk-code'],
    art: [<>{articleImage(it) ? <Thumb name={articleImage(it)} size={26} /> : <CatIcon name={it.category_name} size={16} />}<Two top={<b className="dk-ell">{model || it.category_name}</b>} sub={[size, model ? it.category_name : ''].filter(Boolean).join(' · ')} /></>, 'dk-bez',
      { title: [model || it.category_name, size, it.category_name].filter(Boolean).join(' · ') }],
    z: [z === '–' || z === 'prüfen' || z === 'fehlt' ? z : <span className="dk-zpill">{z}</span>, z === 'prüfen' || z === 'fehlt' ? 'dk-warn' : z === '–' ? 'dk-mut' : '', { title: it.needs_din ? 'Z-Wert der Person' : 'kein Z-Wert nötig' }],
    zeit,
    tage: [days, periodBad ? 'dk-bad' : ''],
    pl: [plName || '–', plName ? 'dk-ell' : 'dk-mut'],
    menge: ['1'],
    lp: periodBad ? bad : [fmtMoney(d.totals.listOf(it)), 'dk-mut'],
    rp: [m.pct > 0 ? fmtPct(m.pct) : '–', 'dk-mut', { title: pctTitle }],
    betrag: periodBad ? bad : [<PriceEdit value={price} shown={m.net} base={m.base} overridden={overridden} editing={editing} setEditing={setEditing} onChange={setPrice} />],
    schutz: periodBad ? bad : money(m.schutz),
    offen: periodBad ? bad : money(m.offen, true),
    anm: [stale || (overridden ? 'Preis von Hand' : ''), `dk-ell ${stale ? 'dk-over' : 'dk-mut'}`],
    ben: [userName, 'dk-mut dk-ell'],
    vtr: ['neu', 'dk-mut']
  };
  return (
    <div className="dk-row" data-st="neu" data-stale={stale ? '1' : undefined} data-row={r.key} role="row" aria-selected={sel} tabIndex={sel ? 0 : -1}
      onClick={onSelect} onDoubleClick={() => setMenu(true)} onKeyDown={onKey} title={stale ? `${it.barcode} – ${stale}` : `${it.barcode} · ${model || it.category_name} · neu`}>
      <StCell st="neu" label="neu" />
      {cellsOf(cols, cells)}
      <span className="dk-td dk-act" role="gridcell">
        <span className="pop-anchor">
          <button type="button" tabIndex={-1} className="dk-rowact" aria-label="Aktionen" aria-haspopup="menu" aria-expanded={menuOpen} onClick={(e) => { e.stopPropagation(); onSelect(); setMenu(!menuOpen); }}><MoreHorizontal size={16} /></button>
          <Popover open={menuOpen} onClose={() => setMenu(false)} align="right" width={260} className="dk-menu">
            <button type="button" className="menu-row" onClick={() => { setMenu(false); setEditing(true); }}>Preis ändern <kbd>Enter</kbd></button>
            {persons.length > 1 && (
              <>
                <div className="pop-sub">Person ändern <ChevronRight size={13} aria-hidden="true" /></div>
                {persons.map((x, k) => (
                  <button key={x.key} type="button" className="menu-row" disabled={k === pi} onClick={() => { setMenu(false); d.set((st) => moveItem(st, it.id, k)); focusScan(); }}>
                    {pName(x, k)}{k === pi ? ' (jetzt)' : ''}
                  </button>
                ))}
              </>
            )}
            <button type="button" className="menu-row danger" onClick={() => { setMenu(false); remove(); focusScan(); }}>Entfernen <kbd>Entf</kbd></button>
          </Popover>
        </span>
      </span>
      {flash != null && <i className="dk-flash" key={flash} aria-hidden="true" />}
    </div>
  );
}

/** Preis der Zeile – Klick bzw. Menü „Preis ändern“ öffnet das Feld (Label „Preis“, streng gelesen mit readPrice) */
function PriceEdit({ value, shown = value, base = value, overridden, editing, setEditing, onChange }) {
  const toast = useToast();
  const [v, setV] = useState('');
  const [bad, setBad] = useState(false);
  const ref = useRef(null);
  const closed = useRef(false);
  useEffect(() => {
    if (editing) {
      closed.current = false;
      setBad(false);
      setV(overridden ? String(value).replace('.', ',') : '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);
  const finish = (apply, back) => {
    if (closed.current) return;
    const empty = v.trim() === '';
    const n = apply && !empty ? readPrice(v) : null;
    if (apply && !empty && n === undefined && back) {
      setBad(true);
      return;
    }
    closed.current = true;
    const row = ref.current?.closest('.dk-row');
    if (apply && n !== undefined) onChange(empty ? null : String(n));
    else if (apply) toast.warn(`Preis nicht geändert – „${v.trim()}“ ist kein Betrag`);
    setEditing(false);
    if (back) setTimeout(() => row?.focus(), 0);
  };
  if (editing) {
    return (
      <form ref={ref} className="dk-price-f" onSubmit={(e) => { e.preventDefault(); finish(true, true); }} onClick={(e) => e.stopPropagation()}>
        <input
          autoFocus
          className={`dk-in dk-price-in ${bad ? 'is-warn' : ''}`}
          inputMode="decimal"
          aria-label="Preis"
          value={v}
          placeholder={String(value).replace('.', ',')}
          onChange={(e) => { setV(e.target.value); setBad(false); }}
          onBlur={() => finish(true, false)}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false, true); } }}
          aria-invalid={bad || undefined}
          title={bad ? 'Betrag nicht lesbar – z. B. 25 oder 25,50 (Esc: Preis bleibt)' : 'Neuer Preis – leer = Listenpreis'}
        />
      </form>
    );
  }
  return (
    <button type="button" tabIndex={-1} className="dk-price" data-manual={overridden || undefined}
      title={[shown !== base && `${overridden ? 'Handpreis' : 'Listenpreis'} ${fmtMoney(base)} · nach Rabatt ${fmtMoney(shown)}`, overridden ? 'Preis von Hand geändert – klicken zum Ändern' : 'Preis ändern'].filter(Boolean).join(' – ')}
      onClick={(e) => { e.stopPropagation(); setEditing(true); }}>
      {overridden && <PenLine size={13} className="dk-price-man" aria-label="Preis von Hand" />}
      {fmtMoney(shown)}
    </button>
  );
}
