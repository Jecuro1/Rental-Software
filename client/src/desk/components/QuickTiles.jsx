/**
 * Schnellknöpfe rechts im Band (DESIGN-B §3.4, SPEC §8.1, MENUE-SPEC §7.3): eine Glaskarte mit höchstens 3 × 4 ruhigen Kacheln. Die Farbe der Familie
 * (Vorgang · Rückgabe · Geld · Schaden · Auskunft) sitzt nur am Symbol; keine Tastenkappen (Taste im title), keine Kachel
 * „Schließen“ (F12/Esc, Menü „Kunden › Kunde abschließen“ – tiles['Schließen'] bleibt als Funktion für Menü und Taste).
 * Sichtbarer Text = kurzes Kachelwort (KACHELN.short, sonst der Name) in einer Zeile ohne Silbentrennung; er ist auch der
 * Zugangsname, der volle Name steht im title. Zusatzzeile und Zähler sind aria-hidden, ihre Bedeutung steht im title. Gesperrt = aria-disabled + title mit Grund; ein Klick zeigt den Grund als Toast.
 * Auf der leeren Theke (ohne Kunde und Vorgang) übergibt die Theke nur die bedienbaren Kacheln (Kritik „viel Ausgegrautes“):
 * rows hält die Zeilenzahl der vollen Auswahl fest (die Kacheln behalten ihre Größe), more zeigt im freien Platz den Hinweis,
 * dass die übrigen mit einem Kunden erscheinen.
 * tiles: { [Name]: { on, reason, fn, sub, badges: [[n, tone, title]], kbd, pressed, expanded } } – expanded: Kachel öffnet ein
 * Popover (Rabatt, Stöcke mit mehreren Kategorien); children: diese Popover (links neben den Kacheln angedockt).
 */
import { CalendarCheck, Undo2, CheckCheck, PackageSearch, Ruler, UserPlus, ArrowLeftRight, CalendarPlus, TriangleAlert, Percent, Tag, LineChart, ChevronRight } from 'lucide-react';
import { useToast } from '../../components/ui.jsx';
import { ICONS } from '../../components/menuIcons.js';

/** Symbol und Familie je Kachel-Kennung (acc Vorgang · ok Rückgabe · money Geld · danger Schaden · neutral Auskunft) */
const LOOK = {
  'k.reservierungen': [CalendarCheck, 'acc'],
  'k.rueckgaben': [Undo2, 'ok'],
  'k.alleZurueck': [CheckCheck, 'ok'],
  'k.service': [ICONS.Wrench, 'neutral'],
  'k.ohneBarcode': [PackageSearch, 'acc'],
  'k.stoecke': [Ruler, 'neutral'],
  'k.person': [UserPlus, 'acc'],
  'k.tauschen': [ArrowLeftRight, 'acc'],
  'k.verlaengern': [CalendarPlus, 'acc'],
  'k.schaden': [TriangleAlert, 'danger'],
  'k.rabatt': [Percent, 'money'],
  'k.preis': [Tag, 'money'],
  'k.guthaben': [ICONS.HandCoins, 'money'],
  'k.analyse': [LineChart, 'neutral'],
  'k.bindung': [ICONS.FileSignature, 'neutral'],
  'k.zwert': [ICONS.Gauge, 'neutral']
};

/** list: Kacheln aus KACHELN (lib/menu.js) in der Auswahl und Reihenfolge der Arbeitsplatz-Rolle (Ansicht anpassen) */
export default function QuickTiles({ list, tiles, rows, more, children }) {
  const toast = useToast();
  // clickable (wie in der Werkzeugleiste): gesperrt, aber ein Klick öffnet trotzdem die Auswahl (Bindungs-Text bei mehreren
  // Verleihen → „Verleih wählen“)
  const click = (t) => () => {
    if (t?.on || (t?.clickable && t?.fn)) return t.fn?.();
    if (t?.reason) toast.info(t.reason);
  };
  return (
    <div className="dk-tiles dk-card" role="group" aria-label="Schnellknöpfe" data-n={list.length} style={rows ? { gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` } : undefined}>
      {list.map((it) => {
        const name = it.label;
        const word = it.short || name;
        const [Icon, tone] = LOOK[it.id] || [ICONS[it.icon], 'neutral'];
        const t = tiles[name] || {};
        const title = t.on ? [name, t.kbd && `(${t.kbd})`, t.title].filter(Boolean).join(' ') : t.reason ? `${name} – ${t.reason}` : name;
        return (
          <button key={it.id} type="button" className="dk-tile" aria-label={word} data-tone={tone} aria-disabled={!t.on || undefined} aria-pressed={t.pressed ?? undefined}
            aria-haspopup={t.popup || (t.expanded !== undefined ? 'dialog' : undefined)} aria-expanded={t.expanded} title={title} onClick={click(t)}>
            <span className="dk-tile-ico" aria-hidden="true">
              {Icon ? <Icon size={17} strokeWidth={2} /> : null}
              {t.badges?.length ? (
                <span className="dk-badges">
                  {t.badges.map(([n, bt], i) => <span key={i} className="dk-badge" data-tone={bt}>{n}</span>)}
                </span>
              ) : null}
            </span>
            <span className="dk-tile-tx">
              <span className="dk-tile-l">{word}{it.submenu ? <ChevronRight size={13} className="dk-tile-more" aria-hidden="true" /> : null}</span>
              {t.sub ? <span className="dk-tile-sub" aria-hidden="true">{t.sub}</span> : null}
            </span>
          </button>
        );
      })}
      {more && rows && Math.ceil(list.length / 3) < rows ? <p className="dk-tiles-more" style={{ gridRow: `${rows} / ${rows + 1}` }}>Weitere Knöpfe erscheinen mit einem Kunden</p> : null}
      {children}
    </div>
  );
}
