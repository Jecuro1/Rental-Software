/**
 * Formularband des Hauptbildschirms (DESIGN §1.4, SPEC §1/§2): vier Gruppen nebeneinander.
 *   G1 „Kunde“            geladener Kunde als Lesekarte (Befund „Kopf als Infokarte“): Name groß, Code · Kunde seit, nur
 *                          ausgefüllte Angaben als Text; Stift → Formular. Formular (Code, Name, Adresse, PLZ/Ort/Staat,
 *                          Mobil/Geb.Dat.) im Leerzustand, beim Neukunden, nach dem Stift und solange Änderungen offen sind
 *                          (useDeskCustomer, §1.2); Nachname ohne geladenen Kunden als Kundensuche (§1.3); gespeichert wird nur explizit
 *   G2 „Kontakt & Kaution“ Kaution (Entwurf) immer als Feld; E-Mail, Hotel, Ausweis, Hinweis im Formular – in der Lesekarte
 *                          Hotel/Ausweis/Hinweis als Text (E-Mail steht dann in G1)
 *   G3 Gruppe              Person n von m, Chips, Name der aktiven Person, Maße als Wertekacheln (Entwurf)
 *   G4 „Verleih“           Dauer, Schnellwahl, Preisliste, Bruchschutz/Rabatt, Reservierung (Entwurf)
 * Namen (aria-label) sind Teil des Markup-Vertrags (SPEC §14.1) – nicht umbenennen. Die Lesekarte trägt dieselben Namen
 * an <output>-Elementen (Kunden-Code, Nachname, Vorname, Mobil, E-Mail, Hotel, Ausweis-Nr.).
 */
import { useState } from 'react';
import { ChevronLeft, ChevronRight, ChevronDown, Plus, Trash2, Lock, X, TriangleAlert, Minus, Undo2, List, Check, PenLine, Calculator, Unlink, UserPlus, Pencil, BadgePercent } from 'lucide-react';
import { fmtMoney, fmtDin, fmtNum, fmtPct, numText, DEPOSIT_TYPES } from '../../lib/format.js';
import { dinOf, oddOf, ageOf, poleLength, dayLabel, firstName, personInitials, chipLayout, lastVisitOffer } from '../../lib/rental/model.js';
import { MoneyInput, PercentInput, Popover, useScanGuard } from '../../components/ui.jsx';
import { useMedia } from '../../lib/hooks.js';
import { COUNTRIES } from '../../components/CustomerModal.jsx';
import { DateField } from '../../components/ListKit.jsx';
import { fmtTime, fmtDate, DATE_HINT } from '../../lib/format.js';
import { emailOdd, BAND_FIELDS } from '../customer.js';
import { BandInput, LastNameCombo, bandState } from './BandInput.jsx';

/** Fahrkönnen: Wert, Kurzform, volle Bezeichnung (leer = Typ I angenommen) */
export const SKILLS = [['', '–', 'nicht erfragt – Typ I angenommen'], ['-1', 'I-', 'Typ I- (sehr vorsichtig)'], ['1', 'I', 'Typ I (vorsichtig)'], ['2', 'II', 'Typ II (durchschnittlich)'], ['3', 'III', 'Typ III (sportlich)']];
/** Schnellwahl der Dauer (J14) */
const QUICK_DAYS = [1, 3, 6, 7];
const tage = (n) => `${n} ${n === 1 ? 'Tag' : 'Tage'}`;
/** Vorname für Chips und Raster (lebt in model.js, hier für Raster und Unterleiste weitergereicht) */
export { firstName };
/**
 * Maße der Chip-Reihe je Dichte (px, passend zu styles.css „Gruppe (G3)“): Breite der Reihe zwischen ‹ und ›, „+n“-Knopf,
 * Abstand; Chip = Kürzel + Vorname (Zeichen × Zeichenbreite, höchstens die max-width des Namens) + Zahl im Chip; lv = Platz
 * des Mitfahrer-Angebots. Die Schätzung darf knapp daneben liegen: der Name kürzt dann mit „…“, Kürzel und Zahl nie.
 */
const CHIPS = {
  L: { max: 4, budget: 228, more: 42, gap: 4, ini: 36, iniEmpty: 30, char: 7.4, nameMax: 84, named: 4, count: 12, lv: 96 },
  S: { max: 3, budget: 159, more: 26, gap: 4, ini: 31, iniEmpty: 26, char: 6.9, nameMax: 52, named: 4, count: 11, lv: 66 }
};
const chipDims = (persons, c) => ({
  ...c,
  base: (k) => (persons[k]?.items.length ? c.ini : c.iniEmpty),
  extra: (k) => c.named + Math.min(firstName(persons[k]?.name || `Person ${k + 1}`).length * c.char, c.nameMax) + (persons[k]?.items.length ? c.count : 4)
});

/** Zeile mit Beschriftung links (DESIGN §2.2) */
function Row({ label, htmlFor, children, wide, className = '' }) {
  return (
    <div className={`dk-r ${wide ? 'wide' : ''} ${className}`}>
      {label != null && (htmlFor ? <label className="dk-lab" htmlFor={htmlFor}>{label}</label> : <span className="dk-lab">{label}</span>)}
      <div className="dk-fx">{children}</div>
    </div>
  );
}

/**
 * cust: useDeskCustomer (form, base, changed, remote, isNew, loaded, busy); band: Aktionen der Seite –
 *   setField(k, v)  Bandfeld ändern (zieht Name/Jahrgang der Kundenperson mit)
 *   pick(kunde)     Treffer der Nachname-Suche laden
 *   create(text)    „„Eingabe“ als neuen Kunden erfassen“
 *   markNew()       Nachname-Suche ohne Wahl in ein anderes Bandfeld verlassen → Neukunde-Modus (§1.3)
 *   save()          „Kunde speichern“ / „Kunde anlegen“ (wie Strg+S)
 */
/**
 * Lesekarte statt Formular (Befund „Kopf als Infokarte“): geladener Kunde, nicht über den Stift geöffnet, keine offenen
 * Änderungen an Bandfeldern, nichts an anderem Platz geändert, Datum lesbar. Geänderte Maße der Kundenperson stehen in den
 * Kacheln (G3) und halten die Karte nicht offen – „Kunde speichern“ erscheint dann in der Karte.
 */
export function readingOf(cust, editing) {
  if (!cust.loaded || editing || cust.dateBad) return false;
  if (cust.changed.some((k) => BAND_FIELDS.includes(k))) return false;
  return !Object.keys(cust.remote || {}).some((k) => BAND_FIELDS.includes(k));
}

