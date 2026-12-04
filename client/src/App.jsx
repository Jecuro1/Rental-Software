import { useState, useEffect } from 'react';
import { Routes, Route, NavLink, Navigate, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, PlusCircle, Undo2, FileText, CalendarDays, Users, Package, Wrench, Warehouse, ShoppingBag,
  Wallet, BarChart3, Settings, LogOut, Moon, Sun, Search
} from 'lucide-react';
import { useAuth } from './lib/auth.jsx';
import { LiveProvider, useLiveStatus } from './lib/live.jsx';
import { useApi, useHotkey } from './lib/hooks.js';
import { ROLE_LABEL } from './lib/format.js';
import { Spinner, Kbd } from './components/ui.jsx';
import CommandPalette from './components/CommandPalette.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import NewRental from './pages/NewRental.jsx';
import Returns from './pages/Returns.jsx';
import Rentals from './pages/Rentals.jsx';
import RentalDetail from './pages/RentalDetail.jsx';
import Reservations from './pages/Reservations.jsx';
import Customers from './pages/Customers.jsx';
import CustomerDetail from './pages/CustomerDetail.jsx';
import Inventory from './pages/Inventory.jsx';
import Workshop from './pages/Workshop.jsx';
import Depot from './pages/Depot.jsx';
import Shop from './pages/Shop.jsx';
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
  const [palette, setPalette] = useState(false);
  const [theme, setTheme] = useState(document.documentElement.dataset.theme);
  const { data: dash } = useApi('/dashboard', null, ['rentals', 'reservations', 'service']);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('alpinrent.theme', theme);
  }, [theme]);

  useHotkey('ctrl+k', () => setPalette(true));
  useHotkey('f2', () => nav('/verleih/neu'), [nav]);
  useHotkey('f3', () => nav('/rueckgabe'), [nav]);
  useHotkey('f4', () => nav('/kunden'), [nav]);

  const k = dash?.kpi || {};
  const Link = ({ to, icon: Icon, children, badge, badgeColor, hotkey, end }) => (
    <NavLink to={to} end={end} className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
      <Icon size={18} strokeWidth={1.9} />
      {children}
      {badge ? <span className={`nav-badge ${badgeColor || ''}`}>{badge}</span> : hotkey ? <kbd className="kbd">{hotkey}</kbd> : null}
    </NavLink>
  );

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-logo">⛷</div>
          <div>
            <b>AlpinRent</b>
            <small>{settings.company_name || 'Verleih'}</small>
          </div>
        </div>
        <Link to="/" icon={LayoutDashboard} end>Übersicht</Link>
        <div className="nav-section">Theke</div>
        <Link to="/verleih/neu" icon={PlusCircle} hotkey="F2">Neuer Verleih</Link>
        <Link to="/rueckgabe" icon={Undo2} hotkey="F3" badge={k.overdue} >Rückgabe</Link>
        <Link to="/vertraege" icon={FileText} badge={k.open_rentals} badgeColor="blue">Verträge</Link>
        <Link to="/reservierungen" icon={CalendarDays} badge={k.pickups_today} badgeColor="blue">Reservierungen</Link>
        <Link to="/kunden" icon={Users} hotkey="F4">Kunden</Link>
        <div className="nav-section">Betrieb</div>
        <Link to="/inventar" icon={Package}>Inventar</Link>
        <Link to="/werkstatt" icon={Wrench} badge={k.service_ready} badgeColor="blue">Werkstatt</Link>
        <Link to="/depot" icon={Warehouse}>Skidepot</Link>
        <Link to="/shop" icon={ShoppingBag}>Shop</Link>
        <Link to="/kasse" icon={Wallet}>Kasse</Link>
        {can('manager') && <Link to="/auswertungen" icon={BarChart3}>Auswertungen</Link>}
        <Link to="/einstellungen" icon={Settings}>Einstellungen</Link>
        <div className="sidebar-foot">
          <div className="user-chip">
            <div className="avatar">{user.display_name.slice(0, 2).toUpperCase()}</div>
            <div className="grow">
              <div style={{ color: 'white', fontWeight: 600 }}>{user.display_name}</div>
              <div className="small" style={{ color: '#7f8ba3' }}>{ROLE_LABEL[user.role]}</div>
            </div>
            <button className="icon-btn" title="Abmelden" onClick={logout}>
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>
      <div className="main">
        <header className="topbar no-print">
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
            <Route path="/" element={<Dashboard />} />
            <Route path="/verleih/neu" element={<NewRental />} />
            <Route path="/rueckgabe" element={<Returns />} />
            <Route path="/vertraege" element={<Rentals />} />
            <Route path="/vertraege/:id" element={<RentalDetail />} />
            <Route path="/reservierungen" element={<Reservations />} />
            <Route path="/kunden" element={<Customers />} />
            <Route path="/kunden/:id" element={<CustomerDetail />} />
            <Route path="/inventar" element={<Inventory />} />
            <Route path="/werkstatt" element={<Workshop />} />
            <Route path="/depot" element={<Depot />} />
            <Route path="/shop" element={<Shop />} />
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
