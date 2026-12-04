import { useEffect, useState } from 'react';
import { LogIn, KeyRound } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { Button, Field, Input, Modal } from '../components/ui.jsx';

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
      <div className="login-hero">
        <div className="brand" style={{ padding: 0 }}>
          <div className="brand-logo">⛷</div>
          <b style={{ fontSize: 18 }}>AlpinRent</b>
        </div>
        <div>
          <h1>Verleih, Service und Kasse – schnell, lokal, ohne Cloud.</h1>
          <p>
            Läuft auf Ihrem eigenen Server im Geschäft. Alle Arbeitsplätze sind live verbunden, Ihre Daten verlassen
            niemals das Haus.
          </p>
        </div>
        <svg className="mountains" viewBox="0 0 800 220" preserveAspectRatio="none" height="220" width="100%">
          <path d="M0 220 L120 90 L190 150 L310 30 L420 140 L500 80 L620 170 L700 110 L800 160 L800 220 Z" fill="#60a5fa" />
          <path d="M0 220 L80 150 L170 190 L280 110 L390 190 L520 120 L640 200 L760 140 L800 170 L800 220 Z" fill="#1e3a8a" />
        </svg>
        <div className="small" style={{ color: '#8ea0c4', position: 'relative' }}>{info.company_name}</div>
      </div>
      <div className="login-form">
        <form onSubmit={submit}>
          <div>
            <h1>Anmelden</h1>
            <p className="muted">Mit Benutzername und Passwort oder schnell per PIN.</p>
          </div>
          <Field label="Benutzername">
            <Input autoFocus value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
          </Field>
          <Field label="Passwort">
            <Input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </Field>
          {err && <div className="alert red">{err}</div>}
          <Button variant="primary" size="lg" icon={LogIn} loading={busy} type="submit">
            Anmelden
          </Button>
          {info.pin_users?.length > 0 && (
            <>
              <div className="muted small mt">Schnellanmeldung</div>
              <div className="pin-users">
                {info.pin_users.map((u) => (
                  <Button key={u.id} type="button" icon={KeyRound} onClick={() => { setPinUser(u); setPin(''); setErr(''); }}>
                    {u.display_name}
                  </Button>
                ))}
              </div>
            </>
          )}
          <p className="muted small mt">Erstanmeldung: <b>admin</b> / <b>admin</b> – bitte danach sofort ändern.</p>
        </form>
      </div>
      <Modal open={!!pinUser} onClose={() => setPinUser(null)} title={`PIN für ${pinUser?.display_name}`} width={340}>
        <form onSubmit={pinLogin} className="col gap">
          <Input type="password" inputMode="numeric" autoFocus value={pin} onChange={(e) => setPin(e.target.value)} style={{ fontSize: 24, height: 52, textAlign: 'center', letterSpacing: 8 }} />
          {err && <div className="alert red">{err}</div>}
          <Button variant="primary" type="submit">Anmelden</Button>
        </form>
      </Modal>
    </div>
  );
}
