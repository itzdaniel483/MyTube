import React, { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';

// Sign-in screens (claude-2, 6 Dec 2026; mock approved by Daniel #mytube 9887): login, first-run setup, invitation.
const post = async (url, body) => {
  const res = await fetch(url, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
};

const Shell = ({ title, sub, children, foot }) => (
  <div className="mt au-page">
    <div className="au-card">
      <div className="au-logo">M</div>
      <h1>{title}</h1>
      {sub && <p className="au-sub">{sub}</p>}
      {children}
      {foot && <p className="au-foot">{foot}</p>}
    </div>
  </div>
);
const Field = ({ label, ...rest }) => (<label className="au-f"><span>{label}</span><input {...rest} /></label>);

export function LoginScreen({ config }) {
  const { refresh } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const m = config.methods || {};
  const sso = (m.google ? 1 : 0) + (m.oidc ? 1 : 0);
  if (config.mode === 'demo') {
    return (<Shell title="Welcome to the demo" sub="Made-up videos. Pick a demo person to look around."><a className="au-pri" href={config.signIn}>Choose a demo person</a></Shell>);
  }
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await post('/api/auth/login', { email, password }); await refresh(); } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <Shell title="Welcome back" sub="Sign in to your private library." foot="Invitation only. Ask an admin if you need access.">
      {m.google && <a className="au-sso" href="/auth/google/start"><span className="au-g" />Continue with Google</a>}
      {m.oidc && <a className="au-sso" href="/auth/oidc/start"><span className="au-k">{String(m.oidc).charAt(0).toUpperCase()}</span>Continue with {m.oidc}</a>}
      {m.password && sso > 0 && <div className="au-or">or use email</div>}
      {m.password && (
        <form onSubmit={submit}>
          <Field label="Email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <Field label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          {error && <p className="au-err" role="alert">{error}</p>}
          <button className="au-pri" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        </form>
      )}
      {!m.password && !sso && <p className="au-err">No sign-in method is switched on. An admin needs to turn one on.</p>}
    </Shell>
  );
}

export function SetupScreen() {
  const { refresh } = useAuth();
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await post('/api/auth/setup', f); await refresh(); } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <Shell title="Set up MyTube" sub="Create the first admin account. You can invite other people afterwards, and add Google or company sign-in in Settings.">
      <form onSubmit={submit}>
        <Field label="Your name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <Field label="Email" type="email" autoComplete="username" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
        <Field label="Password (10 or more characters)" type="password" autoComplete="new-password" minLength={10} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required />
        {error && <p className="au-err" role="alert">{error}</p>}
        <button className="au-pri" disabled={busy}>{busy ? 'Creating…' : 'Create admin account'}</button>
      </form>
    </Shell>
  );
}

export function InviteScreen({ token }) {
  const { refresh } = useAuth();
  const [email, setEmail] = useState(null);
  const [bad, setBad] = useState('');
  const [f, setF] = useState({ name: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch(`/api/auth/invite/${encodeURIComponent(token)}`).then(async (r) => { const d = await r.json(); if (r.ok) setEmail(d.email); else setBad(d.error); }).catch(() => setBad('Could not check this link'));
  }, [token]);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await post(`/api/auth/invite/${encodeURIComponent(token)}`, f); window.history.replaceState({}, '', '/'); await refresh(); } catch (err) { setError(err.message); setBusy(false); }
  };
  if (bad) return (<Shell title="This link no longer works" sub={bad}><a className="au-pri" href="/">Go to sign in</a></Shell>);
  if (!email) return (<Shell title="Checking your invitation…" />);
  return (
    <Shell title="Choose your password" sub={`You were invited as ${email}.`}>
      <form onSubmit={submit}>
        <Field label="Your name (optional)" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <Field label="Password (10 or more characters)" type="password" autoComplete="new-password" minLength={10} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required />
        {error && <p className="au-err" role="alert">{error}</p>}
        <button className="au-pri" disabled={busy}>{busy ? 'Saving…' : 'Save and sign in'}</button>
      </form>
    </Shell>
  );
}
