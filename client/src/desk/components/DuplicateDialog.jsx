/**
 * Rückfrage „Kunde vielleicht schon vorhanden“ (SPEC §1.2 Neukunde Schritt 1): Liste der Treffer (Name, Kundennummer, Ort)
 * mit je einem Knopf „<Name> übernehmen“, dazu „Trotzdem neu anlegen“ und „Zurück“ (Fokus).
 * Props: open (Treffer[] | null), onDone({ pick: kunde } | 'new' | null).
 */
import { Modal, Button } from '../../components/ui.jsx';
import { customerName } from '../../lib/format.js';

export default function DuplicateDialog({ hits, onDone }) {
  const open = !!hits?.length;
  return (
    <Modal
      open={open}
      onClose={() => onDone(null)}
      title="Kunde vielleicht schon vorhanden"
      width={600}
      footer={
        <>
          <Button variant="ghost" autoFocus data-default onClick={() => onDone(null)}>Zurück</Button>
          <Button onClick={() => onDone('new')}>Trotzdem neu anlegen</Button>
        </>
      }
    >
      <p>Es gibt schon {hits?.length === 1 ? 'einen Kunden' : 'Kunden'} mit gleichem Namen oder gleicher Telefonnummer:</p>
      <ul className="dk-dup-list">
        {(hits || []).map((c) => {
          const name = customerName(c) || c.customer_no;
          return (
            <li key={c.id}>
              <span className="dk-dup-who">
                <b>{name}</b>
                <span className="muted">{[c.customer_no, c.phone, c.city].filter(Boolean).join(' · ')}</span>
              </span>
              <Button size="sm" onClick={() => onDone({ pick: c })}>{name} übernehmen</Button>
            </li>
          );
        })}
      </ul>
    </Modal>
  );
}
