import { useEffect, useState } from 'react';
import { LogIn, KeyRound, MountainSnow, CheckCircle2, Server, Info } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { Button, Input, Modal, Field } from '../components/ui.jsx';

export default function Login() {
  const { login } = useAuth();
  const [info, setInfo] = useState({});
  const [form, setForm] = useState({ username: '', password: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [pinUser, setPinUser] = useState(null);
  const [pin, setPin] = useState('');

  useEffect(() => {
    api.get('/auth/info').then(setInfo).catch(() => setErr('Server nicht erreichbar'));
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      login(await api.post('/auth/login', form));
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const pinLogin = async (e) => {
    e?.preventDefault();
    try {
      login(await api.post('/auth/pin', { user_id: pinUser.id, pin }));
    } catch (e) {
      setErr(e.message);
      setPin('');
    }
  };

  return (
    <div className="login-page">
      <div className="login-win">
        <aside className="login-side">
          <div className="login-brand">
            <span className="logo"><MountainSnow size={26} strokeWidth={2} /></span>
            <div>
              <b>AlpinRent</b>
              <span>{info.company_name || 'Verleih-Software'}</span>
            </div>
          </div>
          <div className="login-claim">Verleih, Rückgabe und Kasse – alles an einem Platz.</div>
          <div className="login-feats">
            <div><CheckCircle2 size={17} /> Läuft lokal auf Ihrem Server – keine Cloud</div>
            <div><CheckCircle2 size={17} /> Scanner & Funktionstasten F1 – F12</div>
            <div><CheckCircle2 size={17} /> Alle Kassenplätze live verbunden</div>
          </div>
          <div className="grow" />
          <div className="login-server"><Server size={15} /> Lokaler Server</div>
        </aside>
        <main className="login-main">
          <h2>Anmelden</h2>
          <p>Mit Ihrem Benutzerkonto an diesem Arbeitsplatz anmelden.</p>
          <form className="login-form" onSubmit={submit}>
            <Field label="Benutzer">
              <Input autoFocus value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} autoComplete="username" />
            </Field>
            <Field label="Passwort">
              <Input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="current-password" />
            </Field>
            {err && <div className="alert red">{err}</div>}
            <Button variant="primary" icon={LogIn} loading={busy} type="submit">Anmelden</Button>
            {info.pin_users?.length > 0 && (
              <>
                <div className="sec-label" style={{ marginBottom: 0 }}>Schnellanmeldung per PIN</div>
                <div className="pin-users">
                  {info.pin_users.map((u) => (
                    <Button key={u.id} type="button" icon={KeyRound} onClick={() => { setPinUser(u); setPin(''); setErr(''); }}>{u.display_name}</Button>
                  ))}
                </div>
              </>
            )}
            <p className="login-hint"><Info size={14} /><span><span>Erstanmeldung: <b>admin</b> / <b>admin</b></span><small>Danach das Passwort unter Stammdaten ändern.</small></span></p>
          </form>
        </main>
      </div>
      <Modal open={!!pinUser} onClose={() => setPinUser(null)} title={`PIN für ${pinUser?.display_name}`} width={320}>
        <form onSubmit={pinLogin} className="col gap">
          <Input type="password" inputMode="numeric" autoFocus value={pin} onChange={(e) => setPin(e.target.value)} style={{ fontSize: 24, height: 52, textAlign: 'center', letterSpacing: 10, borderRadius: 12 }} />
          {err && <div className="alert red">{err}</div>}
          <Button variant="primary" type="submit">Anmelden</Button>
        </form>
      </Modal>
    </div>
  );
}