/**
 * editing: Formular über den Stift geöffnet; onEdit(true) öffnet es (Fokus Nachname), onEdit('feld') öffnet es mit Fokus auf
 * dieses Bandfeld, onEdit(false) schließt es wieder (Kundenkarte).
 */
export default function FormBand({ d, cust, band, idle, priceList, settings, editing, onEdit, onScanCode, onCloseCustomer, onWalkin, onTakeOver, onResList, onDays, onDiscount, backToScan, focusScan, onAddPerson, scanForPerson }) {
  const reading = readingOf(cust, editing);
  return (
    <div className="dk-form" data-mode={reading ? 'read' : 'form'}>
      {reading ? (
        <CustomerCard d={d} cust={cust} band={band} onCloseCustomer={onCloseCustomer} onEdit={onEdit} />
      ) : (
        <CustomerGroup d={d} cust={cust} band={band} idle={idle} settings={settings} editing={editing} onEdit={onEdit} onScanCode={onScanCode} onCloseCustomer={onCloseCustomer} onWalkin={onWalkin} focusScan={focusScan} />
      )}
      <ContactGroup d={d} cust={cust} band={band} reading={reading} onEdit={onEdit} onScanCode={onScanCode} backToScan={backToScan} focusScan={focusScan} />
      <GroupPanel d={d} cust={cust} idle={idle} onAddPerson={onAddPerson} backToScan={backToScan} focusScan={focusScan} scanForPerson={scanForPerson} />
      <RentalGroup d={d} idle={idle} priceList={priceList} settings={settings} onDays={onDays} onDiscount={onDiscount} onScanCode={onScanCode} onTakeOver={onTakeOver} onResList={onResList} backToScan={backToScan} />
    </div>
  );
}

/* ---------------------------------------------------------------- G1 Kunde */
/** Eigenschaften eines Bandfelds aus dem Kundenzustand */
const fieldOf = (cust, band, onScanCode, focusScan) => (k) => ({
  value: cust.form[k],
  onChange: (v) => band.setField(k, v),
  changed: cust.changed.includes(k),
  remote: cust.remote?.[k],
  onScan: onScanCode,
  focusScan,
  readOnly: cust.walkin || undefined
});

/** volle Jahre seit einem ISO-Datum (Geburtstag mitgezählt), sonst null */
function yearsSince(iso, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return null;
  let y = now.getFullYear() - Number(m[1]);
  if (now.getMonth() + 1 < Number(m[2]) || (now.getMonth() + 1 === Number(m[2]) && now.getDate() < Number(m[3]))) y -= 1;
  return y >= 0 && y < 130 ? y : null;
}
const txt = (v) => String(v ?? '').trim();
/**
 * Breite eines Kachelfelds nach Inhalt, damit die Einheit direkt hinter der Zahl steht: Ziffern tabellarisch = 1ch,
 * Komma/Punkt schmal, dazu etwas Luft für die Schreibmarke
 */
const chw = (v) => {
  const t = String(v ?? '');
  const narrow = (t.match(/[,.\s]/g) || []).length;
  return { width: `${Math.max(1, t.length - narrow + narrow * 0.45) + 0.25}ch` };
};
/** Kachel-Beschriftung lang/kurz – welche gilt, entscheidet die Breite der Kachel (styles.css, @container) */
const TL = ({ l, s }) => <><span className="tl-long">{l}</span><span className="tl-short" title={l}>{s}</span></>;

/**
 * G1 als Lesekarte (Entwurf B/A „Kunde“): Kürzel-Kreis, Name groß mit Abzeichen, darunter Code · Kunde seit; Adresse, Mobil,
 * Geb., E-Mail nur, wenn ausgefüllt. Stift = Formular (onEdit), × = Kunde schließen (F12). Geänderte Maße der Kundenperson
 * (Kacheln in G3) → „Kunde speichern“ statt Stift. Laufkunde: kein Stift (Daten werden nicht gespeichert).
 */
/** Knöpfe der Kundenkarte: „Kunde speichern“ (nur bei geänderten Maßen), Stift, × */
function CardActions({ cust, band, dirty, onEdit, onCloseCustomer }) {
  return (
    <span className="dk-ch-act">
      {dirty ? (
        <button type="button" className="dk-mini" aria-disabled={cust.busy || undefined} title={cust.busy ? 'Wird gespeichert …' : `${cust.changedText()} speichern (Strg+S)`} onClick={() => !cust.busy && band.save()}>
          Kunde speichern
        </button>
      ) : null}
      {!cust.walkin ? (
        <button type="button" className="dk-ib sm" aria-label="Kunde bearbeiten" title="Kundendaten bearbeiten" onClick={() => onEdit(true)}><Pencil size={14} /></button>
      ) : null}
      <button type="button" className="dk-ib sm" aria-label="Kunde schließen" title="Kunde schließen (F12)" onClick={onCloseCustomer}><X size={15} /></button>
    </span>
  );
}

