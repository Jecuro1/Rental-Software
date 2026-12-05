import { useState, useEffect } from 'react';
import { Routes, Route, NavLink, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { PackagePlus, Undo2, FileText, CalendarDays, Users, Package, Wallet, BarChart3, Settings, LogOut, Moon, Sun, Search, MountainSnow, CircleHelp } from 'lucide-react';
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
  ['F5', '/reservierungen', 'Reservierungen', CalendarDays, 'Reservierung'],
  ['F6', '/vertraege', 'Verträge', FileText],
  ['F7', '/inventar', 'Artikel', Package],
  ['F8', '/kasse', 'Kasse', Wallet]
];

const PAGE_KEYS = ['F9', 'F10', 'F11', 'F12'];
const initials = (n = '') => {
  const p = String(n).trim().split(/\s+/);
  return ((p[0]?.[0] || '') + (p.length > 1 ? p.at(-1)[0] : p[0]?.[1] || '')).toUpperCase() || '?';
};

function Clock() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(t);
  }, []);
  return <><span className="clk-t">{now.toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit' })}</span><span className="clk-d"> · {now.toLocaleDateString('de-AT', { weekday: 'short', day: '2-digit', month: '2-digit' })}</span></>;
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
        <aside className="sidebar no-print">
          <div className="sb-brand">
            <span className="sb-logo"><MountainSnow size={20} strokeWidth={2} /></span>
            <div className="sb-brand-txt">
              <b>AlpinRent</b>
              <span title={settings.company_name}>{settings.company_name || 'Verleih'}</span>
            </div>
          </div>

          <button className="sb-search" onClick={() => setPalette(true)} title="Kunde, Vertrag oder Barcode suchen">
            <Search size={15} /> <span>Suchen …</span> <Kbd>Strg K</Kbd>
          </button>

          <nav className="sb-nav">
            <div className="sb-label">Tagesgeschäft</div>
            {MODULES.map(([fk, to, label, Icon, short]) => {
              const [badge, tone, hint] =
                to === '/rueckgabe' ? [k.overdue, 'danger', 'überfällig']
                : to === '/reservierungen' ? [k.pickups_today, 'info', 'Abholungen heute']
                : to === '/vertraege' ? [k.open_rentals, '', 'offene Verträge']
                : [0];
              return (
                <NavLink key={to} to={to} className={`sb-item ${isActive(to) ? 'active' : ''}`} title={`${label} (${fk})${badge ? ` · ${badge} ${hint}` : ''}`}>
                  <span className="sb-ico"><Icon size={18} strokeWidth={1.9} />{badge ? <span className={`sb-count ${tone}`}>{badge}</span> : null}</span>
                  <span className="sb-text">{short ? <><span className="sbt-long">{label}</span><span className="sbt-short">{short}</span></> : label}</span>
                  {badge ? <span className={`sb-count ${tone}`}>{badge}</span> : null}
                  <kbd className="sb-key">{fk}</kbd>
                </NavLink>
              );
            })}
            <div className="sb-label">Verwaltung</div>
            {can('manager') && (
              <NavLink to="/auswertungen" className={`sb-item ${isActive('/auswertungen') ? 'active' : ''}`}>
                <span className="sb-ico"><BarChart3 size={18} strokeWidth={1.9} /></span> <span className="sb-text">Statistik</span>
              </NavLink>
            )}
            <NavLink to="/einstellungen" className={`sb-item ${isActive('/einstellungen') ? 'active' : ''}`}>
              <span className="sb-ico"><Settings size={18} strokeWidth={1.9} /></span> <span className="sb-text">Stammdaten</span>
            </NavLink>
          </nav>

          <div className="sb-spacer" />

          <div className="sb-foot">
            <button className="sb-item" onClick={() => setHelp(true)} title="Hilfe & Tastenbelegung (F1)">
              <span className="sb-ico"><CircleHelp size={18} strokeWidth={1.9} /></span> <span className="sb-text">Hilfe</span> <kbd className="sb-key">F1</kbd>
            </button>
            <div className="sb-status">
              <div className="sb-st-main">
                {/* Verbindungszustand immer auch als Text – nie nur über die Farbe des Punkts */}
                <span className={`live-dot ${connected ? 'on' : 'off'}`} role="status"
                  title={connected ? ['Server verbunden', ...online.map((o) => o.name + (o.client ? ` (${o.client})` : ''))].join('\n') : 'Server getrennt – verbinde …'}>
                  <i /> <span className="sb-st-txt">{connected ? `Verbunden · ${online.length} ${online.length === 1 ? 'Platz' : 'Plätze'}` : 'Getrennt – verbinde …'}</span>
                  {!connected && <span className="sb-st-short">Getrennt</span>}
                </span>
                <span className="sb-clock"><Clock /></span>
              </div>
              <button className="sb-icon sb-theme" title={theme === 'dark' ? 'Helle Ansicht' : 'Dunkle Ansicht'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
                {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
              </button>
              <button className="sb-icon sb-logout" title="Abmelden" onClick={logout}><LogOut size={16} /></button>
            </div>
            <div className="sb-user" title={`${user.display_name} · ${ROLE_LABEL[user.role]} · ${station}`}>
              <span className="sb-avatar">{initials(user.display_name)}</span>
              <div className="sb-user-txt">
                <b>{user.display_name}</b>
                <span>{ROLE_LABEL[user.role]} · {station}</span>
              </div>
            </div>
          </div>
        </aside>

        <div className="main">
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

          <footer className="dock no-print">
            <div className="dock-stats">
              <span className="stat-pill info"><b>{k.items_out ?? '–'}</b> verliehen</span>
              <span className="stat-pill" title="Rückgaben heute fällig"><b>{k.due_today ?? '–'}</b> <span className="sp-l">{k.due_today === 1 ? 'Rückgabe' : 'Rückgaben'}</span><span className="sp-s">Rückg.</span> heute</span>
              <span className={`stat-pill ${k.overdue ? 'danger' : ''}`}><b>{k.overdue ?? '–'}</b> überfällig</span>
              <span className="stat-pill" title="Reservierungen mit Abholung heute"><b>{k.pickups_today ?? '–'}</b> <span className="sp-l">{k.pickups_today === 1 ? 'Abholung' : 'Abholungen'}</span><span className="sp-s">Abhol.</span> heute</span>
            </div>
            <FKeyBar keys={PAGE_KEYS} />
          </footer>
        </div>
      </div>
      {palette && <CommandPalette onClose={() => setPalette(false)} />}
      <Modal open={help} onClose={() => setHelp(false)} title="Tastenbelegung" width={520}>
        <table className="table">
          <tbody>
            <tr><td style={{ width: 120 }}><Kbd>F1</Kbd></td><td>Diese Hilfe</td></tr>
            {MODULES.map(([fk, , label]) => <tr key={fk}><td><Kbd>{fk}</Kbd></td><td>{label} (Seitenleiste)</td></tr>)}
            <tr><td><Kbd>F9</Kbd> – <Kbd>F12</Kbd></td><td>Aktionen der jeweiligen Maske (Aktionsleiste unten rechts)</td></tr>
            <tr><td><Kbd>Strg</Kbd> + <Kbd>K</Kbd></td><td>Globale Suche: Kunde, Vertrag, Barcode</td></tr>
            <tr><td><Kbd>Enter</Kbd></td><td>im Barcodefeld: Artikel übernehmen</td></tr>
            <tr><td><Kbd>Esc</Kbd></td><td>Fenster schließen</td></tr>
          </tbody>
        </table>
      </Modal>
    </FKeyProvider>
  );
}
