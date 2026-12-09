import { Repeat } from 'lucide-react';
import { itemText } from './leftOpen.js';

/** Tauschen läuft: was als Nächstes zu scannen ist, Preisregel, Abbrechen (auch Esc) */
export default function SwapBar({ swap, onCancel, inline }) {
  const it = swap.item;
  return (
    <div className={`dmg-bar swap-bar ${inline ? 'inline' : ''}`} role="status">
      <Repeat size={17} />
      <span className="dmg-t">
        {it ? <>Neuen Artikel scannen – ersetzt <b>{it.barcode}</b> {itemText(it)}</> : 'Alten Artikel scannen – er wird getauscht, nicht zurückgebucht'}
      </span>
      <span className="swap-hint">Gleiche Kategorie: Preis bleibt</span>
      <button type="button" className="btn btn-soft" onClick={onCancel}>Abbrechen <kbd className="kbd">Esc</kbd></button>
    </div>
  );
}