function CustomerCard({ d, cust, band, onCloseCustomer, onEdit }) {
  const c = cust.loaded;
  const f = cust.form;
  const blocked = !!(c.blocked || d.s.customer?.blocked);
  const since = /^\d{4}/.test(String(c.created_at || '')) ? String(c.created_at).slice(0, 4) : '';
  const place = [txt(f.zip), txt(f.city)].filter(Boolean).join(' ');
  const addr = [txt(f.street), place].filter(Boolean).join(', ');
  const country = txt(f.country);
  const age = yearsSince(f.birth_date);
  const ini = `${txt(f.first_name).charAt(0)}${txt(f.last_name).charAt(0)}`.toUpperCase() || '?';
  const dirty = !cust.walkin && cust.changed.length > 0; // hier nur Maße der Kundenperson (Bandfelder öffnen das Formular)
  const lines = [
    addr || (country && country !== 'AT')
      ? ['Adresse', <>{addr ? <span className="dk-ell" title={addr}>{addr}</span> : null}{country ? <span className="dk-cc" title={COUNTRIES.find(([k]) => k === country)?.[1] || country}>{country}</span> : null}</>]
      : null,
    txt(f.phone) ? ['Mobil', <output aria-label="Mobil" className="dk-ell" title={f.phone}>{txt(f.phone)}</output>] : null,
    f.birth_date ? ['Geb.', <span className="dk-ell">{fmtDate(f.birth_date)}{age != null ? <span className="dk-cv-m"> · {age} J.</span> : null}</span>] : null,
    txt(f.email) ? ['E-Mail', <output aria-label="E-Mail" className="dk-ell" title={f.email}>{txt(f.email)}</output>] : null
  ].filter(Boolean);
  return (
    <section className="dk-grp dk-ccard" aria-label="Kunde">
      <header className="dk-ch">
        <span className={`dk-cav ${blocked ? 'is-blocked' : ''}`} aria-hidden="true">{ini}</span>
        <div className="dk-ch-id">
          <div className="dk-ch-top">
            <h2 className="dk-cname" title={`${txt(f.first_name)} ${txt(f.last_name)}`.trim()}>
              {txt(f.first_name) ? <><output aria-label="Vorname">{txt(f.first_name)}</output>{' '}</> : null}
              <output aria-label="Nachname">{txt(f.last_name)}</output>
            </h2>
            {blocked ? <span className="dk-tag danger" title="Kunde ist gesperrt – kein neuer Verleih">gesperrt</span> : null}
            {cust.walkin ? <span className="dk-tag acc" title="Laufkunde – Kundendaten werden nicht gespeichert, Zahlung sofort (Karte oder Bar)">Laufkunde</span> : null}
            <span className="dk-sp" />
            <CardActions cust={cust} band={band} dirty={dirty} onEdit={onEdit} onCloseCustomer={onCloseCustomer} />
          </div>
          <div className="dk-csub" title={since ? `${c.customer_no || ''} · Kunde seit ${since}` : c.customer_no || ''}>
            <output aria-label="Kunden-Code" className="dk-ccode">{c.customer_no || ''}</output>
            {/* S: nur der Code (ganz), „Kunde seit“ steht im title */}
            {since ? <span className="dk-cv-m dk-s-hide"> · Kunde seit {since}</span> : null}
          </div>
        </div>
      </header>
      {lines.length ? (
        <dl className="dk-cinfo">
          {lines.map(([k, v]) => (
            <div key={k} className={`dk-ci ${k === 'E-Mail' ? 'is-mail' : ''}`}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="dk-cempty">
          {cust.walkin ? 'Ohne Kundendaten – Zahlung sofort' : <>Keine Kontaktdaten · <button type="button" className="dk-link" onClick={() => onEdit('phone')}>ergänzen</button></>}
        </p>
      )}
    </section>
  );
}

function CustomerGroup({ d, cust, band, idle, settings, editing, onEdit, onScanCode, onCloseCustomer, onWalkin, focusScan }) {
  const c = cust.loaded;
  const f = cust.form;
  const fld = fieldOf(cust, band, onScanCode, focusScan);
  const walkinSet = !!String(settings?.walkin_customer_no || '').trim();
  const country = f.country || '';
  const known = !country || COUNTRIES.some(([k]) => k === country);
  const blocked = !!(c?.blocked || d.s.customer?.blocked);
  const notes = String(f.notes || '').trim();
  const focusNote = () => document.getElementById('dk-notes')?.focus();
  const canSave = c ? cust.changed.length > 0 : cust.isNew;
  const saveTitle = cust.busy ? 'Wird gespeichert …' : !canSave ? 'Keine Änderungen' : c ? `${cust.changedText()} speichern (Strg+S)` : 'Neuen Kunden anlegen (Strg+S)';
  const st = (k) => bandState({ changed: cust.changed.includes(k), remote: cust.remote?.[k] });
  const geb = st('birth_date');
  // S: „Geb.“ steht nicht neben dem Feld (Platz für die Mobilnummer) – Platzhalter und title nennen es
  const narrow = useMedia('(max-width: 1600px)');
  return (
    <section className="dk-grp" aria-label="Kunde">
      <header className="dk-gh">
        <span className="dk-gh-t">Kunde</span>
        {blocked ? <span className="dk-tag danger" title="Kunde ist gesperrt – kein neuer Verleih">gesperrt</span> : null}
        {!c && cust.newMode ? <span className="dk-tag acc" title="Neuer Kunde – wird mit „Kunde anlegen“ (Strg+S) oder beim Kassieren angelegt">neu</span> : null}
        {c && cust.walkin ? <span className="dk-tag acc" title="Laufkunde – Kundendaten werden nicht gespeichert, Zahlung sofort (Karte oder Bar)">Laufkunde</span> : null}
        {cust.dateBad ? <span className="dk-tag warn" title={DATE_HINT}>Datum prüfen</span> : null}
        {notes ? (
          <button type="button" className="dk-tag warn dk-tag-btn" title={notes} onClick={focusNote}>
            <TriangleAlert size={12} aria-hidden="true" /> Hinweis
          </button>
        ) : null}
        <span className="dk-sp" />
        {c && editing && !cust.changed.some((k) => BAND_FIELDS.includes(k)) ? (
          <button type="button" className="dk-ib sm dk-done" aria-label="Bearbeiten beenden" title="Zurück zur Kundenkarte" onClick={() => onEdit(false)}><Check size={15} /></button>
        ) : null}
        {(c && !cust.walkin) || cust.isNew ? (
          <button type="button" className="dk-mini" aria-disabled={!canSave || cust.busy || undefined} title={saveTitle} onClick={() => canSave && !cust.busy && band.save()}>
            {c ? 'Kunde speichern' : 'Kunde anlegen'}
          </button>
        ) : (
          !c && (
            <button
              type="button"
              className="dk-mini"
              aria-disabled={!walkinSet || !onWalkin || undefined}
              title={walkinSet ? `Ohne Kundendaten verleihen – auf das Laufkunden-Konto ${settings.walkin_customer_no}` : 'In den Einstellungen keinen Laufkunden festgelegt'}
              onClick={() => walkinSet && onWalkin?.()}
            >
              Laufkunde
            </button>
          )
        )}
      </header>
      <div className="dk-rows">
        <Row label="Code" htmlFor="dk-code">
          {c ? (
            <>
              <span className="dk-ro-wrap">
                <input id="dk-code" className="dk-in ro" aria-label="Kunden-Code" value={c.customer_no || ''} readOnly title={c.customer_no} />
                <Lock size={12} className="dk-lock" aria-hidden="true" />
              </span>
              <button type="button" className="dk-ib" aria-label="Kunde schließen" title="Kunde schließen (F12)" onClick={onCloseCustomer}><X size={15} /></button>
            </>
          ) : (
            <input
              id="dk-code"
              className="dk-in grow"
              aria-label="Kunden-Code"
              placeholder={cust.newMode ? 'neu' : 'K-…'}
              autoComplete="off"
              spellCheck={false}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  focusScan();
                  return;
                }
                if (e.key !== 'Enter') return;
                e.preventDefault();
                const v = e.currentTarget.value.trim();
                e.currentTarget.value = '';
                if (v) onScanCode(v);
                else focusScan();
              }}
              title={cust.newMode ? 'Neuer Kunde – die Kundennummer vergibt das Anlegen' : 'Kundennummer eingeben oder Karte scannen – Enter lädt den Kunden'}
            />
          )}
        </Row>
        <Row label="Name" htmlFor="dk-last">
          {c ? (
            <BandInput id="dk-last" label="Nachname" className="grow" {...fld('last_name')} warn={!String(f.last_name || '').trim() ? 'Nachname fehlt' : null} />
          ) : (
            <LastNameCombo
              id="dk-last"
              value={f.last_name}
              onChange={(v) => band.setField('last_name', v)}
              onPick={band.pick}
              onCreate={band.create}
              onLeave={(e) => {
                // §1.3: ohne Wahl in ein anderes Bandfeld weiter → Neukunde (ein reiner Suchbegriff ist noch keiner)
                const to = e.relatedTarget;
                if (String(f.last_name || '').trim().length >= 2 && to?.matches?.('input, select, textarea') && to.closest('.dk-form')) band.markNew?.();
              }}
              onScan={onScanCode}
              focusScan={focusScan}
              changed={false}
              placeholder={idle ? 'Nachname' : ''}
            />
          )}
          <BandInput label="Vorname" className="grow" {...fld('first_name')} />
        </Row>
        <Row label="Adresse" htmlFor="dk-street">
          <BandInput id="dk-street" label="Adresse" className="grow" {...fld('street')} />
        </Row>
        <Row label={<><span className="dk-s-hide">PLZ / Ort</span><span className="dk-s-only">PLZ/Ort</span></>} htmlFor="dk-zip">
          <BandInput id="dk-zip" label="PLZ" className="w-zip" {...fld('zip')} />
          <BandInput label="Ort" className="grow" {...fld('city')} />
          <select
            className={`dk-in w-cc ${st('country').cls}`}
            aria-label="Staat"
            value={country}
            disabled={cust.walkin}
            title={st('country').title || COUNTRIES.find(([k]) => k === country)?.[1] || country || 'Staat'}
            onChange={(e) => band.setField('country', e.target.value)}
          >
            <option value="">–</option>
            {COUNTRIES.map(([k, l]) => <option key={k} value={k} title={l}>{k}</option>)}
            {!known ? <option value={country}>{country}</option> : null}
          </select>
        </Row>
        <Row label="Mobil" htmlFor="dk-phone">
          <BandInput id="dk-phone" label="Mobil" className="grow" inputMode="tel" {...fld('phone')} />
          <span className="dk-u lab dk-geb">Geb.</span>
          <DateField
            className={`dk-in w-date dk-geb ${geb.cls}`}
            aria-label="Geb.Dat."
            {...(narrow && { placeholder: 'Geb.Dat.', ...(!cust.dateBad && { title: 'Geburtsdatum (TT.MM.JJJJ)' }) })}
            value={f.birth_date || ''}
            disabled={cust.walkin}
            onChange={(iso) => band.setField('birth_date', iso)}
            onBad={(b) => cust.setDateBad(b)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === 'Escape') {
                e.preventDefault();
                focusScan();
              }
            }}
            {...(geb.title && { title: geb.title })}
          />
        </Row>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- G2 Kontakt & Kaution */
