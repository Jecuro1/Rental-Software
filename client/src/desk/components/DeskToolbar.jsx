/**
 * Werkzeugleiste (DESIGN §1.3/§2.5, SPEC §8.2): role=toolbar „Werkzeuge“. Jeder Knopf trägt den vollen SPEC-Namen als
 * aria-label und im title Name + Taste bzw. den Sperrgrund. Gesperrt = aria-disabled (flach, gestrichelt), nie ausgeblendet.
 * Bei S (≤ 1600 px) zeigen einige Knöpfe nur das Symbol (Klasse ico-s) – rein per CSS, der Name bleibt.
 * tools: { [Name]: { on, reason, fn, title, kbd, pressed, danger, popup, expanded, clickable } } – clickable: gesperrt, aber ein
 * Klick öffnet trotzdem etwas (Verleihschein bei mehreren Verleihen: Auswahlliste, SPEC §6.4).
 * printPop: Auswahlliste „Verleih wählen“ unter den drei Druck-Knöpfen.
 */
import { Printer, Copy, Receipt, CalendarDays, Clock, UserSearch, UserPlus, Save, FolderOpen, PackageSearch, ArrowLeftRight, TriangleAlert, PauseCircle, Trash2, CircleHelp } from 'lucide-react';
import { useToast } from '../../components/ui.jsx';

function Tool({ name, icon: Icon, t = {}, label, short, ico, kbd, children }) {
  const toast = useToast();
  // gesperrt: Name + Grund (title „Kundenakte öffnen“ bleibt so auch gesperrt auffindbar)
  const title = t.on ? [t.title || name, kbd && `(${kbd})`].filter(Boolean).join(' ') : t.reason ? `${name} – ${t.reason}` : name;
  return (
    <button
      type="button"
      className={`dk-tool ${ico ? 'ico-s' : ''} ${t.danger ? 'danger' : ''}`}
      aria-label={name}
      aria-disabled={!t.on || undefined}
      aria-pressed={t.pressed ?? undefined}
      aria-haspopup={t.popup || undefined}
      aria-expanded={t.popup ? !!t.expanded : undefined}
      title={title}
      onClick={() => (t.on || t.clickable ? t.fn?.() : t.reason && toast.info(t.reason))}
    >
      <Icon size={16} strokeWidth={2} aria-hidden="true" />
      {children || (
        <span className="lbl">
          {short ? <><span className="lbl-l">{label ?? name}</span><span className="lbl-s">{short}</span></> : label ?? name}
        </span>
      )}
      {kbd ? <kbd aria-hidden="true">{kbd}</kbd> : null}
    </button>
  );
}

const Sep = () => <span className="dk-tb-sep" aria-hidden="true" />;

export default function DeskToolbar({ tools, period, returnTime, periodPop, printPop }) {
  return (
    <div className="dk-tb" role="toolbar" aria-label="Werkzeuge">
      <div className="pop-anchor dk-tb-grp">
        <Tool name="Verleihschein" icon={Printer} t={tools['Verleihschein']} />
        <Tool name="Duplikat" icon={Copy} t={tools['Duplikat']} ico />
        <Tool name="Rechnung" icon={Receipt} t={tools['Rechnung']} ico />
        {printPop}
      </div>
      <Sep />
      <div className="pop-anchor dk-period">
        <Tool name="Zeitraum" icon={CalendarDays} t={tools['Zeitraum']}>
          <span className="lbl dk-val"><span className="lbl-l">{period.long}</span><span className="lbl-s">{period.short}</span></span>
        </Tool>
        <Tool name="Rückgabezeit" icon={Clock} t={tools['Rückgabezeit']}>
          <span className="lbl dk-val"><span className="lbl-l"><span className="dk-tool-pre">Rückgabe</span> {returnTime}</span><span className="lbl-s">{returnTime}</span></span>
        </Tool>
        {periodPop}
      </div>
      <Sep />
      <Tool name="Kunde suchen" icon={UserSearch} t={tools['Kunde suchen']} />
      <Tool name="Neuer Kunde" icon={UserPlus} t={tools['Neuer Kunde']} />
      <Tool name="Kunde speichern" icon={Save} t={tools['Kunde speichern']} label="Kunde speichern" short="Speichern" />
      <Tool name="Kundenakte öffnen" icon={FolderOpen} t={tools['Kundenakte öffnen']} label="Akte" ico />
      <Sep />
      <Tool name="Ohne Barcode" icon={PackageSearch} t={tools['Ohne Barcode']} ico kbd="F11" />
      <Tool name="Tauschen" icon={ArrowLeftRight} t={tools['Tauschen']} ico />
      <Tool name="Schaden" icon={TriangleAlert} t={tools['Schaden']} ico />
      <Sep />
      <Tool name="Parken" icon={PauseCircle} t={tools['Parken']} />
      <Tool name="Verwerfen" icon={Trash2} t={{ ...tools['Verwerfen'], danger: true }} />
      <span className="dk-sp" />
      <Tool name="Hilfe" icon={CircleHelp} t={tools['Hilfe']} ico kbd="F1" />
    </div>
  );
}
