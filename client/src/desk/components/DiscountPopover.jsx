/**
 * Kachel „Rabatt“ (SPEC §5.4, DESIGN §2.13): Popover mit dem Gesamtrabatt (= Feld „Rabatt“ im Band) und dem Abschnitt
 * „Pro Umsatzart“ – je Kategorie des neuen Verleihs ein %-Feld (s.catDiscount). Rechnen: lib/rental/money.js (catPrice);
 * solche Positionen gehen mit Preis an den Server (rentalPayload). Nur für neue Positionen; Altverleihe über „Anpassen“.
 * Scans in die Felder werden erkannt (Wert bleibt, Code geht an das Scanfeld, §4.10).
 */
import { Popover, PercentInput } from '../../components/ui.jsx';
import { fmtMoney, fmtPct, parsePct } from '../../lib/format.js';
import { catPrice } from '../../lib/rental/money.js';

const pctOk = (v) => {
  const t = String(v ?? '').trim();
  if (!t) return true;
  const p = parsePct(t);
  return Number.isFinite(p) && p >= 0 && p <= 100;
};

export default function DiscountPopover({ open, onClose, d, onDiscount, onScan }) {
  const { s, totals } = d;
  const items = totals.items;
  // Kategorien des neuen Verleihs in Reihenfolge des ersten Auftretens
  const cats = [];
  for (const it of items) {
    let c = cats.find((x) => x.id === it.category_id);
    if (!c) cats.push((c = { id: it.category_id, name: it.category_name, n: 0, list: 0, manual: 0 }));
    c.n += 1;
    if (it.price_override != null && it.price_override !== '') c.manual += 1;
    else c.list += totals.listOf(it);
  }
  const setCat = (id, v) => d.set((x) => ({ catDiscount: { ...(x.catDiscount || {}), [id]: v } }));
  const glob = totals.badDiscount ? 0 : totals.pct;
  const anyCat = cats.some((c) => parsePct(s.catDiscount?.[c.id] ?? '') > 0);
  const key = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      onClose();
    }
  };
  return (
    <Popover open={open} onClose={onClose} align="right" width={400} className="dk-disc-pop">
      <div className="pop-title">Rabatt</div>
      <div className="dk-disc-row">
        <label className="dk-disc-l" htmlFor="dk-disc-all">Gesamtrabatt</label>
        <PercentInput id="dk-disc-all" value={s.discount} className={`dk-disc-in ${totals.badDiscount ? 'is-warn' : ''}`} aria-label="Gesamtrabatt"
          title={totals.badDiscount ? 'Rabatt nur 0–100 %' : 'Rabatt auf die Summe des neuen Verleihs (= Feld „Rabatt“ im Band)'}
          onChange={onDiscount} onScan={onScan} onKeyDown={key} autoFocus />
        <span className="dk-disc-amt">{totals.discountAmt > 0 ? `− ${fmtMoney(totals.discountAmt)}` : ''}</span>
      </div>
      <div className="pop-sub">Pro Umsatzart</div>
      {cats.length ? (
        cats.map((c) => {
          const v = s.catDiscount?.[c.id] ?? '';
          const ok = pctOk(v);
          const net = items.filter((it) => it.category_id === c.id && (it.price_override == null || it.price_override === '')).reduce((t, it) => t + catPrice(totals.listOf(it), v), 0);
          return (
            <div key={c.id} className="dk-disc-row">
              <label className="dk-disc-l" htmlFor={`dk-disc-${c.id}`} title={c.name}>
                <span className="dk-ell">{c.name}</span>
                <small>{c.n} {c.n === 1 ? 'Position' : 'Positionen'}{c.manual ? ` · ${c.manual} von Hand` : ''}</small>
              </label>
              <PercentInput id={`dk-disc-${c.id}`} value={v} className={`dk-disc-in ${ok ? '' : 'is-warn'}`} aria-label={`Rabatt ${c.name}`}
                title={ok ? `Rabatt auf ${c.name} (nur Positionen ohne Handpreis)` : 'Rabatt nur 0–100 % – wirkt so nicht'}
                onChange={(x) => setCat(c.id, x)} onScan={onScan} onKeyDown={key} />
              {/* Pfeil nur bei wirksamem Umsatzart-Rabatt; sonst nur der Listenbetrag (der Gesamtrabatt steht oben) */}
              <span className="dk-disc-amt">{!c.list ? 'Handpreis' : ok && parsePct(v) > 0 ? `${fmtMoney(c.list)} → ${fmtMoney(net)}` : fmtMoney(c.list)}</span>
            </div>
          );
        })
      ) : (
        <p className="pop-hint">Noch keine Positionen im neuen Verleih.</p>
      )}
      <div className="pop-info">
        {anyCat && glob > 0 ? <>Wirkt zusätzlich zum Gesamtrabatt von {fmtPct(glob)} %. </> : null}
        Gilt nur für den neuen Verleih. Verlängern eines so angelegten Verleihs setzt die Preise auf den Listenpreis zurück.
      </div>
      <div className="pop-foot">
        <span className="muted">Summe neu {fmtMoney(totals.total)}</span>
        <button type="button" className="btn btn-soft" onClick={onClose}>Fertig</button>
      </div>
    </Popover>
  );
}
