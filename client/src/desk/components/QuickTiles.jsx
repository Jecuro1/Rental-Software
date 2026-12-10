/**
 * Schnellknöpfe rechts im Band (DESIGN-B §3.4, SPEC §8.1): eine Glaskarte mit 3 × 4 ruhigen Kacheln. Die Farbe der Familie
 * (Vorgang · Rückgabe · Geld · Schaden · Auskunft) sitzt nur am Symbol; keine Tastenkappen (Taste im title), keine Kachel
 * „Schließen“ (F12/Esc, Menü „Kunden › Kunde abschließen“ – tiles['Schließen'] bleibt als Funktion für Menü und Taste).
 * Sichtbarer Text = Name aus SPEC §8.1 (bzw. „Stöcke“); Zusatzzeile und Zähler sind aria-hidden, ihre Bedeutung steht im
 * title. Gesperrt = aria-disabled + title mit Grund (G11, nie ausgeblendet); ein Klick zeigt den Grund als Toast.
 * tiles: { [Name]: { on, reason, fn, sub, badges: [[n, tone, title]], kbd, pressed, expanded } } – expanded: Kachel öffnet ein
 * Popover (Rabatt, Stöcke mit mehreren Kategorien); children: diese Popover (links neben den Kacheln angedockt).
 */
import { CalendarCheck, Undo2, CheckCheck, PackageSearch, Ruler, UserPlus, ArrowLeftRight, CalendarPlus, TriangleAlert, Percent, Tag, LineChart } from 'lucide-react';
import { useToast } from '../../components/ui.jsx';

/** Reihenfolge = feste Position (Muskelgedächtnis, gleich bei L und S). Familie: acc Vorgang · ok Rückgabe · money Geld ·
 *  danger Schaden · neutral Auskunft */
const ORDER = [
  ['Reservierungen', CalendarCheck, 'acc'],
  ['Rückgaben heute', Undo2, 'ok'],
  ['Alle zurück', CheckCheck, 'ok'],
  ['Ohne Barcode', PackageSearch, 'acc'],
  ['Stöcke', Ruler, 'neutral'],
  ['Person hinzufügen', UserPlus, 'acc'],
  ['Tauschen', ArrowLeftRight, 'acc'],
  ['Verlängern', CalendarPlus, 'acc'],
  ['Schaden', TriangleAlert, 'danger'],
  ['Rabatt', Percent, 'money'],
  ['Manuelle Preisvergabe', Tag, 'money'],
  ['Analyse', LineChart, 'neutral']
];

/** Trennstelle für die schmale Kachel: der Name bleibt über aria-label unverändert */
const SHY = { 'Manuelle Preisvergabe': 'Manuelle Preis\u00advergabe', Reservierungen: 'Reservie\u00adrungen' };

export default function QuickTiles({ tiles, children }) {
  const toast = useToast();
  const click = (t) => () => {
    if (!t?.on) {
      if (t?.reason) toast.info(t.reason);
      return;
    }
    t.fn?.();
  };
  return (
    <div className="dk-tiles dk-card" role="group" aria-label="Schnellknöpfe">
      {ORDER.map(([name, Icon, tone]) => {
        const t = tiles[name] || {};
        const title = t.on ? [name, t.kbd && `(${t.kbd})`, t.title].filter(Boolean).join(' ') : t.reason || name;
        return (
          <button key={name} type="button" className="dk-tile" aria-label={name} data-tone={tone} aria-disabled={!t.on || undefined} aria-pressed={t.pressed ?? undefined}
            aria-haspopup={t.expanded !== undefined ? 'dialog' : undefined} aria-expanded={t.expanded} title={title} onClick={click(t)}>
            <span className="dk-tile-ico" aria-hidden="true">
              <Icon size={17} strokeWidth={2} />
              {t.badges?.length ? (
                <span className="dk-badges">
                  {t.badges.map(([n, bt], i) => <span key={i} className="dk-badge" data-tone={bt}>{n}</span>)}
                </span>
              ) : null}
            </span>
            <span className="dk-tile-tx">
              <span className="dk-tile-l">{SHY[name] || name}</span>
              {t.sub ? <span className="dk-tile-sub" aria-hidden="true">{t.sub}</span> : null}
            </span>
          </button>
        );
      })}
      {children}
    </div>
  );
}
