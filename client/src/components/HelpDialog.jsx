import { FKeyBar } from '../lib/fkeys.jsx';
import { Kbd, Modal } from './ui.jsx';

/*
 * F1-Hilfe: alle gültigen Tasten nach Kontext. Quelle ist der Code der Masken:
 * App.jsx (F1–F8, Strg+K), CounterHome/UniSearch (großes Feld), NewRental (Verleih), Returns (Rückgabe),
 * fkeys.jsx useRowNav (Listen), ListKit (Zeitraum). „In dieser Maske“ zeigt die gerade belegten F9–F12 –
 * nur dort, wo die Maske keinen eigenen festen Abschnitt hat (Theke/Rückgabe stehen rechts schon ausführlich).
 * here: 'verleih' | 'rueckgabe' | 'listen' | null – der passende Abschnitt wird markiert.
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
            <p className="hk-note">Theke (F2) führt immer zum Start – ein offener Verleih bleibt „In Arbeit“.</p>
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
          <Sec title="Theke · Verleih" on={here === 'verleih'}>
            <K keys={['Enter']}>Großes Feld: Aktion des gewählten Treffers</K>
            <K keys={['Umschalt', 'Enter']}>Zweite Aktion des Treffers, z. B. Kundenakte</K>
            <K keys={['↑', '/', '↓']}>Treffer wählen · leeres Feld: in die Heute-Liste</K>
            {/* gleiche Wörter wie die Tastenbelegung in NewRental.jsx (useFKeys) */}
            <K keys={['F9']}>Abschließen & Drucken</K>
            <K keys={['F10']}>Person hinzufügen</K>
            <K keys={['F11']}>Artikel ohne Barcode</K>
            <K keys={['F12']}>Verleih verwerfen</K>
            <K keys={['↓']}>Vom leeren Scanfeld in die Artikelzeilen</K>
            <K keys={['Entf']}>Zeile entfernen · <Kbd>Enter</Kbd> Preis · <Kbd>Esc</Kbd> zurück</K>
          </Sec>

          <Sec title="Theke · Rückgabe" on={here === 'rueckgabe'}>
            <K keys={['F9']}>Offenes kassieren bzw. Guthaben erstatten</K>
            <K keys={['F10']}>Alle ohne Scan zurück (mit Rückfrage)</K>
            <K keys={['F11']}>Kaution zurückgeben</K>
            <K keys={['F12']}>Nächster Kunde, auch <Kbd>Esc</Kbd> · am Start: Schaden</K>
            <div className="hk-row"><span className="hk-keys"><b className="hk-word">Tauschen</b></span><span className="hk-txt">Statt zurückbuchen: alten, dann neuen scannen</span></div>
          </Sec>

          <div className="help-scan">
            <b>Scanner</b>
            <span>Barcode + Enter genügt: Verliehenes wird auf der Theke, in der Rückgabe und in <Kbd>Strg</Kbd> <Kbd>K</Kbd> sofort zurückgebucht, ein freier Artikel startet den Verleih oder landet bei der gewählten Person.</span>
          </div>
        </div>
      </div>
    </Modal>
  );
}
