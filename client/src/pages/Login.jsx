import { useEffect, useState } from 'react';
import { LogIn, KeyRound } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { Button, Input, Modal } from '../components/ui.jsx';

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
        <div className="modal-head"><h2>AlpinRent – Anmeldung</h2></div>
        <div className="login-brand">
          <span className="logo">⛷</span>
          <div>
            <b>AlpinRent</b>
            <span className="muted">{info.company_name || 'Verleih-Software'} · lokaler Server</span>
          </div>
        </div>
        <form className="login-form" onSubmit={submit}>
          <div className="frm one">
            <label>Benutzer</label>
            <Input autoFocus value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
            <label>Passwort</label>
            <Input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </div>
          {err && <div className="alert red">{err}</div>}
          <Button variant="primary" icon={LogIn} loading={busy} type="submit" style={{ height: 32 }}>Anmelden</Button>
          {info.pin_users?.length > 0 && (
            <>
              <div className="muted small mt">Schnellanmeldung per PIN</div>
              <div className="pin-users">
                {info.pin_users.map((u) => (
                  <Button key={u.id} type="button" icon={KeyRound} onClick={() => { setPinUser(u); setPin(''); setErr(''); }}>{u.display_name}</Button>
                ))}
              </div>
            </>
          )}
          <p className="muted small mt" style={{ margin: 0 }}>Erstanmeldung: <b>admin</b> / <b>admin</b> – danach unter Stammdaten ändern.</p>
        </form>
      </div>
      <Modal open={!!pinUser} onClose={() => setPinUser(null)} title={`PIN für ${pinUser?.display_name}`} width={320}>
        <form onSubmit={pinLogin} className="col gap">
          <Input type="password" inputMode="numeric" autoFocus value={pin} onChange={(e) => setPin(e.target.value)} style={{ fontSize: 22, height: 44, textAlign: 'center', letterSpacing: 8 }} />
          {err && <div className="alert red">{err}</div>}
          <Button variant="primary" type="submit">Anmelden</Button>
        </form>
      </Modal>
    </div>
  );
}
