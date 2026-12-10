/**
 * Hinweisband (SPEC §4.1, DESIGN §2.14): schwebt unten in der Rasterkarte – im Positionsraster und im Leerzustand
 * „Heute an der Theke“ gleich. role=alert, Ton info/warn/danger, optional eine Aktion rechts, ✕ „Hinweis schließen“.
 * note = { tone, text, action: [Beschriftung, Funktion] } oder null.
 */
import { X, TriangleAlert, Info } from 'lucide-react';

export default function NoteBand({ note, onClose }) {
  if (!note) return null;
  return (
    <div className="dk-alerts">
      <div className="dk-alert" data-tone={note.tone || 'info'} role="alert">
        {note.tone === 'info' ? <Info size={16} aria-hidden="true" /> : <TriangleAlert size={16} aria-hidden="true" />}
        <span className="dk-alert-t">{note.text}</span>
        {note.action && <button type="button" className="dk-alert-act" onClick={note.action[1]}>{note.action[0]}</button>}
        <button type="button" className="dk-ib sm" title="Hinweis schließen" aria-label="Hinweis schließen" onClick={onClose}><X size={15} /></button>
      </div>
    </div>
  );
}
