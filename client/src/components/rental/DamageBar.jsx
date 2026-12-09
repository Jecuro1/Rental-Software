import { AlertTriangle } from 'lucide-react';
import { Input, MoneyInput, useScanGuard } from '../ui.jsx';

/** Schaden aus: kein Vermerk, keine Gebühr */
export const NO_DMG = { on: false, note: '', fee: '' };

/**
 * Schaden erfassen (nur wenn eingeschaltet): kurzer Hinweis + Felder; am Start zusätzlich „Aus“.
 * Gewohnte Reihenfolge: Vermerk, Gebühr, dann scannen – landet der Scan noch in einem der Felder, behält das Feld seinen
 * Wert und der Artikel wird mit genau diesem Vermerk und dieser Gebühr als Schaden zurückgebucht.
 * Enter von Hand: im Vermerk weiter zur Gebühr, in der Gebühr zurück ins Scanfeld.
 */
export default function DamageBar({ damage, setDamage, toggle, inline, onScan, refocus }) {
  const guard = useScanGuard();
  const feeKey = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    refocus();
  };
  const noteKey = (e) => {
    const hit = guard(e);
    if (hit) {
      e.preventDefault();
      const d = { ...damage, note: hit.before };
      setDamage(d);
      onScan(hit.code, d);
      return;
    }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    e.currentTarget.closest('.dmg-bar')?.querySelector('.dmg-fee input')?.focus();
  };
  return (
    <div className={`dmg-bar ${inline ? 'inline' : ''}`}>
      <AlertTriangle size={17} />
      <span className="dmg-t">Nächster Scan wird als Schaden erfasst</span>
      <Input placeholder="Was ist kaputt?" aria-label="Was ist kaputt?" value={damage.note} onChange={(e) => setDamage({ ...damage, note: e.target.value })} onKeyDown={noteKey} />
      <MoneyInput className="dmg-fee" placeholder="Gebühr" ariaLabel="Schadensgebühr" value={damage.fee} onChange={(v) => setDamage({ ...damage, fee: v })}
        onScan={(code, before) => onScan(code, { ...damage, fee: before })} onKeyDown={feeKey} />
      {!inline && <button type="button" className="btn btn-soft" onClick={toggle}>Aus</button>}
    </div>
  );
}
