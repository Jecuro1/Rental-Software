/**
 * Schnellknöpfe rechts im Band (DESIGN §1.5/§2.4, SPEC §8.1): 3 × 4 Kacheln + „Schließen“ über die volle Breite.
 * Sichtbarer Text = Name aus SPEC §8.1 (bzw. „Stöcke“); Zusatzzeile, Zähler und Tasten sind aria-hidden, ihre Bedeutung
 * steht im title. Gesperrt = aria-disabled + title mit Grund (G11, nie ausgeblendet); ein Klick zeigt den Grund als Toast.
 * tiles: { [Name]: { on, reason, fn, sub, badges: [[n, tone, title]], kbd, pressed, expanded } } – expanded: Kachel öffnet ein
 * Popover (Rabatt, Stöcke mit mehreren Kategorien); children: diese Popover (links neben den Kacheln angedockt).
 */
import { CalendarCheck, Undo2, CheckCheck, PackageSearch, Ruler, UserPlus, ArrowLeftRight, CalendarPlus, TriangleAlert, Percent, PenLine, LineChart, CircleX } from 'lucide-react';
import { useToast } from '../../components/ui.jsx';

/** Reihenfolge = feste Position (Muskelgedächtnis, gleich bei L und S) */
const ORDER = [
  ['Reservierungen', CalendarCheck, 'acc'],
  ['Rückgaben heute', Undo2, 'ok'],
  ['Alle zurück', CheckCheck, 'ok'],
  ['Ohne Barcode', PackageSearch, 'neutral'],
  ['Stöcke', Ruler, 'neutral'],
  ['Person hinzufügen', UserPlus, 'neutral'],
  ['Tauschen', ArrowLeftRight, 'neutral'],
  ['Verlängern', CalendarPlus, 'neutral'],
  ['Schaden', TriangleAlert, 'danger'],
  ['Rabatt', Percent, 'neutral'],
  ['Manuelle Preisvergabe', PenLine, 'neutral'],
  ['Analyse', LineChart, 'neutral']
];

/** Trennstellen für schmale Kacheln (S): Name bleibt über aria-label unverändert */
const SHY = { Reservierungen: 'Reser\u00ADvierungen', 'Manuelle Preisvergabe': 'Manuelle Preis\u00ADvergabe' };

export default function QuickTiles({ tiles, children }) {
  const toast = useToast();
  const click = (t) => () => {
    if (!t?.on) {
      if (t?.reason) toast.info(t.reason);
      return;
    }
    t.fn?.();
  };
  const close = tiles['Schließen'] || {};
  return (
    <div className="dk-tiles" role="group" aria-label="Schnellknöpfe">
      {ORDER.map(([name, Icon, tone]) => {
        const t = tiles[name] || {};
        const title = t.on ? [name, t.kbd && `(${t.kbd})`, t.title].filter(Boolean).join(' ') : t.reason || name;
        return (
          <button key={name} type="button" className="dk-tile" aria-label={name} data-tone={tone} aria-disabled={!t.on || undefined} aria-pressed={t.pressed ?? undefined}
            aria-haspopup={t.expanded !== undefined ? 'dialog' : undefined} aria-expanded={t.expanded} title={title} onClick={click(t)}>
            <span className="dk-tile-ico" aria-hidden="true"><Icon size={16} strokeWidth={2.2} /></span>
            <span className="dk-tile-tx">
              <span className="dk-tile-l">{SHY[name] || name}</span>
              {t.sub ? <span className="dk-tile-sub" aria-hidden="true">{t.sub}</span> : null}
            </span>
            {t.kbd ? <kbd className="dk-tile-k" aria-hidden="true">{t.kbd}</kbd> : null}
            {t.badges?.length ? (
              <span className="dk-badges" aria-hidden="true">
                {t.badges.map(([n, bt], i) => <span key={i} className="dk-badge" data-tone={bt}>{n}</span>)}
              </span>
            ) : null}
          </button>
        );
      })}
      <button type="button" className="dk-tile wide" data-tone="plain" aria-disabled={!close.on || undefined} title={close.on ? 'Schließen (F12 / Esc)' : close.reason} onClick={click(close)}>
        <span className="dk-tile-ico" aria-hidden="true"><CircleX size={17} strokeWidth={2} /></span>
        <span className="dk-tile-tx"><span className="dk-tile-l">Schließen</span></span>
        <span className="dk-tile-k2" aria-hidden="true">F12 · Esc</span>
      </button>
      {children}
    </div>
  );
}
