'use client';

import './page.css';

import { useCallback, useEffect, useState } from 'react';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { getPersistentMarker } from '@/lib/fingerprint/persistentMarker';

async function call(body) {
  let marker = null;
  try { marker = await getPersistentMarker(); } catch { /* optional */ }
  const res = await fetch('/api/hallie/account', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...body, marker }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

export default function HallieAccount() {
  const [mode, setMode] = useState('login'); // login | signup | verify | profile
  const [me, setMe] = useState(null);
  const [passkeys, setPasskeys] = useState([]);
  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pendingId, setPendingId] = useState('');
  const [code, setCode] = useState('');
  const [pkName, setPkName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const data = await call({ action: 'me' }).catch(() => ({}));
    setMe(data.account || null);
    setPasskeys(data.passkeys || []);
    setMode(data.account ? 'profile' : 'login');
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  async function run(fn) {
    setBusy(true);
    setError('');
    try { await fn(); } catch (err) {
      setError(err?.name === 'NotAllowedError' ? 'Cancelled.' : err.message);
    } finally { setBusy(false); }
  }

  const doLogin = (e) => { e.preventDefault(); run(async () => { await call({ action: 'login', identifier, password }); setPassword(''); await refresh(); }); };
  const doSignup = (e) => { e.preventDefault(); run(async () => { const d = await call({ action: 'signup', username, email, password }); setPendingId(d.pendingId); setPassword(''); setMode('verify'); }); };
  const doVerify = (e) => { e.preventDefault(); run(async () => { await call({ action: 'verify', pendingId, code }); setCode(''); await refresh(); }); };
  const doPasskeyLogin = () => run(async () => {
    const start = await call({ action: 'passkey-login-options' });
    const response = await startAuthentication({ optionsJSON: start.options });
    await call({ action: 'passkey-login', token: start.token, response });
    await refresh();
  });
  const addPasskey = () => run(async () => {
    const start = await call({ action: 'passkey-options' });
    const response = await startRegistration({ optionsJSON: start.options });
    await call({ action: 'passkey-verify', token: start.token, response, name: pkName });
    setPkName('');
    await refresh();
  });
  const removePasskey = (id) => run(async () => { await call({ action: 'passkey-remove', id }); await refresh(); });
  const logout = () => run(async () => { await call({ action: 'logout' }); setMe(null); setMode('login'); });

  return (
    <>
      <div className="fade-top"></div>
      <main>
        <a href="/hallie/login" className="back-link">← Back</a>
        <h1>Hallie™ account</h1>
        {error && <p className="login-error">{error}</p>}

        {mode === 'login' && (
          <>
            <p className="login-note">Log in with your username or email. Your saved chats follow your account.</p>
            <form className="acct-form" onSubmit={doLogin}>
              <div><label className="acct-label">Username or email</label>
                <input className="acct-input" value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" required /></div>
              <div><label className="acct-label">Password</label>
                <input className="acct-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></div>
              <button className="acct-btn" disabled={busy}>{busy ? 'Working…' : 'Log in'}</button>
            </form>
            <div className="acct-form">
              <button className="acct-btn" disabled={busy} onClick={doPasskeyLogin}>Log in with a passkey</button>
              <button className="acct-link" onClick={() => { setError(''); setMode('signup'); }}>Create an account</button>
            </div>
          </>
        )}

        {mode === 'signup' && (
          <>
            <p className="login-note">Pick a username and password. We email a code to confirm it is you.</p>
            <form className="acct-form" onSubmit={doSignup}>
              <div><label className="acct-label">Username</label>
                <input className="acct-input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" maxLength={20} required /></div>
              <div><label className="acct-label">Email</label>
                <input className="acct-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required /></div>
              <div><label className="acct-label">Password (10 or more characters)</label>
                <input className="acct-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={10} required /></div>
              <button className="acct-btn" disabled={busy}>{busy ? 'Working…' : 'Create account'}</button>
            </form>
            <button className="acct-link" onClick={() => { setError(''); setMode('login'); }}>I already have an account</button>
          </>
        )}

        {mode === 'verify' && (
          <>
            <p className="login-note">We sent a 6-digit code to your email. Enter it here. It works for 15 minutes.</p>
            <form className="acct-form" onSubmit={doVerify}>
              <div><label className="acct-label">Code</label>
                <input className="acct-input" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoComplete="one-time-code" required /></div>
              <button className="acct-btn" disabled={busy}>{busy ? 'Working…' : 'Confirm'}</button>
            </form>
          </>
        )}

        {mode === 'profile' && me && (
          <>
            <p className="login-note">Signed in as <strong>{me.username}</strong> ({me.email}).</p>
            <h2 style={{ color: '#d4a5ff', fontSize: 20 }}>Passkeys</h2>
            <p className="login-note">A passkey lets you log in with Face ID or Touch ID instead of a password. Optional.</p>
            {passkeys.map((k) => (
              <div key={k.id} className="acct-row">
                <span>{k.name}<br /><small>Added {new Date(k.createdAt).toLocaleDateString()}</small></span>
                <button className="acct-link" disabled={busy} onClick={() => removePasskey(k.id)}>Remove</button>
              </div>
            ))}
            <div className="acct-form" style={{ marginTop: 14 }}>
              <input className="acct-input" placeholder="Name, for example iPhone" maxLength={40} value={pkName} onChange={(e) => setPkName(e.target.value)} />
              <button className="acct-btn" disabled={busy} onClick={addPasskey}>Add a passkey</button>
              <a className="acct-btn" href="/hallie/chat" style={{ textDecoration: 'none', textAlign: 'center' }}>Go to Hallie chat</a>
              <button className="acct-link" disabled={busy} onClick={logout}>Log out</button>
            </div>
          </>
        )}
        <div className="footer"><p>© 2026 TJB Management Inc. All rights reserved.</p></div>
      </main>
    </>
  );
}
