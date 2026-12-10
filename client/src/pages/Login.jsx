import { useEffect, useState } from 'react';
import { LogIn, KeyRound, Info } from 'lucide-react';
import { api } from '../lib/api.js';
import { useAuth, LOGIN_SEEN } from '../lib/auth.jsx';
import { Button, Input, Modal, Field, BrandMark, useToast } from '../components/ui.jsx';

export default function Login() {
  const { login } = useAuth();
  const toast = useToast();
  // Zugangsdaten der Erstanmeldung nur, solange an diesem Gerät noch nie jemand angemeldet war
  const [firstRun] = useState(() => !localStorage.getItem(LOGIN_SEEN));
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
      const res = await api.post('/auth/login', form);
      login(res);
      // Standardpasswort noch aktiv: der Person sagen, die es ändern kann – statt es allen an der Theke zu zeigen
      if (form.username === 'admin' && form.password === 'admin') toast.warn('Standardpasswort aktiv – bitte unter System › Mein Konto ändern');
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
      <div className="login-col">
        <div className="login-brand">
          <BrandMark size={44} />
          <div>
            <b>AlpinRent</b>
            <span>{info.company_name || 'Verleih-Software'}</span>
          </div>
        </div>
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
            {firstRun && <p className="login-hint"><Info size={14} /><span><span>Erstanmeldung: <b>admin</b> / <b>admin</b></span><small>Danach das Passwort unter System › Mein Konto ändern.</small></span></p>}
          </form>
        </main>
        <div className="login-foot"><i /> Läuft lokal auf Ihrem Server – keine Cloud</div>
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
