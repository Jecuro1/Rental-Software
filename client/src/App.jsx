import { useState, useEffect, useMemo, useRef } from 'react';
import { Routes, Route, NavLink, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { LogOut, Moon, Sun, Search, CircleHelp } from 'lucide-react';
import { useAuth } from './lib/auth.jsx';
import { LiveProvider, useLiveStatus } from './lib/live.jsx';
import { useApi, useHotkey } from './lib/hooks.js';
import { api } from './lib/api.js';
import { useDrafts } from './lib/drafts.js';
import { pendingSummaryText } from './desk/contracts.js';
import { FKeyProvider } from './lib/fkeys.jsx';
import { MenuActionProvider } from './lib/menuActions.jsx';
import { visibleMenus, menuForPath, shortcutList } from './lib/menu.js';
import { canLeave, hasLeaveGuard } from './lib/leaveGuard.js';
import { getProfile, getLook, setLook, getRecent, agoText, secs } from './lib/station.js';
import { ROLE_LABEL } from './lib/format.js';
import { Spinner, Kbd, Keys, Popover, BrandMark } from './components/ui.jsx';
import CommandPalette from './components/CommandPalette.jsx';
import HelpDialog from './components/HelpDialog.jsx';
import MenuBar from './components/MenuBar.jsx';
import CustomerModal from './components/CustomerModal.jsx';
import { ReprintDialog, ZwertDialog, AboutDialog } from './components/SystemDialogs.jsx';
import { newCustomerFrom } from './components/UniSearch.jsx';
import Login from './pages/Login.jsx';
import Desk from './pages/Desk.jsx';
import Returns from './pages/Returns.jsx';
import Rentals from './pages/Rentals.jsx';
import RentalDetail from './pages/RentalDetail.jsx';
import Reservations from './pages/Reservations.jsx';
import Customers from './pages/Customers.jsx';
import Inventory from './pages/Inventory.jsx';
import MasterData from './pages/MasterData.jsx';
import Cash from './pages/Cash.jsx';
import Reports from './pages/Reports.jsx';
import SettingsPage from './pages/Settings.jsx';
import ContractPrint from './print/ContractPrint.jsx';
import LabelsPrint from './print/LabelsPrint.jsx';

export default function App() {
  const { user, ready } = useAuth();
  if (!ready) return <Spinner label="Verbinde mit Server …" />;
  if (!user) return <Login />;
  return (
    <LiveProvider>
      <Routes>
        <Route path="/print/contract/:id" element={<ContractPrint />} />
        <Route path="/print/labels" element={<LabelsPrint />} />
        <Route path="*" element={<Shell />} />
      </Routes>
    </LiveProvider>
  );
}

/** Masken mit fester Funktionstaste F2–F8 – kommen aus dem Menümodell (Einträge mit Taste, scope global) */
const MODULE_KEYS = shortcutList().filter((k) => /^F[2-8]$/.test(k.keys));

const initials = (n = '') => {
  const p = String(n).trim().split(/\s+/);
  return ((p[0]?.[0] || '') + (p.length > 1 ? p.at(-1)[0] : p[0]?.[1] || '')).toUpperCase() || '?';
};

function Shell() {
  const { user, logout, can, settings } = useAuth();
  const { connected, online } = useLiveStatus();
  const nav = useNavigate();
  const loc = useLocation();
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  const [menu, setMenu] = useState(false);
  const [newCust, setNewCust] = useState(null); // Menü „Kunden › Neuer Kunde“ außerhalb der Theke: Neukunde-Dialog
  // Darstellung je Benutzer (System › Darstellung): Hell/Dunkel und Akzent; ohne eigene Wahl gilt der Stand dieses PCs
  const [theme, setTheme] = useState(() => getLook(user?.id).theme || document.documentElement.dataset.theme);
  const [accent, setAccent] = useState(() => getLook(user?.id).accent || '');
  const [dlg, setDlg] = useState(null); // 'reprint' | 'about' | { zwert: { person, apply } }
  const [recent, setRecent] = useState(getRecent);
  const [profile, setProfileState] = useState(getProfile);
  const { data: dash } = useApi('/dashboard', null, ['rentals', 'reservations', 'articles']);
  const station = localStorage.getItem('alpinrent.station') || 'Arbeitsplatz';
  // Ort im Kopf (DESIGN-B §2.2/§2.5 – ersetzt die frühere Statuszeile der Theke): „Filiale · Arbeitsplatz“, Firma im title
  const { data: branches } = useApi('/branches', null, []);
  const branch = (branches || []).find((b) => b.id === user?.branch_id)?.name || '';

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('alpinrent.theme', theme);
    if (getLook(user?.id).theme !== theme) setLook(user?.id, { theme });
  }, [theme, user?.id]);
  useEffect(() => {
    if (accent) document.documentElement.dataset.accent = accent;
    else delete document.documentElement.dataset.accent;
  }, [accent]);
  // lokale Einstellungen geändert (Darstellung, Arbeitsplatz, zuletzt bediente Kunden – auch aus einem anderen Tab)
  useEffect(() => {
    const h = () => {
      const l = getLook(user?.id);
      if (l.theme) setTheme(l.theme);
      setAccent(l.accent || '');
      setRecent(getRecent());
      setProfileState(getProfile());
    };
    window.addEventListener('alpinrent:local', h);
    window.addEventListener('storage', h);
    return () => {
      window.removeEventListener('alpinrent:local', h);
      window.removeEventListener('storage', h);
    };
  }, [user?.id]);
  // Strg+K = Suche – nicht über offenen Dialogen (wie Strg+B); die Browser-Vorgabe von Strg+K unterdrückt useHotkey trotzdem
  useHotkey('ctrl+k', () => {
    if (document.querySelector('.modal-backdrop, .palette')) return;
    setPalette(true);
  });

  // „Theke“ (Menü, F2, Marke) führt immer zum leeren Schirm – ein angefangener Verleih wird dabei geparkt („In Arbeit“),
  // offenes Geld aus Rückgaben fragt die Theke selbst nach
  const HOME = { home: true };
  // Maskenwechsel über Menüleiste, F2–F8, Logo und Chip: hat die offene Maske eine Verlassen-Sperre (Rückgabe mit offenem
  // Geld oder offener Kaution), erst deren Rückfrage – auf derselben Maske (z. B. F3 in der Rückgabe) wird nicht gefragt.
  // Ergebnis false = Wechsel abgelehnt (das Menü merkt dann keine Folgeaktion vor).
  const go = async (to, opts) => {
    if (to.split('?')[0] !== loc.pathname && !(await canLeave())) return false;
    nav(to, opts);
    return true;
  };
  const stateFor = (to) => (to === '/' ? { state: HOME } : undefined);
  /** Klick auf die Marke: ohne Sperre normal (NavLink), mit Sperre erst fragen; Strg/Mittelklick bleiben unberührt */
  const guardLink = (to) => (e) => {
    if (!hasLeaveGuard() || to === loc.pathname || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(to, stateFor(to));
  };
  const globals = { F1: { label: 'Hilfe', fn: () => setHelp(true) } };
  for (const m of MODULE_KEYS) globals[m.keys] = { label: m.label, fn: () => go(m.to, stateFor(m.to)) };

  const logoutNow = async () => {
    setMenu(false);
    if (!(await canLeave())) return;
    sessionStorage.removeItem('alpinrent.started');
    logout();
  };

  // Startansicht nach der Anmeldung (Arbeitsplatz-Profil): einmal je Anmeldung, nur vom Startbildschirm aus
  useEffect(() => {
    const start = getProfile().start;
    const key = String(user.id);
    if (sessionStorage.getItem('alpinrent.started') === key) return;
    sessionStorage.setItem('alpinrent.started', key);
    if (start && start !== '/' && loc.pathname === '/' && !loc.search) nav(start, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // automatisch abmelden nach x s ohne Eingabe (Arbeitsplatz-Profil; 0 = aus) – nie bei offenem Geld (Verlassen-Sperre)
  // oder offenem Dialog; ein angefangener Verleih bleibt „In Arbeit“
  const idleAt = useRef(Date.now());
  useEffect(() => {
    const limit = secs(profile.logoutAfter);
    if (!limit) return;
    const touch = () => { idleAt.current = Date.now(); };
    const ev = ['keydown', 'mousedown', 'pointermove', 'wheel', 'touchstart'];
    ev.forEach((x) => window.addEventListener(x, touch, true));
    const t = setInterval(() => {
      if (Date.now() - idleAt.current < limit * 1000) return;
      if (hasLeaveGuard() || document.querySelector('.modal-backdrop, .palette')) return;
      sessionStorage.removeItem('alpinrent.started');
      logout();
    }, 1000);
    return () => {
      ev.forEach((x) => window.removeEventListener(x, touch, true));
      clearInterval(t);
    };
  }, [profile.logoutAfter, logout]);
  // Strg+B = Benutzer wechseln (EasyRent-Gewohnheit, MENUE-SPEC §3.5) – nicht über offenen Dialogen
  useHotkey('ctrl+b', (e) => {
    if (e.repeat || document.querySelector('.modal-backdrop, .palette')) return;
    logoutNow();
  });

  /** Programmbefehle der Menüeinträge (cmd: …) */
  const commands = {
    palette: () => setPalette(true),
    help: () => setHelp(true),
    theme: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')),
    logout: logoutNow,
    newCustomer: () => setNewCust(newCustomerFrom('')),
    download: (url) => api.download(url),
    reprint: () => setDlg('reprint'),
    about: () => setDlg('about'),
    // Z-Wert-Rechner: auf der Theke mit den Maßen der gewählten Person (Meldung theke.person.daten), sonst leer
    zwert: (arg, item, x) => {
      const a = x?.peek?.('theke.person.daten');
      const d = a?.on && a.fn ? a.fn() : null;
      setDlg({ zwert: { person: d?.person || null, apply: d?.apply || null } });
    }
  };
  // Untermenü „Zuletzt bediente Kunden“ (Menü Kunden): Klick lädt über den Deep-Link mit den Wechselregeln der Theke
  const subs = {
    recentCustomers: {
      items: recent.map((r) => ({ id: r.id, label: r.name || r.no || `Kunde ${r.id}`, sub: [r.no, agoText(r.at)].filter(Boolean).join(' · ') })),
      empty: 'Noch keine Kunden an diesem Platz',
      pick: (e) => go(`/?customer=${e.id}`)
    }
  };

  const k = dash?.kpi || {};
  // F1-Hilfe: Abschnitt der aktuellen Maske markieren (Theke/Rückgabe haben einen eigenen, Listen den gemeinsamen)
  const path = loc.pathname;
  // '/' = Hauptbildschirm im EasyRent-Aufbau (pages/Desk.jsx): Abschnitt „Theke“ der Hilfe
  const helpHere = path === '/' ? 'verleih' : path.startsWith('/rueckgabe') ? 'rueckgabe'
    : ['/vertraege', '/kunden', '/reservierungen', '/inventar'].includes(path) || path.startsWith('/kunden/') ? 'listen' : null;
  // Menüleiste: sichtbare Menüs je Rolle, aktiver Bereich, Überfällig-Zähler am Titel „Verleih“ (und Eintrag „Verleihe“)
  const menus = useMemo(() => visibleMenus(can), [can]);
  const menuCtx = { theme, overdue: k.overdue || 0 };
  const badges = k.overdue ? { verleih: { n: k.overdue, title: `${k.overdue} überfällig` } } : {};

  // Verleihe in Arbeit: auf anderen Masken (und neben einem offenen Verleih) als Chip – die Startseite zeigt sie selbst
  const { list: drafts, active } = useDrafts();
  const parked = drafts.filter((d) => d.id !== active);
  const showDrafts = parked.length > 0 && !(loc.pathname === '/' && !active);
  const one = parked.length === 1 ? parked[0] : null;
  // offenes Geld aus Rückgaben im Stand beim Parken (SPEC §7.2) – wie in der Zeile „In Arbeit“ der Theke
  const owedOne = one ? pendingSummaryText(one.pending) : '';
  const owedN = parked.filter((x) => x.pending).length;

  return (
    <FKeyProvider globals={globals}>
      <MenuActionProvider commands={commands} go={go}>
        <div className="app">
          <header className="topbar no-print">
            <NavLink to="/" state={HOME} className="brand" title="AlpinRent – Verleihmaske (F2)" aria-label="AlpinRent – Verleihmaske (F2)" onClick={guardLink('/')}>
              <BrandMark />
              <b>AlpinRent</b>
            </NavLink>

            <MenuBar menus={menus} ctx={menuCtx} path={path} here={menuForPath(path)} badges={badges} subs={subs} />

            <div className="tb-right">
              {showDrafts && (
                <button
                  type="button"
                  className="tb-draft"
                  aria-label={one ? `In Arbeit: ${one.name} – fortsetzen` : `In Arbeit: ${parked.length} Verleihe`}
                  onClick={() => go('/', { state: one ? { resume: one.id } : HOME })}
                  title={one ? `Verleih in Arbeit: ${one.name} · ${one.items} Artikel${owedOne ? ` · ${owedOne}` : ''} – fortsetzen` : `${parked.length} Verleihe in Arbeit${owedN ? ` · bei ${owedN} ist Geld aus Rückgaben offen` : ''} – in der Verleihmaske fortsetzen`}
                >
                  <i /> <span className="tb-draft-l">In Arbeit</span> <b>{one ? one.name : `${parked.length} Verleihe`}</b>
                  {one && <span className="tb-draft-n">{one.items}</span>}
                </button>
              )}
              <button className="tb-search" onClick={() => setPalette(true)} title="Kunde, Verleih oder Barcode suchen (Strg+K)">
                <Search size={16} strokeWidth={2} /> <span>Suchen</span> <Keys keys="Strg+K" />
              </button>
              {/* Ort und Verbindung: Punkt + „Filiale · Arbeitsplatz“ (S: nur Arbeitsplatz), getrennt deutlich mit Text */}
              <span className={`conn ${connected ? 'on' : 'off'}`} role="status"
                title={[
                  [settings?.company_name, branch, station, user.display_name].filter(Boolean).join(' · '),
                  connected ? `Server verbunden (${online.length} ${online.length === 1 ? 'Platz' : 'Plätze'} online)` : 'Server getrennt – verbinde …',
                  ...(connected ? online.map((o) => o.name + (o.client ? ` (${o.client})` : '')) : [])
                ].join('\n')}>
                <i />
                {connected
                  ? <span className="conn-t">{branch ? <span className="conn-l">{branch} · </span> : null}{station}</span>
                  : <span><span className="conn-l">Getrennt – verbinde …</span><span className="conn-s">Getrennt</span></span>}
              </span>
              <div className="pop-anchor">
                <button className="avatar-btn" onClick={() => setMenu(!menu)} title={`${user.display_name} · ${ROLE_LABEL[user.role]} · ${station}`} aria-haspopup="menu" aria-expanded={menu}>
                  {initials(user.display_name)}
                </button>
                <Popover open={menu} onClose={() => setMenu(false)} align="right" className="user-menu" width={260}>
                  <div className="um-head">
                    <b>{user.display_name}</b>
                    <span>{ROLE_LABEL[user.role]} · {station}</span>
                    <span>{connected ? `Verbunden · ${online.length} ${online.length === 1 ? 'Platz' : 'Plätze'} online` : 'Server getrennt – verbinde …'}</span>
                  </div>
                  <button className="menu-row" onClick={() => { setMenu(false); setHelp(true); }}><CircleHelp size={17} /> Hilfe & Tastenkürzel <Kbd>F1</Kbd></button>
                  <button className="menu-row" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
                    {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />} {theme === 'dark' ? 'Helle Ansicht' : 'Dunkle Ansicht'}
                  </button>
                  <button className="menu-row" onClick={logoutNow}><LogOut size={17} /> Benutzer wechseln <Keys keys="Strg+B" /></button>
                </Popover>
              </div>
            </div>
          </header>

          <main className="workspace">
            <Routes>
              {/* Hauptbildschirm „Theke“: Verleih, Rückgabe und Kassieren auf einem Schirm (EasyRent-Aufbau) */}
              <Route path="/" element={<Desk />} />
              <Route path="/verleih/neu" element={<Navigate to="/" />} />
              <Route path="/rueckgabe" element={<Returns />} />
              <Route path="/vertraege" element={<Rentals />} />
              <Route path="/vertraege/:id" element={<RentalDetail />} />
              <Route path="/reservierungen" element={<Reservations />} />
              <Route path="/kunden" element={<Customers />} />
              <Route path="/kunden/:id" element={<Customers />} />
              <Route path="/inventar" element={<Inventory />} />
              <Route path="/stammdaten" element={<MasterData />} />
              <Route path="/kasse" element={<Cash />} />
              <Route path="/auswertungen" element={<Reports />} />
              <Route path="/einstellungen" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/" />} />
            </Routes>
          </main>
        </div>
        {palette && <CommandPalette onClose={() => setPalette(false)} ctx={menuCtx} />}
        {newCust && <CustomerModal open customer={newCust} onClose={() => setNewCust(null)} onSaved={(c) => { setNewCust(null); go(`/?customer=${c.id}`); }} />}
        <HelpDialog open={help} onClose={() => setHelp(false)} here={helpHere} />
        <ReprintDialog open={dlg === 'reprint'} onClose={() => setDlg(null)} />
        <AboutDialog open={dlg === 'about'} onClose={() => setDlg(null)} />
        <ZwertDialog open={!!dlg?.zwert} onClose={() => setDlg(null)} person={dlg?.zwert?.person} onApply={dlg?.zwert?.apply || undefined} />
      </MenuActionProvider>
    </FKeyProvider>
  );
}
