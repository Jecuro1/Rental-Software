import { useState, useEffect } from 'react';
import { Routes, Route, NavLink, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { LogOut, Moon, Sun, Search, CircleHelp } from 'lucide-react';
import { useAuth } from './lib/auth.jsx';
import { LiveProvider, useLiveStatus } from './lib/live.jsx';
import { useApi, useHotkey } from './lib/hooks.js';
import { useDrafts } from './lib/drafts.js';
import { pendingSummaryText } from './desk/contracts.js';
import { FKeyProvider } from './lib/fkeys.jsx';
import { canLeave, hasLeaveGuard } from './lib/leaveGuard.js';
import { ROLE_LABEL } from './lib/format.js';
import { Spinner, Kbd, Popover, BrandMark } from './components/ui.jsx';
import CommandPalette from './components/CommandPalette.jsx';
import HelpDialog from './components/HelpDialog.jsx';
import Login from './pages/Login.jsx';
import Desk from './pages/Desk.jsx';
import Returns from './pages/Returns.jsx';
import Rentals from './pages/Rentals.jsx';
import RentalDetail from './pages/RentalDetail.jsx';
import Reservations from './pages/Reservations.jsx';
import Customers from './pages/Customers.jsx';
import Inventory from './pages/Inventory.jsx';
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

/** Module mit fester Funktionstaste (Reihenfolge = Navigation oben) */
const MODULES = [
  ['F2', '/', 'Theke'],
  ['F3', '/rueckgabe', 'Rückgabe'],
  ['F4', '/kunden', 'Kunden'],
  ['F5', '/reservierungen', 'Reservierungen'],
  ['F6', '/vertraege', 'Verleihe'],
  ['F7', '/inventar', 'Artikel'],
  ['F8', '/kasse', 'Kasse']
];

const initials = (n = '') => {
  const p = String(n).trim().split(/\s+/);
  return ((p[0]?.[0] || '') + (p.length > 1 ? p.at(-1)[0] : p[0]?.[1] || '')).toUpperCase() || '?';
};

function Shell() {
  const { user, logout, can } = useAuth();
  const { connected, online } = useLiveStatus();
  const nav = useNavigate();
  const loc = useLocation();
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  const [menu, setMenu] = useState(false);
  const [theme, setTheme] = useState(document.documentElement.dataset.theme);
  const { data: dash } = useApi('/dashboard', null, ['rentals', 'reservations', 'articles']);
  const station = localStorage.getItem('alpinrent.station') || 'Arbeitsplatz';

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('alpinrent.theme', theme);
  }, [theme]);
  useHotkey('ctrl+k', () => setPalette(true));

  // „Theke“ (Reiter, F2, Marke) führt immer zum leeren Schirm – ein angefangener Verleih wird dabei geparkt („In Arbeit“),
  // offenes Geld aus Rückgaben fragt die Theke selbst nach
  const HOME = { home: true };
  // Maskenwechsel über Menüzeile, F2–F8, Logo und Chip: hat die offene Maske eine Verlassen-Sperre (Rückgabe mit offenem
  // Geld oder offener Kaution), erst deren Rückfrage – auf derselben Maske (z. B. F3 in der Rückgabe) wird nicht gefragt
  const go = async (to, opts) => {
    if (to !== loc.pathname && !(await canLeave())) return;
    nav(to, opts);
  };
  const stateFor = (to) => (to === '/' ? { state: HOME } : undefined);
  /** Klick auf einen Menü-Link: ohne Sperre normal (NavLink), mit Sperre erst fragen; Strg/Mittelklick bleiben unberührt */
  const guardLink = (to) => (e) => {
    if (!hasLeaveGuard() || to === loc.pathname || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(to, stateFor(to));
  };
  const globals = { F1: { label: 'Hilfe', fn: () => setHelp(true) } };
  for (const [k, to, label] of MODULES) globals[k] = { label, fn: () => go(to, stateFor(to)) };

  const k = dash?.kpi || {};
  // F1-Hilfe: Abschnitt der aktuellen Maske markieren (Theke/Rückgabe haben einen eigenen, Listen den gemeinsamen)
  const path = loc.pathname;
  // '/' = Hauptbildschirm im EasyRent-Aufbau (pages/Desk.jsx): Abschnitt „Theke“ der Hilfe
  const helpHere = path === '/' ? 'verleih' : path.startsWith('/rueckgabe') ? 'rueckgabe'
    : ['/vertraege', '/kunden', '/reservierungen', '/inventar'].includes(path) || path.startsWith('/kunden/') ? 'listen' : null;
  const isActive = (to) => (to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(to));
  const extra = [...(can('manager') ? [['/auswertungen', 'Statistik']] : []), ['/einstellungen', 'Stammdaten']];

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
      <div className="app">
        <header className="topbar no-print">
          <NavLink to="/" state={HOME} className="brand" title="AlpinRent – Theke (F2)" onClick={guardLink('/')}>
            <BrandMark />
            <b>AlpinRent</b>
          </NavLink>

          <nav className="tabs-nav" aria-label="Bereiche">
            {MODULES.map(([fk, to, label]) => {
              const badge = to === '/rueckgabe' ? k.overdue : 0;
              return (
                <NavLink key={to} to={to} state={to === '/' ? HOME : undefined} onClick={guardLink(to)} className={`tn ${isActive(to) ? 'active' : ''}`} title={`${label} (${fk})${badge ? ` · ${badge} überfällig` : ''}`}>
                  {label}
                  {badge ? <span className="tn-badge" aria-label={`${badge} überfällig`}>{badge}</span> : null}
                </NavLink>
              );
            })}
            <span className="tn-sep" aria-hidden="true" />
            {extra.map(([to, label]) => (
              <NavLink key={to} to={to} onClick={guardLink(to)} className={`tn ${isActive(to) ? 'active' : ''}`}>{label}</NavLink>
            ))}
          </nav>

          <div className="tb-right">
            {showDrafts && (
              <button
                type="button"
                className="tb-draft"
                aria-label={one ? `In Arbeit: ${one.name} – fortsetzen` : `In Arbeit: ${parked.length} Verleihe`}
                onClick={() => go('/', { state: one ? { resume: one.id } : HOME })}
                title={one ? `Verleih in Arbeit: ${one.name} · ${one.items} Artikel${owedOne ? ` · ${owedOne}` : ''} – fortsetzen` : `${parked.length} Verleihe in Arbeit${owedN ? ` · bei ${owedN} ist Geld aus Rückgaben offen` : ''} – auf der Theke fortsetzen`}
              >
                <i /> <span className="tb-draft-l">In Arbeit</span> <b>{one ? one.name : `${parked.length} Verleihe`}</b>
                {one && <span className="tb-draft-n">{one.items}</span>}
              </button>
            )}
            <button className="tb-search" onClick={() => setPalette(true)} title="Kunde, Verleih oder Barcode suchen (Strg + K)">
              <Search size={16} strokeWidth={2} /> <span>Suchen</span> <Kbd>Strg K</Kbd>
            </button>
            {/* Verbindung: im Normalfall nur ein ruhiger Punkt, getrennt deutlich mit Text */}
            <span className={`conn ${connected ? 'on' : 'off'}`} role="status"
              title={connected ? ['Server verbunden', ...online.map((o) => o.name + (o.client ? ` (${o.client})` : ''))].join('\n') : 'Server getrennt – verbinde …'}>
              <i />{!connected && <span>Getrennt</span>}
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
                <button className="menu-row" onClick={async () => { setMenu(false); if (await canLeave()) logout(); }}><LogOut size={17} /> Abmelden</button>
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
            <Route path="/kasse" element={<Cash />} />
            <Route path="/auswertungen" element={<Reports />} />
            <Route path="/einstellungen" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        </main>
      </div>
      {palette && <CommandPalette onClose={() => setPalette(false)} />}
      <HelpDialog open={help} onClose={() => setHelp(false)} modules={MODULES} here={helpHere} />
    </FKeyProvider>
  );
}
