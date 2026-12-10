import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import { api } from '../lib/api.js';
import { canLeave } from '../lib/leaveGuard.js';
import { useAuth } from '../lib/auth.jsx';
import { flatItems, textOf } from '../lib/menu.js';
import { useMenuRunner } from '../lib/menuActions.jsx';
import { Keys, useToast, usePauseModalLock } from './ui.jsx';
import { ICONS } from './menuIcons.js';
import CustomerModal from './CustomerModal.jsx';
import { useUniSearch, UniResults, Hi, newCustomerFrom, LIMITS_LOW } from './UniSearch.jsx';

/** Suchtext eines Menüeintrags: Text, Stichwörter (auch Begriffe der Vorlage wie „kassa“, „vls“) und Menüname */
const hay = ({ item, menu, path }, ctx) => `${textOf(item.label, ctx)} ${item.words || ''} ${menu.label} ${path}`.toLowerCase();

/** Suche Strg+K: dieselben Treffer und Aktionen wie das große Feld der Theke, dazu die Funktionen */
export default function CommandPalette({ onClose, ctx }) {
  const nav = useNavigate();
  const loc = useLocation();
  const toast = useToast();
  const { can } = useAuth();
  const { state, run } = useMenuRunner();
  const [q, setQ] = useState('');
  const term = q.trim();
  const [newCust, setNewCust] = useState(null);
  const inputRef = useRef(null);
  // Fokus bleibt im Suchfeld, solange die Suche offen ist – z. B. wenn die Theke gerade verzögert ihr Scanfeld fokussiert
  const keepFocus = () =>
    setTimeout(() => {
      const i = inputRef.current;
      if (i && !i.closest('.palette-box').contains(document.activeElement)) i.focus();
    }, 0);

  // über einem offenen Dialog: die Seite (mit der Suche) ist hinter dem Dialog gesperrt – solange die Suche offen ist, nicht;
  // autoFocus griff dann noch ins Gesperrte, deshalb hier noch einmal fokussieren
  usePauseModalLock(!newCust);
  useEffect(() => {
    if (!newCust) inputRef.current?.focus();
  }, [newCust]);

  /*
   * Gruppe „Menü“: jeder sichtbare Menüeintrag (MENUE-SPEC §6.1) – ohne Suchtext die kurze Startliste (Masken, Neuer Kunde,
   * Neue Reservierung). Gesperrte erscheinen gedämpft mit Grund; Enter zeigt den Grund, die Suche bleibt offen.
   */
  const path = loc.pathname;
  const funcs = useMemo(() => {
    const t = term.toLowerCase();
    return flatItems(can, ctx)
      .filter((f) => (t ? hay(f, ctx).includes(t) : f.item.start))
      .map((f) => {
        const { item } = f;
        const st = state(item, path);
        const Icon = ICONS[textOf(item.icon, ctx)];
        const label = textOf(item.label, ctx);
        return {
          kind: 'nav', key: `f-${item.id}`, group: 'Menü', quiet: !st.on,
          lead: <span className="sr-ico">{Icon && <Icon size={18} />}</span>,
          title: <Hi text={label} q={term} />,
          sub: st.on ? f.path : `${f.path} · ${st.reason}`,
          side: st.keys ? <Keys keys={st.keys} hidden /> : null,
          action: st.on ? (item.id === 'neuerKunde' || item.id === 'neueReservierung' ? 'Anlegen' : item.to ? 'Öffnen' : 'Ausführen') : 'Gesperrt',
          go: { menu: item, on: st.on, reason: st.reason }
        };
      });
  }, [term, can, ctx, state, path]);
  const s = useUniSearch(term, LIMITS_LOW, funcs);

  // Wechsel in eine andere Maske: hat die offene Maske eine Verlassen-Sperre (Rückgabe oder Theke mit offenem Geld bzw.
  // offener Kaution aus Rückgaben, SPEC §7.3), fragt sie erst nach – auch beim Ziel „Rückgabe“.
  // Ziele auf derselben Maske fragt die Maske selbst: die Rückgabe beim Öffnen des anderen Vertrags, die Theke ('/')
  // beim Kundenwechsel über den Deep-Link (SPEC §4.4) – sonst käme dieselbe Rückfrage zweimal.
  const go = async (path, state) => {
    onClose();
    const here = (path.startsWith('/rueckgabe') && loc.pathname === '/rueckgabe') || (/^\/(\?|$)/.test(path) && loc.pathname === '/')
      || path.split('?')[0] === loc.pathname; // z. B. „System › …“ in den Einstellungen: dort fragt der Bereichswechsel selbst
    if (!here && !(await canLeave())) return;
    nav(path, state ? { state } : undefined);
  };
  /**
   * Artikel (SPEC §11): gescannt (Enter auf einen Code) → wie ein Scan auf der Theke (/?scan=); aus der Liste gewählt:
   * verliehen → Verleih auf der Theke anspringen (nichts buchen), frei → neue Position, sonst Artikel öffnen
   */
  const toArticle = (a, scanned) => {
    if (scanned) return go(`/?scan=${encodeURIComponent(a.barcode)}`);
    if (a.current?.rental_id) return go(`/?vertrag=${a.current.rental_id}`);
    if (a.status === 'available') return go(`/?artikel=${encodeURIComponent(a.barcode)}`);
    go(`/inventar?id=${a.id}`);
  };
  const exec = async (g) => {
    if (!g) return;
    if (g.menu) {
      // Menüeintrag: gesperrt → Grund, Suche bleibt offen; „Neuer Kunde“ → Neukunde-Dialog wie bisher hier in der Suche
      if (!g.on) return toast.info(g.reason);
      if (g.menu.id === 'neuerKunde') return setNewCust(newCustomerFrom(''));
      onClose();
      return run(g.menu, ctx);
    }
    if (g.expand) return s.expand(g.expand);
    if (g.create != null) return setNewCust(newCustomerFrom(g.create));
    if (g.customer) return go(`/?customer=${g.customer.id}`);
    if (g.reservation) return go(`/?reservation=${g.reservation}`);
    if (g.article) {
      try {
        return toArticle(await api.get(`/articles/barcode/${encodeURIComponent(g.article.barcode)}`), false);
      } catch (e) {
        return toast.error(e);
      }
    }
    // Theke wie Reiter/F2: immer der Startzustand (ein offener Verleih wird zur Seite gelegt)
    go(g.path, g.home ? { home: true } : null);
  };

  const onKey = (e) => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && s.move(e.key === 'ArrowDown' ? 1 : -1)) e.preventDefault();
    else if (e.key === 'Enter') {
      e.preventDefault();
      s.submit({ exec, alt: e.shiftKey, onCode: (a) => toArticle(a, true) });
    } else if (e.key === 'Escape') {
      // nur die Suche schließen – nicht zusätzlich den offenen Vertrag/die Rückgabe dahinter (Seiten hören auf window)
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  // „… als neuen Kunden anlegen“: Suche schließt, der Dialog bleibt; gespeichert → Verleih auf der Theke
  if (newCust) return <CustomerModal open customer={newCust} onClose={onClose} onSaved={(c) => go(`/?customer=${c.id}`)} />;

  return (
    <div className="palette" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette-box">
        <div className="palette-input">
          <Search size={20} />
          <input
            ref={inputRef}
            autoFocus
            onBlur={keepFocus}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
            autoComplete="off"
            spellCheck={false}
            placeholder="Kunde, Verleih, Reservierung, Barcode oder Funktion …"
            aria-label="Suchen"
          />
        </div>
        <div className="palette-res" role="listbox" aria-label="Treffer">
          <UniResults items={s.items} sel={s.sel} setSel={s.setSel} exec={exec} follow={s.moved} term={term} done={s.showing} />
        </div>
      </div>
    </div>
  );
}
