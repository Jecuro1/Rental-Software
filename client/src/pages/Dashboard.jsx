import { useNavigate } from 'react-router-dom';
import { PlusCircle, Undo2, AlertTriangle, CalendarClock, Wallet, Package, Wrench, Warehouse, Clock } from 'lucide-react';
import { useApi } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtMoney, fmtTime, fmtWeekday, customerName, fmtDateTime } from '../lib/format.js';
import { Card, Button, Spinner, Empty, Badge } from '../components/ui.jsx';
import { BarChart, BarLabels } from '../components/Charts.jsx';

function Kpi({ label, value, sub, icon: Icon, accent, onClick }) {
  return (
    <div className={`card kpi ${accent ? 'accent-' + accent : ''} ${onClick ? 'clickable' : ''}`} onClick={onClick}>
      <div className="kpi-label">
        {Icon && <Icon size={15} />} {label}
      </div>
      <div className="kpi-value">{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  );
}

export default function Dashboard() {
  const nav = useNavigate();
  const { user } = useAuth();
  const { data, loading } = useApi('/dashboard', null, ['rentals', 'reservations', 'payments', 'service', 'depot', 'articles']);
  if (loading && !data) return <Spinner />;
  const { kpi, utilization, revenue, dueList, pickups } = data;
  const hour = new Date().getHours();
  const greet = hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Hallo' : 'Guten Abend';
  const now = new Date();

  return (
    <>
      <div className="page-head">
        <div>
          <h1>
            {greet}, {user.display_name.split(' ')[0]} 👋
          </h1>
          <p>{now.toLocaleDateString('de-AT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
        </div>
        <div className="row gap">
          <Button size="lg" icon={Undo2} onClick={() => nav('/rueckgabe')}>Rückgabe</Button>
          <Button size="lg" variant="primary" icon={PlusCircle} onClick={() => nav('/verleih/neu')}>Neuer Verleih</Button>
        </div>
      </div>

      <div className="grid g6">
        <Kpi label="Umsatz heute" value={fmtMoney(kpi.revenue_today)} sub={`${kpi.new_today} neue Verträge`} icon={Wallet} onClick={() => nav('/kasse')} />
        <Kpi label="Artikel unterwegs" value={kpi.items_out} sub={`${kpi.open_rentals} offene Verträge`} icon={Package} onClick={() => nav('/vertraege')} />
        <Kpi label="Rückgaben heute" value={kpi.due_today} icon={Clock} onClick={() => nav('/vertraege?filter=due_today')} />
        <Kpi label="Überfällig" value={kpi.overdue} accent={kpi.overdue ? 'red' : null} icon={AlertTriangle} onClick={() => nav('/vertraege?filter=overdue')} />
        <Kpi label="Abholungen heute" value={kpi.pickups_today} icon={CalendarClock} onClick={() => nav('/reservierungen')} />
        <Kpi label="Werkstatt" value={kpi.service_open} sub={`${kpi.service_ready} abholbereit`} icon={Wrench} onClick={() => nav('/werkstatt')} />
      </div>

      <div className="grid g3 mt-l" style={{ gridTemplateColumns: '2fr 1fr', alignItems: 'start' }}>
        <Card title="Umsatz der letzten 14 Tage" actions={<span className="muted small">Offene Beträge: <b className={kpi.unpaid ? 'red' : ''}>{fmtMoney(kpi.unpaid)}</b></span>}>
          <BarChart data={fillDays(revenue)} labelFn={(d) => d.slice(8, 10) + '.'} />
          <BarLabels data={fillDays(revenue)} labelFn={(d) => d.slice(8, 10) + '.'} />
        </Card>
        <Card title="Auslastung" icon={Package} actions={<span className="muted small"><Warehouse size={13} /> Depot {kpi.depot_used}/{kpi.depot_total}</span>}>
          <div className="col gap">
            {utilization.map((u) => {
              const pct = u.total ? Math.round((u.rented / u.total) * 100) : 0;
              return (
                <div key={u.id}>
                  <div className="row between small">
                    <span className="cat-chip" style={{ '--c': u.color }}>{u.name}</span>
                    <span className="muted">
                      {u.rented}/{u.total} · <b style={{ color: 'var(--text)' }}>{pct}%</b>
                    </span>
                  </div>
                  <div className="bar" style={{ marginTop: 5 }}>
                    <i style={{ width: `${pct}%`, background: u.color }} />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      <div className="grid g2 mt-l">
        <Card title="Fällige Rückgaben" icon={Undo2} pad={false}>
          {!dueList.length && <Empty title="Keine fälligen Rückgaben" />}
          {dueList.map((r) => {
            const over = new Date(r.end_at.replace(' ', 'T')) < now;
            return (
              <div key={r.id} className="list-item clickable" onClick={() => nav(`/vertraege/${r.id}`)}>
                <div className="grow">
                  <div className="strong">{customerName(r)}</div>
                  <div className="muted small">
                    {r.contract_no} · {r.items_out} Artikel {r.hotel ? '· ' + r.hotel : ''}
                  </div>
                </div>
                {over ? <Badge color="red" dot>seit {fmtDateTime(r.end_at)}</Badge> : <Badge color="amber">{fmtTime(r.end_at)} Uhr</Badge>}
              </div>
            );
          })}
        </Card>
        <Card title="Abholungen (heute & morgen)" icon={CalendarClock} pad={false}>
          {!pickups.length && <Empty title="Keine Reservierungen fällig" />}
          {pickups.map((p) => (
            <div key={p.id} className="list-item clickable" onClick={() => nav(`/verleih/neu?reservation=${p.id}`)}>
              <div className="grow">
                <div className="strong">{customerName(p)}</div>
                <div className="muted small">
                  {p.reservation_no} · {p.qty} Artikel {p.hotel ? '· ' + p.hotel : ''}
                </div>
              </div>
              <Badge color="blue">{fmtWeekday(p.start_at)} {fmtTime(p.start_at)}</Badge>
              <Button size="sm" variant="primary">Ausgeben</Button>
            </div>
          ))}
        </Card>
      </div>
    </>
  );
}

function fillDays(rows) {
  const map = Object.fromEntries((rows || []).map((r) => [r.day, r.amount]));
  const out = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    out.push({ day: key, amount: map[key] || 0 });
  }
  return out;
}
