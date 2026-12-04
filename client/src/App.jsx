import { useState, useEffect } from 'react';
import { Routes, Route, NavLink, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { PackagePlus, Undo2, FileText, CalendarDays, Users, Package, Wallet, BarChart3, Settings, LogOut, Moon, Sun, Search, Monitor, User } from 'lucide-react';
import { useAuth } from './lib/auth.jsx';
import { LiveProvider, useLiveStatus } from './lib/live.jsx';
import { useApi, useHotkey } from './lib/hooks.js';
import { FKeyProvider, FKeyBar } from './lib/fkeys.jsx';
import { ROLE_LABEL } from './lib/format.js';
import { Spinner, Kbd, Modal } from './components/ui.jsx';
import CommandPalette from './components/CommandPalette.jsx';
import Login from './pages/Login.jsx';
import NewRental from './pages/NewRental.jsx';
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

/** Module mit fester Funktionstaste */
const MODULES = [
  ['F2', '/', 'Verleih', PackagePlus],
  ['F3', '/rueckgabe', 'Rückgabe', Undo2],
  ['F4', '/kunden', 'Kunden', Users],
  ['F5', '/reservierungen', 'Reservierung', CalendarDays],
  ['F6', '/vertraege', 'Verträge', FileText],
  ['F7', '/inventar', 'Artikel', Package],
  ['F8', '/kasse', 'Kasse', Wallet]
];

function Clock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(t);
  }, []);
  return <>{now.toLocaleDateString('de-AT', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })} {now.toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' })}</>;
}

function Shell() {
  const { user, logout, can, settings } = useAuth();
  const { connected, online } = useLiveStatus();
  const nav = useNavigate();
  const loc = useLocation();
  const [palette, setPalette] = useState(false);
  const [help, setHelp] = useState(false);
  const [theme, setTheme] = useState(document.documentElement.dataset.theme);
  const { data: dash } = useApi('/dashboard', null, ['rentals', 'reservations', 'articles']);
  const station = localStorage.getItem('alpinrent.station') || 'Arbeitsplatz';

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('alpinrent.theme', theme);
  }, [theme]);
  useHotkey('ctrl+k', () => setPalette(true));

  const globals = { F1: { label: 'Hilfe', fn: () => setHelp(true) } };
  for (const [k, to, label] of MODULES) globals[k] = { label, fn: () => nav(to) };

  const k = dash?.kpi || {};
  const isActive = (to) => (to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(to));

  return (
    <FKeyProvider globals={globals}>
      <div className="app">
        <header className="titlebar no-print">
          <span className="logo">⛷</span>
          <b>AlpinRent</b>
          <span>{settings.company_name}</span>
          <span className="sep" />
          <button className="tb-search" onClick={() => setPalette(true)}>
            <Search size={13} /> Suchen: Kunde, Vertrag, Barcode … <Kbd>Strg K</Kbd>
          </button>
          <span className="grow" />
          <span className={`live-dot ${connected ? 'on' : ''}`} title={online.map((o) => o.name + (o.client ? ` (${o.client})` : '')).join('\n')}>
            <i /> {connected ? `Server verbunden · ${online.length} Plätze` : 'Server getrennt – verbinde …'}
          </span>
          <span className="sep" />
          <span className="row gap-s"><Monitor size={13} /> {station}</span>
          <span className="row gap-s"><User size={13} /> {user.display_name}</span>
          <button className="tb-btn" title="Hell / Dunkel" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>
          <button className="tb-btn" title="Abmelden" onClick={logout}><LogOut size={14} /> Abmelden</button>
        </header>

        <nav className="modbar no-print">
          {MODULES.map(([fk, to, label, Icon]) => {
            const badge = to === '/rueckgabe' ? k.overdue : to === '/reservierungen' ? k.pickups_today : 0;
            return (
              <NavLink key={to} to={to} className={`mod ${isActive(to) ? 'active' : ''}`}>
                <Icon size={22} strokeWidth={1.8} />
                {label}
                <span className="fk">{fk}</span>
                {badge ? <span className={`badge-n ${to === '/reservierungen' ? 'blue' : ''}`}>{badge}</span> : null}
              </NavLink>
            );
          })}
          <span className="vsep" />
          {can('manager') && (
            <NavLink to="/auswertungen" className={`mod ${isActive('/auswertungen') ? 'active' : ''}`}>
              <BarChart3 size={22} strokeWidth={1.8} /> Statistik <span className="fk">&nbsp;</span>
            </NavLink>
          )}
          <NavLink to="/einstellungen" className={`mod ${isActive('/einstellungen') ? 'active' : ''}`}>
            <Settings size={22} strokeWidth={1.8} /> Stammdaten <span className="fk">&nbsp;</span>
          </NavLink>
        </nav>

        <main className="workspace">
          <Routes>
            <Route path="/" element={<NewRental />} />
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

        <FKeyBar />

        <footer className="statusbar no-print">
          <span>{ROLE_LABEL[user.role]}: <b>{user.display_name}</b></span>
          <span>Artikel verliehen: <b>{k.items_out ?? '–'}</b></span>
          <span>Rückgaben heute: <b>{k.due_today ?? '–'}</b></span>
          <span>Überfällig: <b className={k.overdue ? 'red' : ''}>{k.overdue ?? '–'}</b></span>
          <span>Abholungen heute: <b>{k.pickups_today ?? '–'}</b></span>
          <span className="grow" />
          <span>{connected ? 'Online' : 'Offline'}</span>
          <span><Clock /></span>
        </footer>
      </div>
      {palette && <CommandPalette onClose={() => setPalette(false)} />}
      <Modal open={help} onClose={() => setHelp(false)} title="Tastenbelegung" width={520}>
        <table className="table">
          <tbody>
            <tr><td><b>F1</b></td><td>Diese Hilfe</td></tr>
            {MODULES.map(([fk, , label]) => <tr key={fk}><td><b>{fk}</b></td><td>{label}</td></tr>)}
            <tr><td><b>F9 – F12</b></td><td>Aktionen der jeweiligen Maske (siehe Leiste unten, blau umrandet)</td></tr>
            <tr><td><b>Strg + K</b></td><td>Globale Suche: Kunde, Vertrag, Barcode</td></tr>
            <tr><td><b>Enter</b></td><td>im Barcodefeld: Artikel übernehmen</td></tr>
            <tr><td><b>Esc</b></td><td>Fenster schließen</td></tr>
          </tbody>
        </table>
      </Modal>
    </FKeyProvider>
  );
}
