import { FKeyBar } from '../lib/fkeys.jsx';
import { Kbd, Modal } from './ui.jsx';

/*
 * F1-Hilfe: alle gültigen Tasten nach Kontext. Quelle ist der Code der Masken:
 * App.jsx (F1–F8, Strg+K), pages/Desk.jsx (Theke '/': Verleih, Rückgabe und Kassieren auf einem Schirm, SPEC §10),
 * Returns (Rückgabe), fkeys.jsx useRowNav (Listen), ListKit (Zeitraum). „In dieser Maske“ zeigt die gerade belegten
 * F9–F12 – nur dort, wo die Maske keinen eigenen festen Abschnitt hat (Theke/Rückgabe stehen rechts schon ausführlich).
 * here: 'verleih' (Theke '/') | 'rueckgabe' | 'listen' | null – der passende Abschnitt wird markiert.
 */

/** eine Zeile: Tasten links, Bedeutung rechts; keys = ['Umschalt', 'Enter'] wird als Umschalt + Enter gezeigt */
function K({ keys, children }) {
  return (
    <div className="hk-row">
      <span className="hk-keys">
        {keys.map((k, i) => (
          <span key={i}>{i > 0 && k !== '/' && keys[i - 1] !== '/' && <i>+</i>}{k === '/' ? <i>/</i> : <Kbd>{k}</Kbd>}</span>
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

/** Abschnitt „Theke“ des Hauptbildschirms (SPEC §10 Tasten, §4.2/§4.3 Scanregeln kurz) – gleiche Wörter wie useFKeys in Desk.jsx */
function DeskHelp({ on }) {
  return (
    <>
      <Sec title="Theke" sub="Verleih · Rückgabe · Kassieren" on={on}>
        <K keys={['F9']}>Kassieren – im Kassieren: ausführen</K>
        <K keys={['F10']}>Person hinzufügen</K>
        <K keys={['F11']}>Artikel ohne Barcode</K>
        <K keys={['F12']}>Schließen / nächster Kunde</K>
        <K keys={['Strg', 'S']}>Kunde speichern bzw. anlegen</K>
        <K keys={['Strg', '↑', '/', '↓']}>Vorherige / nächste Person</K>
        <K keys={['↑', '/', '↓']}>Leeres Scanfeld: ins Raster bzw. Heute</K>
        <K keys={['Enter']}>Rasterzeile: Aktionen · Feld: übernehmen</K>
        <K keys={['Leertaste', '/', 'Alt', '↓']}>Auswahlliste öffnen (Enter: zurück ins Scanfeld)</K>
        <K keys={['Entf']}>Neue oder reservierte Zeile entfernen</K>
        <K keys={['Esc']}>Schließt Popover/Modus · leer: wie F12</K>
      </Sec>
      <div className="help-scan">
        <b>Ein Scanfeld für alles</b>
        <span>K-… lädt den Kunden, V-… den Kunden mit diesem Verleih, R-… übernimmt die Reservierung. Artikel des Kunden: zurückbuchen · freier: neue Position der gewählten Person · fremder: Rückfrage. Buchstaben suchen; ein Barcode in <Kbd>Strg</Kbd> <Kbd>K</Kbd> wirkt wie ein Scan.</span>
      </div>
    </>
  );
}

export default function HelpDialog({ open, onClose, modules, here = null }) {
  const ownSection = here === 'verleih' || here === 'rueckgabe';
  return (
    <Modal open={open} onClose={onClose} title="Hilfe & Tastenkürzel" width={1040}>
      <div className="help-grid">
        <div className="help-col">
          <section className="help-sec">
            <h4>Überall</h4>
            <div className="hk-mods">
              <span><Kbd>F1</Kbd> Hilfe</span>
              {modules.map(([fk, , label]) => <span key={fk}><Kbd>{fk}</Kbd> {label}</span>)}
            </div>
            <p className="hk-note">Theke (F2) führt zum leeren Schirm – ein angefangener Verleih wird geparkt („In Arbeit“).</p>
            <K keys={['Strg', 'K']}>Suche: Kunde, Verleih, Barcode oder Funktion</K>
            <K keys={['Esc']}>Dialog, Menü oder Suche schließen</K>
          </section>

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

          <Sec title="Rückgabe" sub="Maske F3 – reine Rücknahme" on={here === 'rueckgabe'}>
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
