import { FKeyBar } from '../lib/fkeys.jsx';
import { useAuth } from '../lib/auth.jsx';
import { MENUS, shortcutList, pageKeyItems, keyParts, textOf } from '../lib/menu.js';
import { Kbd, Modal } from './ui.jsx';

/*
 * F1-Hilfe: alle gültigen Tasten nach Kontext. Quelle ist der Code der Masken:
 * Tasten der Menüeinträge kommen aus dem gemeinsamen Menümodell (lib/menu.js: F1–F8, Strg+K, Strg+B, Theke F9–F12/Strg+S),
 * die übrigen aus pages/Desk.jsx (Theke '/': Verleih, Rückgabe und Kassieren auf einem Schirm, SPEC §10),
 * Returns (Rückgabe), fkeys.jsx useRowNav (Listen), ListKit (Zeitraum). „In dieser Maske“ zeigt die gerade belegten
 * F9–F12 – nur dort, wo die Maske keinen eigenen festen Abschnitt hat (Theke/Rückgabe stehen rechts schon ausführlich).
 * here: 'verleih' (Theke '/') | 'rueckgabe' | 'listen' | null – der passende Abschnitt wird markiert.
 */

/** ['Leertaste', '/', 'Alt', '↓'] → Alternativen [['Leertaste'], ['Alt', '↓']] (Trenner „/“) */
function altGroups(keys) {
  const groups = [[]];
  for (const k of keys) {
    if (k === '/') groups.push([]);
    else groups[groups.length - 1].push(k);
  }
  return groups.filter((g) => g.length);
}

/**
 * eine Zeile: Tasten links, Bedeutung rechts; keys = ['Umschalt', 'Enter'] wird als Umschalt + Enter gezeigt,
 * „/“ trennt Alternativen. Jede Kombination steht in einem eigenen nicht umbrechenden span – Umbruch nur am „/“.
 */
function K({ keys, children }) {
  const groups = altGroups(keys);
  return (
    <div className="hk-row">
      <span className="hk-keys">
        {groups.map((combo, gi) => (
          <span key={gi}>
            {combo.map((k, i) => (
              <span key={i} className="hk-k">{i > 0 && <i>+</i>}<Kbd>{k}</Kbd></span>
            ))}
            {gi < groups.length - 1 && <i>/</i>}
          </span>
        ))}
      </span>
      <span className="hk-txt">{children}</span>
    </div>
  );
}

/** Abschnitt mit Überschrift; on = die aktuelle Maske („hier“) */
function Sec({ title, sub, on, children }) {
  return (
    <section className={`help-sec ${on ? 'is-here' : ''}`}>
      <h4>{title} {sub && <small>{sub}</small>} {on && <span className="help-here">hier</span>}</h4>
      {children}
    </section>
  );
}

/** Zusatz zum Menütext in der Hilfe (gleiche Wörter wie das Menü, SPEC §10) */
const HELP_EXTRA = { kassieren: ' – im Kassieren: ausführen', kundeSpeichern: ' bzw. anlegen' };
const PAGE_ORDER = ['F9', 'F10', 'F11', 'F12', 'Strg+S'];

/** Abschnitt „Theke“ des Hauptbildschirms (SPEC §10 Tasten, §4.2/§4.3 Scanregeln kurz) – Tasten F9–F12/Strg+S aus dem Menümodell */
function DeskHelp({ on }) {
  const keys = pageKeyItems().sort((a, b) => PAGE_ORDER.indexOf(a.keys) - PAGE_ORDER.indexOf(b.keys));
  return (
    <>
      <Sec title="Verleihmaske" sub="Verleih · Rückgabe · Kassieren" on={on}>
        {keys.map((it) => (
          <K key={it.id} keys={keyParts(it.keys)}>{textOf(it.label)}{it.sub && typeof it.sub === 'string' ? ` – ${it.sub}` : ''}{HELP_EXTRA[it.id] || ''}</K>
        ))}
        <K keys={['Strg', '↑', '/', '↓']}>Vorherige / nächste Person</K>
        <K keys={['Strg', '←', '/', '→']}>Vorheriger / nächster Kunde (leeres Scanfeld)</K>
        <K keys={['↑', '/', '↓']}>Leeres Scanfeld: ins Raster bzw. Heute</K>
        <K keys={['Enter']}>Rasterzeile: Aktionen · Feld: übernehmen</K>
        <K keys={['Leertaste', '/', 'Alt', '↓']}>Auswahlliste öffnen (Enter: zurück ins Scanfeld)</K>
        <K keys={['Entf']}>Neue oder reservierte Zeile entfernen</K>
        <K keys={['Esc']}>Schließt Auswahlfenster oder Eingabe · leer: wie F12</K>
      </Sec>
      <div className="help-scan">
        <b>Ein Scanfeld für alles</b>
        <span>K-… lädt den Kunden, V-… den Kunden mit diesem Verleih, R-… übernimmt die Reservierung. Artikel des Kunden: zurückbuchen · freier: neue Position der gewählten Person · fremder: Rückfrage. Buchstaben suchen; ein Barcode in <Kbd>Strg</Kbd> <Kbd>K</Kbd> wirkt wie ein Scan.</span>
      </div>
    </>
  );
}

