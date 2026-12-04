import { useState, useEffect } from 'react';
import { Routes, Route, NavLink, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { Store, FileText, CalendarDays, Users, Package, Wallet, BarChart3, Settings, LogOut, Moon, Sun, Search } from 'lucide-react';
import { useAuth } from './lib/auth.jsx';
import { LiveProvider, useLiveStatus } from './lib/live.jsx';
import { useApi, useHotkey } from './lib/hooks.js';
import { ROLE_LABEL } from './lib/format.js';
import { Spinner, Kbd } from './components/ui.jsx';
import CommandPalette from './components/CommandPalette.jsx';
import Login from './pages/Login.jsx';
import NewRental from './pages/NewRental.jsx';
import Returns from './pages/Returns.jsx';
import Rentals from './pages/Rentals.jsx';
import RentalDetail from './pages/RentalDetail.jsx';
import Reservations from './pages/Reservations.jsx';
import Customers from './pages/Customers.jsx';
import CustomerDetail from './pages/CustomerDetail.jsx';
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

function Shell() {
  const { user, logout, can, settings } = useAuth();
  const { connected, online } = useLiveStatus();
  const nav = useNavigate();
  const location = useLocation();
  const [palette, setPalette] = useState(false);
  const [theme, setTheme] = useState(document.documentElement.dataset.theme);
  const { data: dash } = useApi('/dashboard', null, ['rentals', 'reservations', 'service']);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('alpinrent.theme', theme);
  }, [theme]);

  useHotkey('ctrl+k', () => setPalette(true));
  useHotkey('f2', () => nav('/'), [nav]);
  useHotkey('f3', () => nav('/rueckgabe'), [nav]);
  useHotkey('f4', () => nav('/kunden'), [nav]);

  const k = dash?.kpi || {};
  const Link = ({ to, icon: Icon, children, badge, badgeColor, end }) => (
    <NavLink to={to} end={end} className={({ isActive }) => `rail-link ${isActive ? 'active' : ''}`}>
      <Icon size={22} strokeWidth={1.9} />
      <span>{children}</span>
      {badge ? <i className={`rail-badge ${badgeColor || ''}`}>{badge}</i> : null}
    </NavLink>
  );
  const thekeActive = location.pathname === '/' || location.pathname.startsWith('/rueckgabe') || location.pathname.startsWith('/verleih');

  return (
    <div className="shell">
      <aside className="sidebar rail">
        <div className="brand-logo" title={settings.company_name}>⛷</div>
        <NavLink to="/" className={`rail-link ${thekeActive ? 'active' : ''}`}>
          <Store size={22} strokeWidth={1.9} />
          <span>Theke</span>
          {k.overdue ? <i className="rail-badge">{k.overdue}</i> : null}
        </NavLink>
        <Link to="/reservierungen" icon={CalendarDays} badge={k.pickups_today} badgeColor="blue">Reservie&shy;rungen</Link>
        <Link to="/vertraege" icon={FileText}>Verträge</Link>
        <Link to="/kunden" icon={Users}>Kunden</Link>
        <Link to="/inventar" icon={Package}>Artikel</Link>
        <Link to="/kasse" icon={Wallet}>Kasse</Link>
        {can('manager') && <Link to="/auswertungen" icon={BarChart3}>Statistik</Link>}
        <div style={{ flex: 1 }} />
        <Link to="/einstellungen" icon={Settings}>Einstel&shy;lungen</Link>
        <button className="rail-user" title={`${user.display_name} (${ROLE_LABEL[user.role]}) – abmelden`} onClick={logout}>
          <span className="avatar">{user.display_name.slice(0, 2).toUpperCase()}</span>
          <LogOut size={15} />
        </button>
      </aside>
      <div className="main">
        <header className="topbar no-print">
          <b className="topbar-company">{settings.company_name || 'AlpinRent'}</b>
          <button className="search-trigger" onClick={() => setPalette(true)}>
            <Search size={17} /> Suchen: Kunde, Vertrag, Barcode, Funktion … <Kbd>Strg K</Kbd>
          </button>
          <div className="grow" />
          <span className={`live-dot ${connected ? 'on' : ''}`} title={online.map((o) => o.name + (o.client ? ` (${o.client})` : '')).join('\n')}>
            <i /> {connected ? `Live · ${online.length} Arbeitsplätze` : 'Server getrennt – verbinde neu …'}
          </span>
          <button className="icon-btn" title="Hell/Dunkel" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </header>
        <main className="content">
          <Routes>
            <Route path="/" element={<NewRental />} />
            <Route path="/verleih/neu" element={<Navigate to="/" />} />
            <Route path="/rueckgabe" element={<Returns />} />
            <Route path="/vertraege" element={<Rentals />} />
            <Route path="/vertraege/:id" element={<RentalDetail />} />
            <Route path="/reservierungen" element={<Reservations />} />
            <Route path="/kunden" element={<Customers />} />
            <Route path="/kunden/:id" element={<CustomerDetail />} />
            <Route path="/inventar" element={<Inventory />} />
            <Route path="/kasse" element={<Cash />} />
            <Route path="/auswertungen" element={<Reports />} />
            <Route path="/einstellungen" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        </main>
      </div>
      {palette && <CommandPalette onClose={() => setPalette(false)} />}
    </div>
  );
}
