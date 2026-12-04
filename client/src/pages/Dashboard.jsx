import { useNavigate } from 'react-router-dom';
import { PlusCircle, Undo2, CalendarPlus, Search, AlertTriangle, CalendarClock, Clock, Wrench, ChevronRight } from 'lucide-react';
import { useApi } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { fmtMoney, fmtTime, fmtWeekday, customerName, fmtDateTime } from '../lib/format.js';
import { Card, Button, Spinner, Empty, Badge } from '../components/ui.jsx';
import { BarChart, BarLabels } from '../components/Charts.jsx';

function ActionTile({ icon: Icon, title, sub, color, primary, onClick, kbd }) {
  return (
    <button className={`action-tile ${primary ? 'primary' : ''}`} onClick={onClick}>
      <span className="tile-icon" style={primary ? null : { background: `${color}1a`, color }}>
        <Icon size={26} />
      </span>
      <span className="grow">
        <b>{title}</b>
        <span>{sub}</span>
      </span>
      {kbd && <kbd className="kbd" style={primary ? { background: 'transparent', color: 'white', borderColor: 'rgb(255 255 255 / 40%)' } : null}>{kbd}</kbd>}
    </button>
  );
}

function TodayItem({ n, label, icon: Icon, red, onClick }) {
  return (
    <div className={`today-item ${red && n ? 'alert-red' : ''}`} onClick={onClick}>
      <span className="n">{n}</span>
      <span className="grow strong">{label}</span>
      <Icon size={20} className="muted" />
    </div>
  );
}

export default function Dashboard() {
  const nav = useNavigate();
  const { user, can } = useAuth();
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
          <h1>{greet}, {user.display_name.split(' ')[0]}</h1>
          <p>{now.toLocaleDateString('de-AT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
        </div>
      </div>

      <div className="action-tiles">
        <ActionTile primary icon={PlusCircle} title="Neuer Verleih" sub="Ausgabe starten" kbd="F2" onClick={() => nav('/verleih/neu')} />
        <ActionTile icon={Undo2} color="#16a34a" title="Rückgabe" sub="Artikel scannen" kbd="F3" onClick={() => nav('/rueckgabe')} />
        <ActionTile icon={CalendarPlus} color="#7c3aed" title="Reservierung" sub="für später vormerken" onClick={() => nav('/reservierungen')} />
        <ActionTile icon={Search} color="#d97706" title="Kunde suchen" sub="Kundenakte öffnen" kbd="F4" onClick={() => nav('/kunden')} />
      </div>

      <div className="section-title">Heute</div>
      <div className="today-strip">
        <TodayItem n={kpi.overdue} label="Überfällig" icon={AlertTriangle} red onClick={() => nav('/vertraege?filter=overdue')} />
        <TodayItem n={kpi.due_today} label="Rückgaben fällig" icon={Clock} onClick={() => nav('/vertraege?filter=due_today')} />
        <TodayItem n={kpi.pickups_today} label="Abholungen" icon={CalendarClock} onClick={() => nav('/reservierungen')} />
        <TodayItem n={kpi.service_ready} label="Service abholbereit" icon={Wrench} onClick={() => nav('/werkstatt')} />
      </div>

      <div className="grid g2 mt-l">
        <Card title="Rückgaben fällig" icon={Undo2} pad={false}>
          {!dueList.length && <Empty title="Keine fälligen Rückgaben" />}
          {dueList.map((r) => {
            const over = new Date(r.end_at.replace(' ', 'T')) < now;
            return (
              <div key={r.id} className="list-item clickable" onClick={() => nav(`/vertraege/${r.id}`)}>
                <div className="grow">
                  <div className="strong">{customerName(r)}</div>
                  <div className="muted small">{r.items_out} Artikel{r.hotel ? ' · ' + r.hotel : ''}{r.phone ? ' · ' + r.phone : ''}</div>
                </div>
                {over ? <Badge color="red" dot>überfällig seit {fmtDateTime(r.end_at)}</Badge> : <Badge color="amber">bis {fmtTime(r.end_at)} Uhr</Badge>}
                <ChevronRight size={18} className="muted" />
              </div>
            );
          })}
        </Card>
        <Card title="Abholungen heute & morgen" icon={CalendarClock} pad={false}>
          {!pickups.length && <Empty title="Keine Abholungen" />}
          {pickups.map((p) => (
            <div key={p.id} className="list-item">
              <div className="grow">
                <div className="strong">{customerName(p)}</div>
                <div className="muted small">{fmtWeekday(p.start_at)} {fmtTime(p.start_at)} · {p.qty} Artikel{p.hotel ? ' · ' + p.hotel : ''}</div>
              </div>
              <Button size="sm" variant="primary" onClick={() => nav(`/verleih/neu?reservation=${p.id}`)}>Ausgeben</Button>
            </div>
          ))}
        </Card>
      </div>

      {can('manager') && (
        <>
          <div className="section-title">Geschäft</div>
          <div className="grid mt" style={{ gridTemplateColumns: '1.6fr 1fr', alignItems: 'start' }}>
            <Card title="Umsatz letzte 14 Tage" actions={<span className="strong">heute {fmtMoney(kpi.revenue_today)}</span>}>
              <BarChart data={fillDays(revenue)} labelFn={(d) => d.slice(8, 10) + '.'} height={180} />
              <BarLabels data={fillDays(revenue)} labelFn={(d) => d.slice(8, 10) + '.'} />
              {kpi.unpaid > 0 && <div className="alert red mt">Offene Beträge aus Verträgen: <b>{fmtMoney(kpi.unpaid)}</b> <Button size="sm" variant="ghost" onClick={() => nav('/vertraege?filter=unpaid')}>anzeigen</Button></div>}
            </Card>
            <Card title="Auslastung jetzt" actions={<span className="muted">{kpi.items_out} Artikel unterwegs</span>}>
              <div className="col gap">
                {utilization.filter((u) => u.total).map((u) => {
                  const pct = Math.round((u.rented / u.total) * 100);
                  return (
                    <div key={u.id}>
                      <div className="row between">
                        <span className="cat-chip" style={{ '--c': u.color }}>{u.name}</span>
                        <span><b>{u.available}</b> <span className="muted">frei von {u.total}</span></span>
                      </div>
                      <div className="bar" style={{ marginTop: 6 }}><i style={{ width: `${pct}%`, background: u.color }} /></div>
                    </div>
                  );
                })}
              </div>
            </Card>
          </div>
        </>
      )}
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
