/**
 * Dock unten (DESIGN-B §3.7, SPEC §4.1/§6.1): Scan · Z-Wert/Sohle/Stock · Geräte offen · Neu · Betrag offen · Kassieren.
 * Die frühere Statuszeile entfällt: Verbindung, Filiale und Arbeitsplatz stehen im Kopf (App.jsx .conn), die Tastenhinweise
 * im Rasterfuß (PositionsGrid GridFoot).
 * Alle Kennzahlen sind <output aria-label> (Markup-Vertrag §14.1); bei 0 zeigt „Geräte offen“/„Neu“ einen Strich (data-zero),
 * der Textinhalt bleibt „0“ (Tests lesen den Wert).
 */
import { forwardRef, useState } from 'react';
import { ScanBarcode, ChevronDown, Check, CircleAlert, Info } from 'lucide-react';
import { fmtAmount, fmtMoney } from '../../lib/format.js';
import { Popover } from '../../components/ui.jsx';
import { UniResults } from '../../components/UniSearch.jsx';
import { firstName } from '../../lib/rental/model.js';

/**
 * Immer der volle Text (SPEC §4.1, DESIGN K21); wird es eng (S, langer Personenname), endet er mit „…“. Chromium kürzt den
 * Platzhalter eines Felds mit Fokus hart ab – das Scanfeld hat fast immer den Fokus. Deshalb zeichnet ein eigenes
 * Element (.dk-scan-ph) den Text, der echte Platzhalter bleibt unsichtbar stehen.
 */
export const SCAN_PLACEHOLDER = 'Karte, Artikel oder Verleih scannen – oder Namen tippen';
/** kürzere Fassungen statt eines abgeschnittenen Satzes: der Platzhalter zeigt die längste, die ganz passt (S, daneben
 *  „für Katharina“ …) – Umschaltung per Container-Abfrage in styles.css (.dk-ph-l / -a / -b) */
export const SCAN_PLACEHOLDER_S = 'Scannen oder suchen';
export const SCAN_PLACEHOLDER_XS = 'Scan / Suche';

/** Scanfeld: das einzige role=search der Seite; Trefferliste (UniSearch) öffnet ÜBER dem Feld */
export const ScanBox = forwardRef(function ScanBox({ value, onChange, onSubmit, onKeyDown, busy, persons, active, onPickPerson, uni, exec, term }, ref) {
  const [menu, setMenu] = useState(false);
  const p = persons[Math.min(active, Math.max(0, persons.length - 1))];
  // Vorname wie Personenspalte und Chips; der volle Name steht im title und im Menü „Scan-Ziel“
  const fullName = p ? p.name || `Person ${Math.min(active, persons.length - 1) + 1}` : '';
  const forName = firstName(fullName);
  const pcIdx = String((Math.min(active, Math.max(0, persons.length - 1)) % 6) + 1);
  return (
    <div className="dk-scanwrap">
      {uni?.showing && (
        <div className="dk-dd results" role="listbox" aria-label="Treffer">
          <UniResults items={uni.items} sel={uni.sel} setSel={uni.setSel} exec={exec} follow={uni.moved} term={term} />
        </div>
      )}
      <form className="dk-scan" role="search" aria-label="Scannen oder suchen" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
        <ScanBarcode size={22} className="dk-scan-ico" aria-hidden="true" />
        <span className="dk-scan-field">
          <input
            ref={ref}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            aria-label="Scan"
            placeholder={SCAN_PLACEHOLDER}
            autoComplete="off"
            spellCheck={false}
          />
          {value ? null : <span className="dk-scan-ph" aria-hidden="true"><span className="dk-ph-l">{SCAN_PLACEHOLDER}</span><span className="dk-ph-a">{SCAN_PLACEHOLDER_S}</span><span className="dk-ph-b">{SCAN_PLACEHOLDER_XS}</span></span>}
        </span>
        {busy ? <span className="dk-busy" aria-hidden="true">…</span> : null}
        {forName ? (
          <span className="pop-anchor">
            <button type="button" className="dk-for" data-pc={pcIdx} aria-haspopup="menu" aria-expanded={menu} title={`Gescannte Artikel gehen an ${fullName} – Klick: Person wählen`} onClick={() => setMenu(!menu)}>
              <span className="dk-ini" data-pc={pcIdx} aria-hidden="true">{forName.charAt(0).toUpperCase()}</span>für <b>{forName}</b> <ChevronDown size={13} aria-hidden="true" />
            </button>
            <Popover open={menu} onClose={() => setMenu(false)} align="right" width={240} className="dk-menu dk-menu-up">
              <div className="pop-sub">Scan-Ziel</div>
              {persons.map((x, k) => (
                <button key={x.key} type="button" className="menu-row" aria-current={k === active || undefined} onClick={() => { setMenu(false); onPickPerson(k); }}>
                  {x.name || `Person ${k + 1}`}{k === active ? <Check size={14} className="dk-ml" aria-hidden="true" /> : null}
                </button>
              ))}
            </Popover>
          </span>
        ) : null}
        <kbd className="dk-enter" aria-hidden="true">Enter</kbd>
      </form>
    </div>
  );
});