/** Zeile „Kaution“: Art + Betrag mit Vorschlag (SPEC §1.5) – in Formular und Lesekarte gleich (gehört zum Verleih) */
function DepositRow({ d, backToScan, onScanCode, focusScan }) {
  const { deposit } = d.s;
  const { depositSuggestion, depositNoType } = d.totals;
  const sugg = !deposit.amount && depositSuggestion > 0;
  // S: ganze Euro ohne „,00“, sonst wie bei L
  const suggShort = sugg && Number.isInteger(Number(depositSuggestion)) ? String(depositSuggestion) : sugg ? fmtNum(depositSuggestion) : '';
  return (
    <Row label="Kaution" htmlFor="dk-dep-type">
      <select
        id="dk-dep-type"
        className={`dk-in w-dep ${deposit.type ? '' : 'is-empty'} ${depositNoType ? 'is-warn' : ''}`}
        aria-label="Kaution Art"
        value={deposit.type}
        title={depositNoType ? 'Kaution: Art wählen' : 'Art der Kaution'}
        onChange={(e) => { d.set((x) => ({ deposit: { amount: x.deposit.amount, type: e.target.value, auto: false } })); backToScan(); }}
      >
        <option value="">wählen</option>
        {DEPOSIT_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
      <span className="dk-dep-amt grow">
        {/* Scanner im Feld: Wert bleibt, der Code geht wie im Scanfeld an den Scan-Router (SPEC §4.10) */}
        <MoneyInput value={deposit.amount} placeholder={sugg ? '' : '0,00'} ariaLabel="Kaution Betrag" className="dk-money"
          onChange={d.setDepositAmount} onScan={(code) => { onScanCode(code); focusScan(); }}
          onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), focusScan())} />
        {/* Kautionsvorschlag (SPEC §1.5, DESIGN §1.4 G2 Zeile 3): Knopf „Vorschlag € X“ im leeren Betragsfeld – das Feld selbst
            bleibt leer („0,00“ erst ohne Vorschlag), ein Klick links daneben tippt einen eigenen Betrag.
            L und S gleich: „+ 180,00“ in Mindestschrift (nie ein gestapeltes 10-px-Wort über dem Betrag – das Feld ist dafür zu schmal);
            „Vorschlag“ steht in title und aria-label, das € des Felds tritt zurück, solange der Vorschlag steht. S: ganze Euro ohne
            „,00“ („+ 230“) – das Feld ist dort nur gut 60 px breit */}
        {sugg && (
          <button type="button" className="dk-sugg" aria-label={`Vorschlag ${fmtMoney(depositSuggestion)}`} title={`Vorschlag ${fmtMoney(depositSuggestion)} übernehmen – Summe der Kautionen der gewählten Kategorien, Art „Bar“ wird vorbelegt`}
            onClick={() => { d.setDepositAmount(fmtNum(depositSuggestion)); backToScan(); }}>
            <span className="dk-sugg-s"><span aria-hidden="true">+</span><span className="dk-s-hide">{fmtNum(depositSuggestion)}</span><span className="dk-s-only">{suggShort}</span></span>
          </button>
        )}
      </span>
    </Row>
  );
}

/** kurze/lange Beschriftung (S: Kurzform ohne Ellipse) */
const Lab = ({ l, s }) => <><span className="dk-s-hide">{l}</span><span className="dk-s-only" title={l}>{s}</span></>;

