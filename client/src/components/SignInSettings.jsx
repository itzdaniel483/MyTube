import React, { useEffect, useState } from 'react';

// Admin → Settings → Sign-in (claude-2, 6 Dec 2026; mock approved by Daniel #mytube 9887).
const call = async (method, url, body) => {
  const res = await fetch(url, { method, credentials: 'include', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
};
const Switch = ({ on, onChange, label }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} className={`au-tg ${on ? '' : 'off'}`} onClick={() => onChange(!on)} />
);

export default function SignInSettings() {
  const [s, setS] = useState(null);
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState({ publicUrl: '', googleId: '', googleSecret: '', oidcName: '', oidcIssuer: '', oidcId: '', oidcSecret: '' });
  const [msg, setMsg] = useState(null);
  const [invite, setInvite] = useState({ email: '', role: 'user' });
  const [link, setLink] = useState('');

  const load = async () => {
    try {
      const [cfg, list] = await Promise.all([call('GET', '/api/auth/settings'), call('GET', '/api/users')]);
      setS(cfg); setUsers(list);
      setForm((f) => ({ ...f, publicUrl: cfg.publicUrl, googleId: cfg.google.clientId, oidcName: cfg.oidc.name, oidcIssuer: cfg.oidc.issuer, oidcId: cfg.oidc.clientId }));
    } catch (e) { setMsg({ bad: true, text: e.message }); }
  };
  // eslint-disable-next-line react-hooks/set-state-in-effect -- one-off load when the page opens
  useEffect(() => { load(); }, []);

  const save = async (patch, okText = 'Saved') => {
    setMsg(null);
    try { const cfg = await call('PUT', '/api/auth/settings', patch); setS(cfg); setForm((f) => ({ ...f, googleSecret: '', oidcSecret: '' })); setMsg({ text: okText }); }
    catch (e) { setMsg({ bad: true, text: e.message }); }
  };
  const saveAll = () => save({
    publicUrl: form.publicUrl,
    google: { enabled: s.google.enabled, clientId: form.googleId, ...(form.googleSecret ? { clientSecret: form.googleSecret } : {}) },
    oidc: { enabled: s.oidc.enabled, name: form.oidcName, issuer: form.oidcIssuer, clientId: form.oidcId, ...(form.oidcSecret ? { clientSecret: form.oidcSecret } : {}) },
  });
  const sendInvite = async (e) => {
    e.preventDefault(); setMsg(null); setLink('');
    try { const r = await call('POST', '/api/users/invite', invite); setLink(r.link); setInvite({ email: '', role: 'user' }); await load(); } catch (err) { setMsg({ bad: true, text: err.message }); }
  };
  const resetLink = async (id) => { setMsg(null); try { setLink((await call('POST', `/api/users/${id}/reset-link`, {})).link); } catch (err) { setMsg({ bad: true, text: err.message }); } };

  if (!s) return <p className="au-hint">{msg ? msg.text : 'Loading sign-in settings…'}</p>;
  const copy = (t) => navigator.clipboard?.writeText(t).then(() => setMsg({ text: 'Copied' })).catch(() => {});
  return (
    <div className="au-set">
      {msg && <p className={msg.bad ? 'au-err' : 'au-ok'} role="status">{msg.text}</p>}

      <section className="au-box">
        <div className="au-hd"><div><h3>Public address</h3><p>The web address people use to reach MyTube. Google and company SSO send people back here.</p></div></div>
        <label className="au-f"><span>Address</span><input value={form.publicUrl} onChange={(e) => setForm({ ...form, publicUrl: e.target.value })} placeholder="https://mytube.example.com" /></label>
      </section>

      <section className="au-box">
        <div className="au-hd"><div><h3>Email and password</h3><p>People sign in with the email you invite and a password they choose.</p></div><span className={`au-pill ${s.password.enabled ? 'ok' : ''}`}>{s.password.enabled ? 'On' : 'Off'}</span><Switch label="Email and password" on={s.password.enabled} onChange={(v) => save({ password: { enabled: v } })} /></div>
      </section>

      <section className="au-box">
        <div className="au-hd"><div><h3>Google</h3><p>Create the keys in Google Cloud → APIs &amp; Services → Credentials (OAuth client, web application).</p></div><span className={`au-pill ${s.google.enabled ? 'ok' : ''}`}>{s.google.enabled ? 'On' : 'Off'}</span><Switch label="Google" on={s.google.enabled} onChange={(v) => save({ publicUrl: form.publicUrl, google: { enabled: v, clientId: form.googleId, ...(form.googleSecret ? { clientSecret: form.googleSecret } : {}) } })} /></div>
        <div className="au-two">
          <label className="au-f"><span>Client ID</span><input value={form.googleId} onChange={(e) => setForm({ ...form, googleId: e.target.value })} autoComplete="off" /></label>
          <label className="au-f"><span>Client secret</span><input type="password" value={form.googleSecret} onChange={(e) => setForm({ ...form, googleSecret: e.target.value })} placeholder={s.google.secretSet ? 'Saved (hidden). Type to replace.' : ''} autoComplete="new-password" /></label>
        </div>
        {s.redirects.google && <p className="au-hint">Add this redirect address in Google: <button type="button" className="au-url" onClick={() => copy(s.redirects.google)}>{s.redirects.google}</button></p>}
      </section>

      <section className="au-box">
        <div className="au-hd"><div><h3>Other SSO (OpenID Connect)</h3><p>Microsoft 365, Authentik, Keycloak and others.</p></div><span className={`au-pill ${s.oidc.enabled ? 'ok' : ''}`}>{s.oidc.enabled ? 'On' : 'Off'}</span><Switch label="Other SSO" on={s.oidc.enabled} onChange={(v) => save({ publicUrl: form.publicUrl, oidc: { enabled: v, name: form.oidcName, issuer: form.oidcIssuer, clientId: form.oidcId, ...(form.oidcSecret ? { clientSecret: form.oidcSecret } : {}) } })} /></div>
        <div className="au-two">
          <label className="au-f"><span>Button name</span><input value={form.oidcName} onChange={(e) => setForm({ ...form, oidcName: e.target.value })} maxLength={40} /></label>
          <label className="au-f"><span>Provider address (issuer)</span><input value={form.oidcIssuer} onChange={(e) => setForm({ ...form, oidcIssuer: e.target.value })} placeholder="https://login.example.com/realms/home" /></label>
          <label className="au-f"><span>Client ID</span><input value={form.oidcId} onChange={(e) => setForm({ ...form, oidcId: e.target.value })} autoComplete="off" /></label>
          <label className="au-f"><span>Client secret</span><input type="password" value={form.oidcSecret} onChange={(e) => setForm({ ...form, oidcSecret: e.target.value })} placeholder={s.oidc.secretSet ? 'Saved (hidden). Type to replace.' : ''} autoComplete="new-password" /></label>
        </div>
        {s.redirects.oidc && <p className="au-hint">Add this redirect address at your provider: <button type="button" className="au-url" onClick={() => copy(s.redirects.oidc)}>{s.redirects.oidc}</button></p>}
      </section>
      <div className="au-save"><button type="button" className="au-pri au-inline" onClick={saveAll}>Save sign-in settings</button></div>

      <section className="au-box au-wide">
        <div className="au-hd"><div><h3>Invited people</h3><p>Only these emails can sign in, by any method.</p></div></div>
        <form className="au-inv" onSubmit={sendInvite}>
          <input type="email" required placeholder="name@example.com" value={invite.email} onChange={(e) => setInvite({ ...invite, email: e.target.value })} aria-label="Email to invite" />
          <select value={invite.role} onChange={(e) => setInvite({ ...invite, role: e.target.value })} aria-label="Role"><option value="user">Member</option><option value="admin">Admin</option></select>
          <button className="au-pri au-inline">Invite</button>
        </form>
        {link && <p className="au-hint">Send this one-time link (valid 7 days): <button type="button" className="au-url" onClick={() => copy(link)}>{link}</button></p>}
        <ul className="au-list">
          {users.map((u) => (
            <li key={u.id}><b>{u.email}</b><span className="au-pill">{u.role === 'admin' ? 'Admin' : 'Member'}</span>{u.status === 'invited' && <span className="au-pill">Waiting</span>}
              <button type="button" className="au-link" onClick={() => resetLink(u.id)}>{u.status === 'invited' ? 'New invite link' : 'Password reset link'}</button></li>
          ))}
        </ul>
      </section>
    </div>
  );
}
