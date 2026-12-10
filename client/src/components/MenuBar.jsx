import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MNEMONICS, itemsOf, isTwoCol, textOf } from '../lib/menu.js';
import { useMenuRunner } from '../lib/menuActions.jsx';
import { ChevronRight } from 'lucide-react';
import { Keys, useToast } from './ui.jsx';
import { ICONS } from './menuIcons.js';

/**
 * Menüleiste im Kopf (MENUE-SPEC §1–§3, DESIGN-B §2.3/§2.4): neun Menüs aus lib/menu.js, Einträge lösen über das
 * Aktions-Register dieselben Funktionen aus wie Werkzeugleiste, Kacheln und F-Tasten der Seite.
 * Bedienung: Klick/Überfahren · Alt antippen = Leiste · Alt+Buchstabe = Menü · ←/→ Menü · ↑/↓ Eintrag · Pos1/Ende ·
 * Enter/Leertaste · Esc (Menü → Leiste → zurück) · Tab schließt. Druckbare Zeichen (Scanner!) schließen das Menü und gehen
 * weiter ins Scanfeld; F-Tasten und Strg-Kürzel schließen und wirken wie gewohnt.
 * Untermenü (MENUE-SPEC §3.1, nur „Zuletzt bediente Kunden“): öffnet bei Überfahren nach 150 ms, per Klick, → oder Enter;
 * ← bzw. Esc schließt es wieder. subs: { [submenu]: { items: [{ id, label, sub }], empty, pick(entry) } }.
 * Ausgeblendet (statt grau): Einträge, die auf der Maske grundsätzlich nicht gehen oder ohne Kunde/Vorgang keinen Bezug haben
 * (state(…).hide, lib/menuActions.jsx); Gruppen ohne Einträge entfallen, die Menütitel bleiben. Tasten stehen als Kappen (Keys).
 */
/* Sperre der Menüleiste: Dialog, Suche, offenes Popover (Zeitraum, Benutzermenü …) oder offene Aufklappliste der
   Werkzeugleiste („Drucken ▾“, „Mehr ▾“) – dann öffnet kein Menü zusätzlich, Esc bleibt beim Offenen */
const OVERLAY = '.modal-backdrop, .palette, .popover, .dk-tb .mp';
const blocked = () => !!document.querySelector(OVERLAY);

/** Menütitel mit Zugriffsbuchstaben (unterstrichen, solange Alt gedrückt bzw. die Leiste per Tastatur aktiv ist) */
function TitleText({ label, mn }) {
  const i = label.toLowerCase().indexOf(mn);
  if (i < 0) return label;
  return <>{label.slice(0, i)}<span className="mb-u">{label[i]}</span>{label.slice(i + 1)}</>;
}