/** Zeile „Menüleiste“: Alt + Zugriffsbuchstaben der Menüs aus dem Modell */
const MENU_LETTERS = MENUS.map((m) => `${m.label} ${m.mn.toUpperCase()}`).join(', ');

export default function HelpDialog({ open, onClose, here = null }) {
  const { can } = useAuth();
  const ownSection = here === 'verleih' || here === 'rueckgabe';
  const all = shortcutList().filter((k) => !k.role || can(k.role));
  const masks = all.filter((k) => /^F\d$/.test(k.keys));
  const other = all.filter((k) => !/^F\d$/.test(k.keys));
  return (
    <Modal open={open} onClose={onClose} title="Hilfe & Tastenkürzel" width={1040}>
      <div className="help-grid">
        <div className="help-col">
          <section className="help-sec">
            <h4>Überall</h4>
            <div className="hk-mods">
              {masks.map((m) => <span key={m.id}><Kbd>{m.keys}</Kbd> {m.label}</span>)}
            </div>
            <p className="hk-note">Verleihmaske (F2) führt zur leeren Maske – ein angefangener Verleih wird geparkt („In Arbeit“).</p>
            {other.map((m) => (
              <K key={m.id} keys={keyParts(m.keys)}>{m.id === 'suchen' ? 'Suche: Kunde, Verleih, Barcode oder Funktion' : m.label}</K>
            ))}
            <K keys={['Alt']}>Menüleiste – antippen, oder mit Buchstabe direkt ins Menü ({MENU_LETTERS})</K>
            <K keys={['Esc']}>Dialog, Menü oder Suche schließen</K>
          </section>

          <Sec title="Menüleiste" sub="Alt antippen oder Alt + Buchstabe">
            <K keys={['←', '/', '→']}>Menü wechseln</K>
            <K keys={['↑', '/', '↓']}>Eintrag wählen</K>
            <K keys={['Enter']}>Ausführen</K>
            <K keys={['Esc']}>Schließen</K>
            <p className="hk-note">Gesperrte Einträge nennen den Grund.</p>
          </Sec>

          <Sec title="Listen" sub="Verleihe · Kunden · Reservierungen · Artikel" on={here === 'listen'}>
            <K keys={['↑', '/', '↓']}>Zeile wählen, auch aus dem Suchfeld</K>
            <K keys={['Bild ↑', '/', 'Bild ↓']}>15 Zeilen weiter</K>
            <K keys={['Enter']}>Gewählte Zeile öffnen</K>
            <K keys={['F9']}>Hauptaktion: Öffnen, Ausgeben, Speichern</K>
            <K keys={['F10']}>Neu anlegen</K>
            <K keys={['F11']}>Zweite Aktion: Rücknehmen, Verleih, Etiketten</K>
            <K keys={['F12']}>Umschalten, z. B. Zeitraum oder Lager-Scan</K>
          </Sec>

          {!ownSection && (
            <section className="help-sec">
              <h4>In dieser Maske</h4>
              <FKeyBar keys={['F9', 'F10', 'F11', 'F12']} />
            </section>
          )}
        </div>

        <div className="help-col">
          <DeskHelp on={here === 'verleih'} />

          <Sec title="Rückgabe" sub="F3 – nur Rückgaben" on={here === 'rueckgabe'}>
            <div className="hk-mods">
              <span><Kbd>F9</Kbd> Kassieren / Guthaben erstatten</span>
              <span><Kbd>F10</Kbd> Alle zurück (Rückfrage)</span>
              <span><Kbd>F11</Kbd> Kaution zurück</span>
              <span><Kbd>F12</Kbd> Nächster Kunde · am Start: Schaden</span>
            </div>
            <p className="hk-note">Tauschen: erst den alten, dann den neuen Artikel scannen.</p>
          </Sec>
        </div>
      </div>
    </Modal>
  );
}