function ContactGroup({ d, cust, band, reading, onEdit, onScanCode, backToScan, focusScan }) {
  const f = cust.form;
  const fld = fieldOf(cust, band, onScanCode, focusScan);
  const { deposit } = d.s;
  const hasCust = !!cust.loaded || cust.isNew || !!d.s.customer;
  const idOdd = deposit.type === 'ausweis' && hasCust && !String(f.id_document || '').trim();
  const notes = String(f.notes || '');
  const dep = <DepositRow d={d} backToScan={backToScan} onScanCode={onScanCode} focusScan={focusScan} />;
  if (reading) {
    const hotel = txt(f.hotel);
    const idno = txt(f.id_document);
    const note = notes.trim();
    return (
      <section className="dk-grp dk-cread" aria-label="Kontakt und Kaution">
        <header className="dk-gh">
          <span className="dk-gh-t">Kontakt & Kaution</span>
        </header>
        <div className="dk-rows">
          {dep}
          {idOdd ? (
            <Row label={<Lab l="Ausweis" s="Ausw." />}>
              <button type="button" className="dk-tag warn dk-tag-btn dk-fill" title="Kaution „Ausweis“ – Ausweis-Nr. eintragen" onClick={() => onEdit('id_document')}>
                <TriangleAlert size={12} aria-hidden="true" /> Ausweis-Nr. fehlt
              </button>
            </Row>
          ) : idno ? (
            <Row label={<Lab l="Ausweis" s="Ausw." />}><output aria-label="Ausweis-Nr." className="dk-val dk-ell" title={idno}>{idno}</output></Row>
          ) : null}
          {hotel ? <Row label="Hotel"><output aria-label="Hotel" className="dk-val dk-ell" title={hotel}>{hotel}</output></Row> : null}
          {note ? (
            <button type="button" className="dk-cnote" title={`${note} – Klick: bearbeiten`} onClick={() => onEdit('notes')}>
              <TriangleAlert size={14} aria-hidden="true" /><span>{note}</span>
            </button>
          ) : null}
          {!hotel && !idno && !idOdd && !note && !cust.walkin ? (
            <button type="button" className="dk-cadd" onClick={() => onEdit('hotel')} title="Hotel, Ausweis-Nr. oder Hinweis eintragen">
              <Plus size={13} aria-hidden="true" /><span>Hotel, Ausweis, Hinweis</span>
            </button>
          ) : null}
        </div>
      </section>
    );
  }
  return (
    <section className="dk-grp" aria-label="Kontakt und Kaution">
      <header className="dk-gh">
        <span className="dk-gh-t">Kontakt & Kaution</span>
      </header>
      <div className="dk-rows">
        <Row label="E-Mail" htmlFor="dk-email">
          <BandInput id="dk-email" label="E-Mail" className="grow" inputMode="email" {...fld('email')} warn={emailOdd(f.email) ? 'E-Mail-Adresse prüfen' : null} />
        </Row>
        <Row label="Hotel" htmlFor="dk-hotel"><BandInput id="dk-hotel" label="Hotel" className="grow" {...fld('hotel')} /></Row>
        {dep}
        <Row label={<Lab l="Ausweis" s="Ausw." />} htmlFor="dk-idno">
          <BandInput id="dk-idno" label="Ausweis-Nr." className={`grow ${idOdd ? 'is-hl' : ''}`} {...fld('id_document')} warn={idOdd ? 'Ausweis-Nr. fehlt' : null} placeholder={idOdd ? 'Ausweis-Nr. fehlt' : ''} />
        </Row>
        <Row label={<Lab l="Hinweis" s="Hinw." />} htmlFor="dk-notes" className="tall">
          <BandInput id="dk-notes" label="Hinweis" multiline className="dk-note grow" {...fld('notes')} data-filled={notes.trim() ? '1' : undefined} title={notes.trim() || 'Hinweis zum Kunden (in der Verleihmaske sichtbar)'} />
        </Row>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- G3 Gruppe */
function GroupPanel({ d, cust, idle, onAddPerson, backToScan, focusScan, scanForPerson }) {
  const { persons, active, customer } = d.s;
  const n = persons.length;
  const i = Math.min(active, Math.max(0, n - 1));
  const p = persons[i];
  const guard = useScanGuard();
  const narrow = useMedia('(max-width: 1600px)');
  const [more, setMore] = useState(false);
  const canAdd = !!customer;
  const go = (k) => {
    d.set({ active: k });
    backToScan();
  };
  const upd = (patch) => d.updatePerson(i, patch);
  const age = p ? ageOf(p.birth_year) : null;
  const assumed = p && !['-1', '1', '2', '3'].includes(String(p.skier_type ?? ''));
  // Alter steht klein in der Kachel „Jahrgang“; „Typ I angenommen“ färbt die Kachel „Können“ (statt Text im Kopf, der kürzte)
  const skillGuess = !!(assumed && (p.height_cm || p.weight_kg));
  const din = p ? dinOf(p) : { din: null };
  const odd = p ? oddOf(p) : [];
  const needs = !!p?.items.some((x) => x.needs_din);
  const pole = p ? poleLength(p.height_cm) : null;
  const badOf = Object.fromEntries(odd.map((o) => [o.field, o.text]));
  // Maße der Kundenperson gehören zum Kundenstamm: geändert/an anderem Platz geändert wie die Bandfelder markieren
  const mk = (k) => (p?.is_customer && cust ? bandState({ changed: cust.changed.includes(k), remote: cust.remote?.[k] }) : { cls: '', title: '' });
  /** Feld der aktiven Person: Scanner-Eingabe → Feld behält seinen Wert, Artikel geht an diese Person; Enter → Scanfeld */
  const fieldKey = (k) => (e) => {
    const hit = guard(e);
    if (hit) {
      e.preventDefault();
      upd({ [k]: hit.before });
      scanForPerson(hit.code, i);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      focusScan();
    }
  };
  /** Name: Scanner (schnelle Folge) oder Ziffernfolge ≥ 4 am Ende → Artikel an diese Person (NR onNameKey) */
  const nameKey = (e) => {
    const raw = guard(e);
    // nur ein Code mit Ziffer gilt als Scan – ein schnell getippter Name („Lena“ + Enter) bleibt der Name
    const hit = raw && /\d/.test(raw.code) ? raw : null;
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const m = hit ? null : String(e.currentTarget.value).match(/^(.*?)\s*(\d{4,})$/);
    if (hit || m) {
      upd({ name: (hit ? hit.before : m[1]).trim() });
      scanForPerson(hit ? hit.code : m[2], i);
      return;
    }
    focusScan();
  };
  const val = (k, opts = {}) => (p ? (opts.dec ? numText(p[k] ?? '') : p[k] ?? '') : '');
  /** Wertekachel eines Maßes: Beschriftung oben, darunter das Feld (große Zahl) mit Einheit; leer zeigt „–“ */
  const tile = (k, short, label, unit, opts = {}) => (
    <label className={`dk-tl ${badOf[k] ? 'is-warn' : ''}`} title={badOf[k] ? `${badOf[k]} – ungewöhnlich, bitte prüfen` : mk(k).title || label}>
      <span className="dk-tl-l">{short}</span>
      <span className="dk-tl-v dk-unit" data-u={unit}>
        <input
          className={`dk-tl-in ${mk(k).cls}`}
          aria-label={label}
          inputMode={opts.dec ? 'decimal' : 'numeric'}
          autoComplete="off"
          placeholder="–"
          disabled={!p}
          value={val(k, opts)}
          style={chw(val(k, opts))}
          onChange={(e) => upd({ [k]: e.target.value })}
          onKeyDown={fieldKey(k)}
        />
        <i className="dk-tl-u" aria-hidden="true">{unit}</i>
      </span>
    </label>
  );
  const zTitle = !p ? '' : p.din_manual ? 'Z-Wert selbst eingegeben – Klick: automatisch rechnen' : din.din == null ? (needs ? 'Für den Z-Wert Gewicht und Sohlenlänge eingeben' : 'kein Z-Wert nötig') : odd.length ? `Maße prüfen: ${odd.map((o) => o.text).join(', ')}` : `nach ISO 11088 berechnet${din.code ? ` · Code ${din.code}` : ''} – Klick: selbst eingeben`;
  const zState = !p ? 'none' : p.din_manual ? 'hand' : din.din == null ? (needs ? 'missing' : 'none') : odd.length ? 'check' : 'calc';

  const canRemove = !!p && !p.is_customer && n > 1;
  const inis = personInitials(persons);
  const who = (x, k) => x.name || `Person ${k + 1}`;
  const chipTitle = (x, k) => `${who(x, k)}${x.birth_year ? ` · Jg. ${x.birth_year}` : ''} · ${x.items.length === 1 ? '1 neue Position' : `${x.items.length} neue Positionen`}`;
  // Mitfahrer vom letzten Mal (SPEC §2.4): Angebot in der Chip-Reihe – es nimmt dort Platz, die Chips bekommen den Rest
  const lv = lastVisitOffer(d.s, d.lastVisit);
  // jede sichtbare Person mit Vornamen und Zahl im Chip (nie ein Kürzel mit schwebender Hochzahl); was nicht passt → „+n“
  const dims = narrow ? CHIPS.S : CHIPS.L;
  const lay = chipLayout(n, i, { ...chipDims(persons, dims), allNamed: true, budget: dims.budget - (lv ? dims.lv : 0) });

  return (
    <section className="dk-grp dk-group" role="group" aria-label="Gruppe">
      <header className="dk-gh">
        <span className="dk-gh-t">{n ? `Person ${i + 1} von ${n}` : 'Person'}</span>
        {/* Alter ganz oder gar nicht: wird die Gruppe zu schmal, blendet styles.css es aus (nie „31…“) */}
        {age != null ? <span className="dk-gh-meta dk-gh-age" title={`Alter aus Jahrgang ${p.birth_year}`}>· {age} J.</span> : null}
        <span className="dk-sp" />
        {/* nicht in der Tab-Folge: Tab aus „Jahrgang“ geht zu „Größe“, ein reflexhaftes Enter löscht keine Person */}
        <button
          type="button"
          className="dk-ib sm dk-gh-del"
          tabIndex={-1}
          aria-label="Person entfernen"
          aria-disabled={!canRemove || undefined}
          title={!p ? 'Keine Person' : n <= 1 ? 'Nur eine Person – nicht entfernbar' : p.is_customer ? 'Die Person des Kunden bleibt' : `${who(p, i)} entfernen`}
          onClick={() => canRemove && d.removePerson(i)}
        >
          <Trash2 size={14} />
        </button>
        <button type="button" className="dk-mini dk-gh-add" aria-label="Person hinzufügen" title={canAdd ? 'Person hinzufügen (F10)' : 'Zuerst einen Kunden laden'} aria-disabled={!canAdd || undefined} onClick={onAddPerson}>
          <Plus size={13} aria-hidden="true" /><span className="dk-s-hide">Person</span>
        </button>
      </header>
      <div className="dk-rows">
        <div className="dk-r span">
          <div className="dk-chips">
            <button type="button" className="dk-ib sm" aria-label="Vorherige Person" title={i > 0 ? 'Vorherige Person (Strg+↑)' : 'Erste Person'} aria-disabled={i <= 0 || undefined} onClick={() => i > 0 && go(i - 1)}><ChevronLeft size={15} /></button>
            <div className="dk-chiprow">
              {n ? lay.chips.map(({ idx: k, named: wide }) => {
                const x = persons[k];
                const named = wide;
                return (
                  <button key={x.key} type="button" className={`dk-chip ${named ? '' : 'ini'}`} data-pc={(k % 6) + 1} aria-pressed={k === i} onClick={() => go(k)} title={chipTitle(x, k)}>
                    <span className="dk-ini" data-pc={(k % 6) + 1} aria-hidden="true">{inis[k]}</span>
                    {named ? <span className="dk-chip-n">{firstName(x.name) || `Person ${k + 1}`}</span> : <span className="sr-only">{who(x, k)}</span>}
                    {x.items.length ? <span className="dk-chip-c" aria-hidden="true">{x.items.length}</span> : null}
                  </button>
                );
              }) : <span className="dk-chip-none">keine Person</span>}
            </div>
            {/* außerhalb der Chip-Reihe: deren overflow würde das Popover abschneiden */}
            {lay.hidden ? (
              <span className="pop-anchor">
                <button type="button" className="dk-chip-more" aria-haspopup="menu" aria-expanded={more} aria-label={`Weitere Personen (${lay.hidden})`} title="Alle Personen der Gruppe" onClick={() => setMore(!more)}>
                  +{lay.hidden}<ChevronDown size={12} className="dk-s-hide" aria-hidden="true" />
                </button>
                <Popover open={more} onClose={() => setMore(false)} width={280} className="dk-menu dk-pplist">
                  <div className="pop-sub">Gruppe · {n} Personen</div>
                  {persons.map((x, k) => (
                    <button key={x.key} type="button" className="menu-row" aria-current={k === i || undefined} onClick={() => { setMore(false); go(k); }}>
                      <span className="dk-ini" data-pc={(k % 6) + 1} aria-hidden="true">{inis[k]}</span>
                      <span className="dk-pp-n">{who(x, k)}</span>
                      <span className="dk-pp-m">{x.birth_year ? `Jg. ${x.birth_year}` : ''}</span>
                      <span className="dk-pp-c" title={chipTitle(x, k)}>{x.items.length}</span>
                      {k === i ? <Check size={14} aria-hidden="true" /> : <i className="dk-pp-x" aria-hidden="true" />}
                    </button>
                  ))}
                </Popover>
              </span>
            ) : null}
            {lv ? (
              <span className="dk-lv">
                <button type="button" className="dk-lv-take" tabIndex={-1} aria-label={`Mitfahrer übernehmen (${lv.names})`} title={lv.title} onClick={d.takeLastVisit}>
                  <UserPlus size={13} aria-hidden="true" />
                  <span className="dk-lv-t"><span className="dk-s-hide">Mitfahrer: </span>{lv.names}</span>
                </button>
                <button type="button" className="dk-lv-x" tabIndex={-1} aria-label="Nicht übernehmen" title="Mitfahrer vom letzten Mal nicht übernehmen" onClick={() => { d.setLastVisit(null); focusScan(); }}>
                  <X size={12} aria-hidden="true" />
                </button>
              </span>
            ) : null}
            <button type="button" className="dk-ib sm" aria-label="Nächste Person" title={i < n - 1 ? 'Nächste Person (Strg+↓)' : 'Letzte Person'} aria-disabled={i >= n - 1 || undefined} onClick={() => i < n - 1 && go(i + 1)}><ChevronRight size={15} /></button>
          </div>
        </div>
        <Row label="Person" htmlFor="dk-pname">
          <input id="dk-pname" className="dk-in grow" aria-label="Name der Person" autoComplete="off" disabled={!p} placeholder={p ? `Person ${i + 1}` : ''} value={p?.name || ''} title={p?.name || undefined} onChange={(e) => upd({ name: e.target.value })} onKeyDown={nameKey} />
        </Row>
        {/* Maße als Wertekacheln (Entwurf B „Person & Maße“): große Zahl, Einheit klein; ein leeres Maß zeigt „–“ und wird mit
            einem Klick auf die Kachel getippt. Reihenfolge = Tab-Folge: Jahrgang, Größe, Gewicht, Schuh, Sohle, Können. */}
        <div className="dk-tls" role="group" aria-label="Maße">
          <label className={`dk-tl ${badOf.birth_year ? 'is-warn' : ''}`} title={badOf.birth_year ? `${badOf.birth_year} – ungewöhnlich, bitte prüfen` : age != null ? `Jahrgang ${p.birth_year} · ${age} Jahre` : 'Jahrgang'}>
            <span className="dk-tl-l"><TL l="Jahrgang" s="Jg." /></span>
            <span className="dk-tl-v dk-unit" data-u="Jg.">
              <input className={`dk-tl-in ${mk('birth_year').cls}`} aria-label="Jahrgang" inputMode="numeric" autoComplete="off" placeholder="–" disabled={!p} value={p?.birth_year ?? ''} style={chw(p?.birth_year)} onChange={(e) => upd({ birth_year: e.target.value })} onKeyDown={fieldKey('birth_year')} />
            </span>
          </label>
          {tile('height_cm', 'Größe', 'Größe (cm)', 'cm')}
          {tile('weight_kg', <TL l="Gewicht" s="Gew." />, 'Gewicht (kg)', 'kg', { dec: true })}
          {tile('shoe_size', 'Schuh', 'Schuh (EU)', 'EU', { dec: true })}
          {tile('sole_length_mm', 'Sohle', 'Sohle (mm)', 'mm')}
          <label className={`dk-tl ${skillGuess ? 'is-warn' : ''}`} htmlFor="dk-skill" title={mk('skier_type').title || (skillGuess ? 'Fahrkönnen nicht erfragt – Typ I angenommen' : SKILLS.find(([v]) => v === String(p?.skier_type ?? ''))?.[2] || 'Können')}>
            <span className="dk-tl-l"><TL l="Können" s="Typ" /></span>
            <span className="dk-tl-v">
              <select id="dk-skill" className={`dk-tl-in dk-tl-sel ${mk('skier_type').cls}`} aria-label="Können" disabled={!p} value={p ? String(p.skier_type ?? '') : ''} onChange={(e) => { upd({ skier_type: e.target.value }); backToScan(); }}>
                {SKILLS.map(([v, l, t]) => <option key={v} value={v} title={t}>{l}</option>)}
              </select>
            </span>
          </label>
          <div className="dk-tl is-ro" title="Richtwert Alpin-Stocklänge (Größe × 0,68)">
            <span className="dk-tl-l">Stock</span>
            <span className="dk-tl-v"><b className="dk-tl-n">{pole ? pole : '–'}</b>{pole ? <i className="dk-tl-u">cm</i> : null}</span>
          </div>
          {p?.din_manual ? (
            <div className="dk-tl dk-tl-z" data-z="hand" title="Z-Wert selbst eingegeben">
              <span className="dk-tl-l"><TL l="Z-Wert" s="Z" /></span>
              <span className="dk-tl-v">
                <input className="dk-tl-in" aria-label="Z-Wert von Hand" inputMode="decimal" autoComplete="off" placeholder="–" value={numText(p.din ?? '')} style={chw(numText(p.din ?? ''))} onChange={(e) => upd({ din: e.target.value })} onKeyDown={fieldKey('din')} />
              </span>
              <button type="button" className="dk-tl-calc" aria-label="Z-Wert automatisch rechnen" title="Z-Wert wieder nach ISO 11088 aus den Maßen rechnen" onClick={() => upd({ din_manual: false })}><Calculator size={13} /></button>
            </div>
          ) : (
            <button type="button" className="dk-tl dk-tl-z" data-z={zState} disabled={!p} title={zTitle} aria-label={`Z-Wert ${zState === 'calc' ? fmtDin(din.din) : zState === 'check' ? 'prüfen' : zState === 'missing' ? 'fehlt' : 'keiner'} – selbst eingeben`} onClick={() => upd({ din_manual: true, din: din.din })}>
              <span className="dk-tl-l">{zState === 'calc' ? <Check size={12} aria-hidden="true" /> : null}<TL l="Z-Wert" s="Z" /></span>
              <span className="dk-tl-v"><b className="dk-tl-n">{zState === 'calc' ? fmtDin(din.din) : zState === 'check' ? 'prüfen' : zState === 'missing' ? 'fehlt' : '–'}</b></span>
              <PenLine size={12} className="dk-zv-pen" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- G4 Verleih */
function RentalGroup({ d, idle, priceList, settings, onDays, onDiscount, onScanCode, onTakeOver, onResList, backToScan }) {
  const { days, minDays, s, totals, resHint, badPeriod } = d;
  const { insurance, discount, reservation, end } = s;
  const pct = settings?.insurance_percent;
  const res = reservation;
  // S: das Feld ist zu schmal für „R-2026-000003“ – Kurzform ohne Jahr mit den unterscheidenden Endziffern („R-…000003“);
  // die volle Nummer steht im title
  const narrow = useMedia('(max-width: 1600px)');
  const resNo = (no) => (narrow ? String(no || '').replace(/^([A-Za-z]+)-\d{4}-/, '$1-…') : no || '');
  return (
    <section className="dk-grp" aria-label="Verleih">
      <header className="dk-gh">
        <span className="dk-gh-t">Verleih</span>
        <span className={`dk-gh-meta ${badPeriod ? 'dk-bad' : ''}`} title={badPeriod ? 'Rückgabe liegt vor der Ausgabe – Dauer oder Zeitraum korrigieren' : 'Rückgabe'}>bis {dayLabel(end)} {fmtTime(end)}</span>
      </header>
      <div className="dk-rows">
        <Row label="Dauer" htmlFor="dk-days">
          <span className="dk-stepper">
            <button type="button" className="dk-ib" aria-label="Einen Tag weniger" aria-disabled={days <= minDays || undefined} title={days <= minDays ? 'Kürzer geht nicht' : 'Einen Tag weniger'} onClick={() => days > minDays && onDays(days - 1)}><Minus size={15} /></button>
            <input id="dk-days" className={`dk-in w-days ${badPeriod ? 'is-warn dk-bad-in' : ''}`} aria-label="Dauer" aria-invalid={badPeriod || undefined} inputMode="numeric" autoComplete="off" value={days}
              title={badPeriod ? 'Rückgabe liegt vor der Ausgabe – Tage eingeben oder +' : undefined}
              onChange={(e) => { const v = parseInt(e.target.value, 10); if (v > 0 && v < 100) onDays(v, true); }}
              onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), backToScan())}
              onFocus={(e) => e.target.select()} />
            <button type="button" className="dk-ib" aria-label="Einen Tag mehr" title="Einen Tag mehr" onClick={() => onDays(days + 1)}><Plus size={15} /></button>
            {badPeriod ? <span className="dk-days-t dk-bad dk-days-bad">Ende vor<br />Beginn</span> : <span className="dk-days-t">{tage(days)}</span>}
          </span>
        </Row>
        <Row label="Schnell">
          <span className="dk-quick">
            {QUICK_DAYS.map((k) => (
              <button key={k} type="button" className="dk-qd" aria-label={`Dauer ${tage(k)}`} aria-pressed={days === k} aria-disabled={k < minDays || undefined} title={k < minDays ? 'Rückgabe frühestens am Folgetag' : `Dauer ${tage(k)}`} onClick={() => k >= minDays && onDays(k)}>{k}</button>
            ))}
          </span>
        </Row>
        <Row label="Preisliste">
          <output className="dk-in ro grow dk-out" aria-label="Preisliste" title={priceList ? `${priceList} – wird nach Datum gewählt` : 'Wird nach Datum gewählt'}>
            <span className="dk-ell">{priceList || '–'}</span>
            <Lock size={12} className="dk-lock" aria-hidden="true" />
          </output>
        </Row>
        <Row label="Schutz">
          {/* S: Schalter und Satz als feste Einheit, das Rabattfeld nimmt den Rest und trägt statt des Worts ein Symbol */}
          <label className="dk-switch" title={`Bruchschutz ${fmtPct(pct)} %${insurance ? ` – ${fmtMoney(totals.insuranceFee)}` : ''}`}>
            <span className="switch"><input type="checkbox" aria-label="Bruchschutz" checked={!!insurance} onChange={(e) => { d.set({ insurance: e.target.checked }); backToScan(); }} /><i /></span>
            <span className="dk-u dk-prot">{fmtPct(pct)}&nbsp;%</span>
          </label>
          <span className="dk-sp" />
          <span className="dk-u lab dk-rabatt-l">Rabatt</span>
          <span className="dk-pct-w">
            <BadgePercent size={13} className="dk-rabatt-ico" aria-hidden="true" />
            <PercentInput value={discount} className={`dk-pct ${totals.badDiscount ? 'is-warn' : ''}`} aria-label="Rabatt" title={totals.badDiscount ? 'Rabatt nur 0–100 %' : 'Rabatt in Prozent'}
              onChange={onDiscount} onScan={(code) => { onScanCode(code); backToScan(); }}
              onBlur={() => String(discount).trim() === '' && d.set({ discount: 0 })}
              onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), backToScan())} />
          </span>
        </Row>
        <Row label={<span title="Reservierung">Reserv.</span>} htmlFor="dk-res" className="dk-r-res">
          {res ? (
            <>
              <span className="dk-ro-wrap grow">
                <input id="dk-res" className="dk-in ro" aria-label="Reservierung" value={resNo(res.reservation_no)} readOnly title={`${res.reservation_no} übernommen`} />
                <Lock size={12} className="dk-lock" aria-hidden="true" />
              </span>
              <button type="button" className="dk-mini" onClick={() => { d.dropReservation(); backToScan(); }} aria-label="Reservierung lösen" title="Reservierung vom Verleih lösen – offene Plätze fallen weg"><span className="dk-s-hide">Lösen</span><span className="dk-s-only"><Unlink size={14} aria-hidden="true" /></span></button>
            </>
          ) : (
            <>
              <input
                id="dk-res"
                className={`dk-in grow ${resHint ? 'has-offer' : ''}`}
                aria-label="Reservierung"
                placeholder={resHint ? resNo(resHint.r.reservation_no) : 'R-…'}
                autoComplete="off"
                spellCheck={false}
                disabled={false}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  const v = e.currentTarget.value.trim();
                  e.currentTarget.value = '';
                  if (v) onScanCode(v);
                }}
                title={resHint ? `Offene Reservierung ${resHint.r.reservation_no} – Knopf daneben übernimmt sie; andere Nummer eingeben, Enter übernimmt` : 'Reservierungsnummer eingeben – Enter übernimmt'}
              />
              <button type="button" className={`dk-ib ${resHint ? 'offer' : ''}`} aria-label="Reservierung übernehmen" aria-disabled={!resHint || undefined} title={resHint ? `${resHint.r.reservation_no} übernehmen` : idle ? 'Zuerst einen Kunden laden' : 'Keine offene Reservierung dieses Kunden'} onClick={() => resHint && onTakeOver(resHint.r.id)}><Undo2 size={15} /></button>
              <button type="button" className="dk-ib dk-res-list" aria-label="Reservierungsliste" title="Reservierungen öffnen" onClick={onResList}><List size={15} /></button>
            </>
          )}
        </Row>
      </div>
    </section>
  );
}