/** Symbol der Ergebniszeile: ✓ nur, wenn wirklich gebucht/erledigt ('ok'); 'info' = nichts gebucht bzw. Anleitung */
const TONE_ICON = { ok: Check, bad: CircleAlert, info: Info };

/**
 * Text der Ergebniszeile: ein Satz, der am Ende mit „…“ endet – oder Teile (status.parts), von denen nur die kürzbaren
 * ({ cut }) schrumpfen; Verleih-Nr., Barcode und Beträge bleiben ganz (DESIGN 1.4). Der Textinhalt ist immer der volle Satz.
 */
function ResultText({ status }) {
  if (!status.parts) return <span className="dk-result-t">{status.text}</span>;
  return (
    <span className="dk-result-t dk-result-p">
      {status.parts.map((x, i) => (typeof x === 'string' ? <span key={i} className="dk-rk">{x}</span> : <span key={i} className="dk-rc">{x.cut}</span>))}
    </span>
  );
}

/** Kennzahl mit Strich bei 0 (Textinhalt bleibt „0“) */
function Big({ label, value, tone }) {
  return (
    <output className="dk-big" data-tone={tone} data-zero={Number(value) ? undefined : '1'} aria-label={label}>{value}</output>
  );
}

/**
 * devices: offene Geräte (Altverträge active/partial), devTotal: alle Positionen dieser Verträge, devWhere: Vertragsnummer
 * bzw. „n Verträge“; hasCustomer: Kunde geladen (ohne Kunde bleibt der Untertext von „Geräte offen“ leer);
 * alt: Saldo der angezeigten Altverträge (signiert), amount = alt + neu (< 0 → „Guthaben“);
 * lateSoon: Verspätung bei Rückgabe jetzt (nur Zusatzzeile „≈ + …“, G7); depBack: „Kaution zurück: € 100,00 bar · 1 Ausweis“.
 * children: Modusleiste (Schaden/Tausch) – dockt oben an der Unterleiste an.
 */