export default function MenuBar({ menus: all, ctx, path, here, badges = {}, subs = {} }) {
  const toast = useToast();
  const { state, run, fire, peek } = useMenuRunner();
  // sichtbare Einträge je Menü (Tastatur und Darstellung nutzen dieselbe Liste)
  const menus = useMemo(() => all.map((m) => ({
    ...m,
    groups: m.groups.map((g) => ({ ...g, items: g.items.filter((it) => !state(it, path).hide) })).filter((g) => g.items.length)
  })), [all, state, path]);
  const pathRef = useRef(path);
  pathRef.current = path;
  const [open, setOpen] = useState(null); // offenes Menü (id)
  const [bar, setBar] = useState(false); // Leiste per Tastatur aktiv (Alt antippen), Menü zu
  const [cur, setCur] = useState(0); // Titel mit Fokus (Index)
  const [hi, setHi] = useState(-1); // markierter Eintrag im offenen Menü
  const [alt, setAlt] = useState(false);
  const [flip, setFlip] = useState(false);
  const [sub, setSub] = useState(null); // offenes Untermenü: { idx, hi }
  const subTimer = useRef(null);
  const viaMouse = useRef(false);
  const before = useRef(null); // Fokus vor dem Öffnen
  const altTap = useRef(null);
  const root = useRef(null);
  const panel = useRef(null);

  const menuIdx = (id) => menus.findIndex((m) => m.id === id);
  const listOf = (id) => {
    const m = menus.find((x) => x.id === id);
    return m ? itemsOf(m) : [];
  };

  /** Fokus zurück (§3.3): Theke → Scanfeld, sonst das gemerkte Element */
  const restore = useCallback(() => {
    const el = before.current;
    before.current = null;
    if (pathRef.current === '/' && fire('fokus.scan')) return;
    if (el && el.isConnected && el !== document.body) el.focus?.();
    else document.activeElement?.blur?.();
  }, [fire]);

  /**
   * Fokus SOFORT (vor dem Start einer Aktion) aus dem Menü an das gemerkte Element bzw. auf der Theke ins Scanfeld: ein
   * Dialog merkt sich so dieses Element als Rückkehrziel – nicht den Menütitel, auf dem Enter/Leertaste nach Esc sonst
   * ungewollt das Menü öffnen. Die Theke meldet dafür bei 'fokus.scan' zusätzlich now() (ohne Verzögerung).
   */
  const focusBackNow = () => {
    const scanNow = pathRef.current === '/' ? peek('fokus.scan')?.now : null;
    if (scanNow) scanNow();
    else {
      const el = before.current;
      if (el && el.isConnected && el !== document.body) el.focus?.({ preventScroll: true });
    }
    const a = document.activeElement;
    if (a && root.current?.contains(a)) a.blur();
  };

  const closeAll = useCallback((back) => {
    clearTimeout(subTimer.current);
    setOpen(null);
    setSub(null);
    setBar(false);
    setHi(-1);
    setAlt(false);
    if (back) restore();
  }, [restore]);

  const remember = () => {
    const a = document.activeElement;
    if (!before.current && a && !root.current?.contains(a)) before.current = a;
  };

  const openMenu = (id, mark = 'first', mouse = false) => {
    remember();
    viaMouse.current = mouse;
    const list = listOf(id);
    clearTimeout(subTimer.current);
    setSub(null);
    setOpen(id);
    setBar(true);
    setCur(menuIdx(id));
    setHi(mark === 'first' ? 0 : mark === 'last' ? list.length - 1 : -1);
  };

  // Fokus folgt der Markierung (roving tabindex): markierter Eintrag bzw. Titel
  useEffect(() => {
    if (!bar) return;
    const r = root.current;
    if (!r) return;
    const el = open && sub && sub.hi >= 0 ? r.querySelector(`[data-si="${sub.hi}"]`)
      : open && hi >= 0 ? r.querySelector(`[data-mi="${hi}"]`) : r.querySelector(`[data-mt="${cur}"]`);
    if (el && document.activeElement !== el) el.focus({ preventScroll: true });
  }, [bar, open, hi, cur, sub]);

  // Panel am rechten Rand spiegeln
  useLayoutEffect(() => {
    setFlip(false);
    if (!open) return;
    const p = panel.current;
    if (p && p.getBoundingClientRect().right > window.innerWidth - 8) setFlip(true);
  }, [open]);

  /** Eintrag ausführen: Menü schließt sofort, Fokus zurück (focusBackNow), dann die Aktion; danach nochmals, falls er leer blieb */
  const activate = (item, st, idx) => {
    if (!st.on) {
      toast.info(st.reason);
      return;
    }
    if (item.submenu) {
      clearTimeout(subTimer.current);
      setSub({ idx, hi: (subs[item.submenu]?.items || []).length ? 0 : -1 });
      return;
    }
    closeAll(false);
    focusBackNow();
    run(item, ctx);
    setTimeout(() => {
      const a = document.activeElement;
      if (!a || a === document.body || root.current?.contains(a)) restore();
      else before.current = null;
    }, 0);
  };

  /** Eintrag des Untermenüs wählen: alles schließt, dann die Aktion (z. B. Kunde laden über den Deep-Link) */
  const pickSub = (parent, entry) => {
    closeAll(false);
    focusBackNow();
    subs[parent.submenu]?.pick?.(entry);
    setTimeout(() => {
      const a = document.activeElement;
      if (!a || a === document.body || root.current?.contains(a)) restore();
      else before.current = null;
    }, 0);
  };

  // aktueller Stand für den Tastatur-Listener (window, Capture-Phase)
  const S = useRef({});
  S.current = { open, bar, cur, hi, sub, menus, listOf, openMenu, closeAll, activate, state, path, subs, pickSub };

  useEffect(() => {
    const down = (e) => {
      const s = S.current;
      if (e.key === 'Alt') {
        if (!e.repeat) altTap.current = Date.now();
        if (!blocked()) setAlt(true);
        return;
      }
      altTap.current = null;
      // Alt+Buchstabe öffnet das Menü (Strg+Alt = AltGr bei deutscher Tastatur – nie). Der Buchstabe kommt aus e.key
      // (QWERTZ: die Y-Taste liefert e.code KeyZ); e.code nur als Rückfall, z. B. Sonderzeichen der Wahltaste am Mac.
      const ch = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : /^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : null;
      if (e.altKey && !e.ctrlKey && !e.metaKey && ch) {
        const id = MNEMONICS[ch];
        if (!id || !s.menus.some((m) => m.id === id) || blocked()) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        s.openMenu(id, 'first');
        return;
      }
      if (!s.open && !s.bar) return;
      if (blocked()) return s.closeAll(false);
      const n = s.menus.length;
      const list = s.open ? s.listOf(s.open) : [];
      const eat = () => {
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      const k = e.key;
      if (e.ctrlKey || e.metaKey || e.altKey || /^F\d{1,2}$/.test(k)) return s.closeAll(true); // wirkt danach wie gewohnt
      // offenes Untermenü: ↑/↓/Pos1/Ende darin, ← oder Esc schließt es, Enter wählt
      if (s.open && s.sub) {
        const parent = list[s.sub.idx];
        const entries = s.subs[parent?.submenu]?.items || [];
        const n2 = entries.length;
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(k)) {
          eat();
          if (!n2) return;
          const d = k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : 0;
          setSub((x) => ({ ...x, hi: k === 'Home' ? 0 : k === 'End' ? n2 - 1 : x.hi < 0 ? 0 : (x.hi + d + n2) % n2 }));
          return;
        }
        if (k === 'ArrowLeft' || k === 'Escape') {
          eat();
          setSub(null);
          return;
        }
        if (k === 'Enter' || k === ' ') {
          eat();
          if (e.repeat) return;
          const en = entries[s.sub.hi];
          if (en) s.pickSub(parent, en);
          return;
        }
      }
      switch (k) {
        case 'ArrowLeft':
        case 'ArrowRight': {
          eat();
          // → auf einem Eintrag mit Untermenü öffnet es
          if (k === 'ArrowRight' && s.open && list[s.hi]?.submenu) return s.activate(list[s.hi], s.state(list[s.hi], s.path), s.hi);
          const i = (s.cur + (k === 'ArrowRight' ? 1 : -1) + n) % n;
          setCur(i);
          if (s.open) s.openMenu(s.menus[i].id, 'first', false);
          return;
        }
        case 'ArrowDown':
        case 'ArrowUp': {
          eat();
          if (!s.open) return s.openMenu(s.menus[s.cur].id, k === 'ArrowDown' ? 'first' : 'last');
          if (!list.length) return;
          const d = k === 'ArrowDown' ? 1 : -1;
          setSub(null);
          setHi((h) => (h < 0 ? (d > 0 ? 0 : list.length - 1) : (h + d + list.length) % list.length));
          return;
        }
        case 'Home':
        case 'End':
          eat();
          if (s.open && list.length) setHi(k === 'Home' ? 0 : list.length - 1);
          return;
        case 'Enter':
        case ' ': {
          eat();
          if (e.repeat) return;
          if (!s.open) return s.openMenu(s.menus[s.cur].id, 'first');
          const it = list[s.hi];
          if (it) s.activate(it, s.state(it, s.path), s.hi);
          return;
        }
        case 'Escape':
          eat();
          // per Tastatur geöffnet: erst zurück in die Leiste; per Maus geöffnet bzw. Leiste aktiv: ganz zu, Fokus zurück
          if (s.open && !viaMouse.current) {
            setOpen(null);
            setHi(-1);
            return;
          }
          return s.closeAll(true);
        case 'Tab':
          eat();
          return s.closeAll(true);
        default:
          // druckbares Zeichen (z. B. Scanner): Menü zu, Zeichen geht weiter ins Scanfeld
          if (k.length === 1) s.closeAll(true);
      }
    };
    const up = (e) => {
      if (e.key !== 'Alt') return;
      setAlt(false);
      const t = altTap.current;
      altTap.current = null;
      if (t == null || Date.now() - t > 600 || blocked()) return;
      e.preventDefault();
      const s = S.current;
      if (s.open || s.bar) return s.closeAll(true);
      remember();
      viaMouse.current = false;
      const h = s.menus.findIndex((m) => m.id === here);
      setCur(h >= 0 ? h : 0);
      setBar(true);
    };
    const blur = () => {
      altTap.current = null;
      setAlt(false);
    };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', blur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [here]);

  // Klick daneben schließt (mousedown wie Popover); Fokus zurück nur, wenn der Klick ihn nicht selbst setzt
  useEffect(() => {
    if (!open && !bar) return;
    const h = (e) => {
      if (root.current?.contains(e.target)) return;
      closeAll(false);
      setTimeout(() => {
        const a = document.activeElement;
        if (!a || a === document.body) restore();
        else before.current = null;
      }, 0);
    };
    window.addEventListener('mousedown', h);
    return () => window.removeEventListener('mousedown', h);
  }, [open, bar, closeAll, restore]);

  // Seitenwechsel schließt
  useEffect(() => {
    setOpen(null);
    setSub(null);
    setBar(false);
    setHi(-1);
  }, [path]);
  useEffect(() => () => clearTimeout(subTimer.current), []);

  const renderItem = (it, idx) => {
    const st = state(it, path);
    const label = textOf(it.label, ctx);
    const iconName = textOf(it.icon, ctx);
    const Icon = ICONS[iconName];
    const note = st.on ? st.sub ?? textOf(it.sub, ctx) : st.reason;
    const subId = note ? `mi-${it.id}-sub` : undefined;
    const current = it.to && !it.to.includes('?') && it.to === path;
    const hasSub = !!it.submenu;
    const subOpen = hasSub && sub?.idx === idx;
    const btn = (
      <button
        key={it.id}
        type="button"
        role="menuitem"
        className={`mi ${(st.danger ?? it.danger) ? 'danger' : ''}`}
        data-mi={idx}
        data-hi={hi === idx || undefined}
        tabIndex={hi === idx ? 0 : -1}
        aria-label={label}
        aria-disabled={!st.on || undefined}
        aria-describedby={subId}
        aria-keyshortcuts={st.keys ? st.keys.replace('Strg', 'Control') : undefined}
        aria-current={current ? 'page' : undefined}
        aria-haspopup={hasSub ? 'menu' : undefined}
        aria-expanded={hasSub ? subOpen : undefined}
        title={!st.on ? st.reason : undefined}
        onMouseEnter={() => {
          setHi(idx);
          clearTimeout(subTimer.current);
          if (hasSub && st.on) subTimer.current = setTimeout(() => setSub((x) => (x?.idx === idx ? x : { idx, hi: -1 })), 150);
          else if (sub && sub.idx !== idx) subTimer.current = setTimeout(() => setSub(null), 150);
        }}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          if (e.detail > 1) return;
          activate(it, st, idx);
        }}
      >
        <span className="mi-ico" aria-hidden="true">{Icon && <Icon size={18} strokeWidth={2} />}</span>
        <span className="mi-tx">
          <span className="mi-l">{label}</span>
          {note && <span className="mi-sub" id={subId}>{note}</span>}
        </span>
        {st.keys && <Keys keys={st.keys} className="mi-k" hidden />}
        {hasSub && <ChevronRight className="mi-more" size={15} strokeWidth={2} aria-hidden="true" />}
      </button>
    );
    if (!hasSub) return btn;
    const def = subs[it.submenu] || {};
    const entries = def.items || [];
    return (
      <div key={it.id} className="mi-subw">
        {btn}
        {subOpen && (
          <div className="mp sub" role="menu" aria-label={label} onMouseEnter={() => clearTimeout(subTimer.current)}>
            {entries.length ? entries.map((en, j) => (
              <button key={en.id} type="button" role="menuitem" className="mi" data-si={j} data-hi={sub.hi === j || undefined} tabIndex={sub.hi === j ? 0 : -1}
                aria-label={en.label} aria-describedby={en.sub ? `ms-${it.id}-${j}` : undefined}
                onMouseEnter={() => setSub((x) => ({ ...x, hi: j }))} onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => { if (e.detail > 1) return; pickSub(it, en); }}>
                <span className="mi-ico" aria-hidden="true">{ICONS.Users && <ICONS.Users size={18} strokeWidth={2} />}</span>
                <span className="mi-tx">
                  <span className="mi-l">{en.label}</span>
                  {en.sub && <span className="mi-sub" id={`ms-${it.id}-${j}`}>{en.sub}</span>}
                </span>
              </button>
            )) : (
              <button type="button" role="menuitem" className="mi" aria-disabled="true" aria-label={def.empty || 'Keine Einträge'} tabIndex={-1} onMouseDown={(e) => e.preventDefault()}
                onClick={() => toast.info(def.empty || 'Keine Einträge')}>
                <span className="mi-ico" aria-hidden="true" />
                <span className="mi-tx"><span className="mi-l">{def.empty || 'Keine Einträge'}</span></span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderPanel = (m) => {
    let idx = 0;
    const group = (g) => (
      <div key={g.group} className="mp-g" role="group" aria-labelledby={`mp-${m.id}-g${m.groups.indexOf(g)}`}>
        <div className="mp-h" id={`mp-${m.id}-g${m.groups.indexOf(g)}`} role="presentation">{g.group}</div>
        {g.items.map((it) => renderItem(it, idx++))}
      </div>
    );
    const two = isTwoCol(m);
    const col1 = m.groups.filter((g) => (g.col || 1) === 1);
    const col2 = m.groups.filter((g) => g.col === 2);
    return (
      <div ref={panel} className={`mp ${two ? 'cols2' : ''} ${flip ? 'flip' : ''}`} role="menu" aria-label={m.label} id={`mp-${m.id}`}>
        {two ? (
          <>
            <div className="mp-col">{col1.map(group)}</div>
            <div className="mp-col">{col2.map(group)}</div>
          </>
        ) : (
          m.groups.map(group)
        )}
      </div>
    );
  };

  return (
    <div ref={root} className="mbar" role="menubar" aria-label="Hauptmenü" data-alt={alt || (bar && !viaMouse.current) || undefined}>
      {menus.map((m, i) => {
        const isOpen = open === m.id;
        const badge = badges[m.id];
        return (
          <Fragment key={m.id}>
            {m.id === 'system' && <span className="mb-sep" aria-hidden="true" />}
            <div className="mb-w">
              <button
                type="button"
                role="menuitem"
                className="mb-t"
                data-mt={i}
                data-here={here === m.id || undefined}
                aria-haspopup="menu"
                aria-expanded={isOpen}
                aria-controls={isOpen ? `mp-${m.id}` : undefined}
                aria-keyshortcuts={`Alt+${m.mn.toUpperCase()}`}
                aria-label={m.label}
                title={badge ? `${m.label} · ${badge.title}` : undefined}
                tabIndex={(bar ? cur === i : i === 0) ? 0 : -1}
                onMouseDown={() => remember()}
                onClick={() => {
                  if (blocked()) return;
                  if (isOpen) return closeAll(true);
                  openMenu(m.id, 'none', true);
                }}
                onMouseEnter={() => {
                  if (open && !isOpen) openMenu(m.id, 'none', viaMouse.current);
                }}
              >
                <span className="mb-l"><TitleText label={m.label} mn={m.mn} /></span>
                {badge?.n ? <span className="mb-badge" aria-hidden="true">{badge.n}</span> : null}
              </button>
              {isOpen && renderPanel(m)}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