export default function BottomStrip({ scan, status, z, devices, devTotal = 0, devWhere = '', hasCustomer = false, newCount, newAmount, amount, alt = 0, lateSoon = 0, depBack = '', cta, children }) {
  const credit = amount < -0.009;
  const hasAlt = Math.abs(alt) > 0.009;
  const ToneIcon = TONE_ICON[status?.tone] || Info;
  // newAmount null: Zeitraum ungültig (Rückgabe vor der Ausgabe) – kein Betrag, bis er korrigiert ist
  const newMoney = newAmount == null ? '–' : fmtMoney(newAmount);
  return (
    <div className="dk-bar dk-card">
      <div className="dk-bx dk-bx-scan">
        <div className="dk-bl">
          <span>Scan</span>
          <span className="dk-result" role="status" data-tone={status?.tone || undefined} title={status?.text || undefined}>
            {status ? <><ToneIcon size={13} aria-hidden="true" /> <ResultText status={status} /></> : null}
            {status?.action ? <button type="button" className="dk-result-act" onClick={status.action[1]}>{status.action[0]}</button> : null}
          </span>
        </div>
        {scan}
      </div>
      <div className="dk-bx dk-bx-z">
        {/* L und S dieselbe Beschriftung (keine Kürzel wie „Z“); bei S kürzt höchstens der Personenname mit „…“ */}
        <div className="dk-bl"><span className="dk-bl-t">Z-Wert · Sohle · Stock</span>{z.name ? <b className="dk-bl-who" data-pc={z.pc} title={z.name}>{firstName(z.name)}</b> : null}</div>
        <output className="dk-z" aria-label="Z-Wert / Sohle / Stock">
          {z.none ? (
            <span className="dk-znote" title={z.cat ? `kein Z-Wert nötig · ${z.cat}` : 'kein Z-Wert nötig'}>
              <span>kein Z-Wert nötig</span>
              {z.cat ? <span className="dk-znote-cat">{z.cat}</span> : null}
            </span>
          ) : (
            <>
              {/* ohne Wert ein grauer Strich (DESIGN §1.8), Textinhalt bleibt „–“ */}
              <span className="dk-zc"><b data-warn={z.dinWarn || undefined} data-zero={z.din === '–' || undefined}>{z.din}</b><small>Z-Wert</small></span>
              <span className="dk-zc"><b data-zero={z.sole === '–' || undefined}>{z.sole}</b><small>Sohle{z.sole !== '–' ? ' mm' : ''}</small></span>
              <span className="dk-zc"><b data-zero={z.pole === '–' || undefined}>{z.pole}</b><small>Stock{z.pole !== '–' ? ' cm' : ''}</small></span>
            </>
          )}
        </output>
      </div>
      <div className="dk-bx dk-bx-n">
        <div className="dk-bl"><span>Geräte offen</span></div>
        {/* S: nur „von 19“ – die Verleih-Nr. bzw. „4 Verleihe“ steht im title */}
        <div className="dk-bv"><Big label="Geräte offen" value={devices} tone="warn" /><span className="dk-bsub" title={devTotal ? [`${devices} von ${devTotal} offen`, devWhere].filter(Boolean).join(' · ') : hasCustomer ? 'Keine offenen Verleihe' : undefined}>{devTotal ? <>von {devTotal}{devWhere ? <span className="dk-s-hide"><br />{devWhere}</span> : null}</> : hasCustomer ? 'keine offenen' : ''}</span></div>
      </div>
      <div className="dk-bx dk-bx-n">
        <div className="dk-bl"><span>Neu</span></div>
        <div className="dk-bv"><Big label="Neu" value={newCount} tone="acc" /><span className="dk-bsub" title={newCount ? (newAmount == null ? 'Zeitraum ungültig – noch kein Betrag' : `${fmtMoney(newAmount)} neu`) : undefined}>{newCount ? newMoney : ''}</span></div>
      </div>
      <div className="dk-bx dk-bx-sum">
        <div className="dk-bl"><span>{credit ? 'Guthaben (EUR)' : 'Betrag offen (EUR)'}</span></div>
        <div className="dk-bv dk-sum">
          {/* L: „davon neu“ / „davon offen“ untereinander, S: „neu € x · offen € y“ in einer Zeile; „offen“ nur, wenn es offenes gibt */}
          <span className="dk-sum-side">
            {newCount || hasAlt ? (
              <span className="dk-sum-pair">
                {newCount ? <span className="dk-sum-part"><span className="dk-s-hide">davon </span>neu {newMoney}</span> : null}
                {newCount && hasAlt ? <span className="dk-s-only"> · </span> : null}
                {hasAlt ? <span className="dk-sum-part"><span className="dk-s-hide">davon </span>offen {fmtMoney(alt)}</span> : null}
              </span>
            ) : null}
            {lateSoon > 0.009 ? <span className="dk-sum-late" title={`≈ + ${fmtMoney(lateSoon)} Verspätung bei Rückgabe jetzt – wird erst bei der Rückgabe gebucht, nicht im Betrag`}>≈ + {fmtMoney(lateSoon)}<span> Verspätung</span><span className="dk-l-long"> bei Rückgabe jetzt</span></span> : null}
            {depBack ? <span className="dk-sum-dep">{depBack}</span> : null}
          </span>
          <span className="dk-sum-v" data-zero={Math.abs(amount) > 0.009 ? undefined : '1'} data-credit={credit || undefined} data-long={fmtAmount(amount).length > 6 || undefined}>
            <span className="dk-cur" aria-hidden="true">€</span>
            <output aria-label="Betrag offen">{fmtAmount(amount)}</output>
          </span>
        </div>
      </div>
      <div className="dk-bx dk-bx-cta">
        <button type="button" className="dk-cta" aria-disabled={!cta.on || undefined} title={cta.on ? `${cta.label} (F9)` : cta.reason} onClick={cta.fn}>
          <span className="dk-cta-l">Kassieren</span>
          {cta.amount ? <span className="dk-cta-a">{cta.amount}</span> : null}
          <kbd aria-hidden="true">F9</kbd>
        </button>
      </div>
      {children}
    </div>
  );
}
