'use client';

import { themedConfirm } from '@/lib/themedDialog';
import './page.css';

import { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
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

const STAGE_TEXT = {
  email: 'Step 2: we emailed you a 6-digit code. Enter it here.',
  totp: 'Step 3: open your authenticator app (for example Oracle Mobile Authenticator) and enter the 6-digit code. It changes every 30 seconds.',
  passkey: 'Last step: use Face ID, Touch ID or your screen lock to unlock your passkey.',
  'enroll-passkey': 'Create your passkey. Your phone will ask for Face ID, Touch ID or your screen lock, and keep the passkey safe in your Apple ID (iCloud Keychain).',
  'apple-username': 'Pick a username to finish creating your TJB account.',
  'enroll-totp': 'Add this account to your authenticator app, then enter the 6-digit code it shows.',
};

// Where to send someone once sign-in finishes: the page they came from.
// Only same-site paths ("/..."), never another site or this page itself.
function safePath(p) {
  if (typeof p !== 'string' || !p.startsWith('/') || p.startsWith('//') || p.startsWith('/\\')) return null;
  if (p.startsWith('/hallie/account')) return null;
  return p;
}
let cameFrom = null;
function returnPath() {
  const next = safePath(new URLSearchParams(window.location.search).get('next'));
  return next || cameFrom;
}
// Kept while the person is away on Apple's page.
const APPLE_NEXT = 'tjb:apple-next';
if (typeof window !== 'undefined') {
  try {
    const r = document.referrer ? new URL(document.referrer) : null;
    if (r && r.origin === window.location.origin) cameFrom = safePath(r.pathname + r.search + r.hash);
  } catch { /* no referrer */ }
}

// Shown whenever a username has a period or underscore: those must match exactly
// (capitals don't).
const SYMBOL_NOTE = "Periods and underscores count: you'll need to type them exactly the same way every time you sign in.";
const hasSymbol = (v) => /[._]/.test(String(v ?? '').split('@')[0]) && !String(v ?? '').includes('@');

function AppleButton({ busy, onClick, children }) {
  return (
    <button type="button" className="acct-apple" disabled={busy} onClick={onClick}>
      <svg viewBox="0 0 384 512" width="17" height="20" aria-hidden="true"><path fill="currentColor" d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z" /></svg>
      {children}
    </button>
  );
}

export default function HallieAccount() {
  const [mode, setMode] = useState('login'); // login | signup | verify | chain | profile | reset
  const [me, setMe] = useState(null);
  const [passkeys, setPasskeys] = useState([]);
  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pendingId, setPendingId] = useState('');
  const [code, setCode] = useState('');
  const [pkName, setPkName] = useState('');
  const [stage, setStage] = useState(null); // { next, stageToken, options, token }
  const [totpSetup, setTotpSetup] = useState(null); // { secret, uri, qr }
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // reset
  const [rTarget, setRTarget] = useState('password');
  const [rProofs, setRProofs] = useState({ password: '', email: '', totp: '', passkey: null });
  const [rNewPw, setRNewPw] = useState('');
  const [rMsg, setRMsg] = useState('');
  const [rNewEmail, setRNewEmail] = useState('');
  const [rEmailCode, setREmailCode] = useState('');
  const [rEmailPending, setREmailPending] = useState(false);
  const [rStep, setRStep] = useState('target');
  const [rMethods, setRMethods] = useState(null);
  const [connections, setConnections] = useState([]);
  const [setPw, setSetPw] = useState('');
  const [setMsg, setSetMsg] = useState('');
  const [firstPw, setFirstPw] = useState('');
  const [firstPwMsg, setFirstPwMsg] = useState('');
  const [delPw, setDelPw] = useState('');
  const [changeEmail, setChangeEmail] = useState('');
  const [changeEmailPw, setChangeEmailPw] = useState('');
  const [changeEmailCode, setChangeEmailCode] = useState('');
  const [emailChangePending, setEmailChangePending] = useState(false);
  const [emailChangeMsg, setEmailChangeMsg] = useState('');

  const refresh = useCallback(async () => {
    const data = await call({ action: 'me' }).catch(() => ({}));
    setMe(data.account || null);
    setPasskeys(data.passkeys || []);
    setConnections(data.connections || []);
    setMode(data.account ? 'profile' : 'login');
    setStage(null);
  }, []);

  // Back from Apple's page (?apple=1): carry on with that sign-in. Otherwise
  // show whoever is signed in.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('apple') !== '1') { refresh(); return; }
    url.searchParams.delete('apple');
    try {
      const next = safePath(sessionStorage.getItem(APPLE_NEXT));
      sessionStorage.removeItem(APPLE_NEXT);
      if (next) url.searchParams.set('next', next);
    } catch { /* storage is off */ }
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    run(async () => { await advance(await call({ action: 'login-apple', web: true })); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A sign-in provider (X, Google, Apple, TikTok) that fails sends us back
  // with ?error=…; show it instead of failing silently, then tidy the URL.
  useEffect(() => {
    const url = new URL(window.location.href);
    const err = url.searchParams.get('error');
    if (!err) return;
    setError(err.slice(0, 180));
    url.searchParams.delete('error');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }, []);

  async function run(fn) {
    setBusy(true);
    setError('');
    try { await fn(); } catch (err) {
      setError(err?.name === 'NotAllowedError' ? 'Cancelled.' : err.message);
    } finally { setBusy(false); }
  }

  async function advance(data) {
    if (data.complete) {
      setCode('');
      const back = returnPath();
      if (back) { window.location.assign(back); return; }
      await refresh();
      return;
    }
    setStage(data);
    setCode('');
    setTotpSetup(null);
    setMode('chain');
    if (data.emailError) setError(data.emailError);
    if (data.next === 'enroll-totp') {
      const t = await call({ action: 'step', stage: 'enroll-totp', phase: 'options', stageToken: data.stageToken });
      setTotpSetup({ secret: t.secret, uri: t.uri, qr: await QRCode.toDataURL(t.uri, { margin: 1, width: 220 }) });
    }
  }

  const doLogin = (e) => { e.preventDefault(); run(async () => { const d = await call({ action: 'login', identifier, password }); setPassword(''); await advance(d); }); };
  const doSignup = (e) => { e.preventDefault(); run(async () => { const d = await call({ action: 'signup', username, email, password }); setPendingId(d.pendingId); setPassword(''); setMode('verify'); }); };
  const doVerify = (e) => { e.preventDefault(); run(async () => { await advance(await call({ action: 'verify', pendingId, code })); }); };

  const loginWithApple = () => {
    try {
      const back = returnPath();
      if (back) sessionStorage.setItem(APPLE_NEXT, back); else sessionStorage.removeItem(APPLE_NEXT);
    } catch { /* storage is off */ }
    window.location.assign(`/auth/hallie/apple?from=${encodeURIComponent('/hallie/account')}`);
  };
  const doAppleSignup = (e) => { e.preventDefault(); run(async () => { await advance(await call({ action: 'apple-signup', stageToken: stage.stageToken, username })); }); };
  const addFirstPassword = (e) => { e.preventDefault(); run(async () => {
    await call({ action: 'set-password', password: firstPw });
    setFirstPw('');
    setMe((m) => ({ ...m, hasPassword: true }));
    setFirstPwMsg('Password added.');
  }); };

  const stepWith = (extra) => run(async () => {
    await advance(await call({ action: 'step', stage: stage.next, stageToken: stage.stageToken, ...extra }));
  });
  const usePasskey = () => run(async () => {
    const response = await startAuthentication({ optionsJSON: stage.options });
    await advance(await call({ action: 'step', stage: 'passkey', stageToken: stage.stageToken, token: stage.token, response }));
  });
  const enrollPasskey = () => run(async () => {
    const start = await call({ action: 'step', stage: 'enroll-passkey', phase: 'options', stageToken: stage.stageToken });
    const response = await startRegistration({ optionsJSON: start.options });
    await advance(await call({ action: 'step', stage: 'enroll-passkey', phase: 'verify', stageToken: stage.stageToken, token: start.token, response, name: pkName || 'My passkey' }));
  });
  const connectProvider = (id) => {
    const from = encodeURIComponent('/hallie/account');
    window.location.assign(id === 'tiktok' ? `/auth/tiktok/system-login?from=${from}` : `/auth/hallie/${id}?from=${from}`);
  };
  const disconnectProvider = (id) => run(async () => {
    const res = await fetch('/api/hallie/chats', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'unlink', provider: id }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || 'Could not remove that connection.');
    await refresh();
  });
  const skipStage = () => stepWith({ skip: true });
  const toggleReq = (key, on) => run(async () => {
    setSetMsg('');
    const d = await call({ action: 'settings', key, on, password: on ? undefined : setPw });
    setMe((m) => ({ ...m, requirements: d.requirements }));
    setSetPw('');
    setSetMsg(on ? 'Turned on.' : 'Turned off.');
  });
  const deleteAccount = () => run(async () => {
    if (!await themedConfirm('Delete your TJB account? It will be deactivated and you will be signed out. You have 30 days to change your mind by logging back in. After that it is deleted for good.')) return;
    await call({ action: 'delete-account', password: delPw });
    setDelPw('');
    try { localStorage.removeItem('hallie:chat:v1'); } catch { /* ignore */ }
    setMe(null); setMode('login');
    setError('Your account is deactivated and will be deleted in 30 days. Log in again before then to restore it.');
  });
  const restoreAccountNow = () => run(async () => { await call({ action: 'restore-account' }); await refresh(); });
  const startEmailChange = () => run(async () => {
    await call({ action: 'email-change-start', email: changeEmail, password: changeEmailPw });
    setEmailChangePending(true);
    setEmailChangeMsg('A verification code was sent to the new email address.');
    setChangeEmailPw('');
  });
  const finishEmailChange = () => run(async () => {
    await call({ action: 'email-change-finish', code: changeEmailCode });
    setMe(null);
    setMode('login');
    setEmailChangePending(false);
    setChangeEmail('');
    setChangeEmailCode('');
    setEmailChangeMsg('');
    setError('Email changed. Sign in again using your new email address.');
  });
  const submitCode = (e) => { e.preventDefault(); stepWith({ code }); };

  const addPasskey = () => run(async () => {
    const start = await call({ action: 'passkey-options' });
    const response = await startRegistration({ optionsJSON: start.options });
    await call({ action: 'passkey-verify', token: start.token, response, name: pkName });
    setPkName('');
    await refresh();
  });
  const removePasskey = (id) => run(async () => { await call({ action: 'passkey-remove', id }); await refresh(); });
  const logout = () => run(async () => { await call({ action: 'logout' }); try { localStorage.removeItem('hallie:chat:v1'); } catch { /* ignore */ } setMe(null); setMode('login'); });

  const sendUsername = (e) => {
    e.preventDefault();
    run(async () => { await call({ action: 'forgot-username', email: forgotEmail.trim() }); setRMsg('If an account uses that email, we sent the username to it.'); });
  };

  // Reset: one page per item. Proofs are collected page by page and checked
  // together by the server at the end.
  const resetSteps = () => {
    const m = rMethods || {};
    return ['target', 'who',
      ...(rTarget !== 'password' && m.password && !m.noPassword ? ['password'] : []),
      ...(rTarget !== 'email' && m.email ? ['email-code'] : []),
      ...(rTarget !== 'authenticator' && m.authenticator ? ['authenticator'] : []),
      ...(rTarget === 'password' ? ['new-password'] : []),
      ...(rTarget === 'email' ? ['new-email'] : []),
      'confirm'];
  };
  const needsPasskey = rTarget !== 'passkey' && !!rMethods?.passkey;
  const resetSendEmail = () => run(async () => { await call({ action: 'reset-start', identifier: identifier.trim() }); setRMsg('We emailed you a code.'); });
  const openReset = () => {
    setError(''); setRMsg(''); setRStep('target'); setRMethods(null);
    setRProofs({ password: '', email: '', totp: '', passkey: null });
    setRNewPw(''); setRNewEmail(''); setREmailCode(''); setMode('reset');
  };
  const resetBack = () => {
    setError(''); setRMsg('');
    const steps = resetSteps();
    const i = steps.indexOf(rStep);
    if (i <= 0 || rStep === 'new-email-code' || rStep === 'done') { setMode('login'); return; }
    setRStep(steps[i - 1]);
  };
  const resetNext = (e) => {
    e.preventDefault();
    run(async () => {
      setRMsg('');
      if (rStep === 'who') {
        const lookup = await call({ action: 'reset-options', identifier: identifier.trim() });
        if (!lookup.methods) throw new Error('We could not find that account.');
        if (!lookup.methods[rTarget]) throw new Error('That is not turned on for this account.');
        setRMethods(lookup.methods);
        const m = lookup.methods;
        if (rTarget !== 'password' && !m.noPassword) setRStep('password');
        else if (m.email && rTarget !== 'email') setRStep('email-code');
        else if (m.authenticator && rTarget !== 'authenticator') setRStep('authenticator');
        else setRStep(rTarget === 'password' ? 'new-password' : rTarget === 'email' ? 'new-email' : 'confirm');
        return;
      }
      if (rStep === 'new-email-code') {
        await call({ action: 'reset-email-finish', identifier: identifier.trim(), code: rEmailCode });
        setRStep('done');
        setRMsg('Email changed. Sign in again using your new email address.');
        return;
      }
      if (rStep !== 'confirm') {
        const steps = resetSteps();
        setRStep(steps[steps.indexOf(rStep) + 1]);
        return;
      }
      const proofs = { ...rProofs };
      if (needsPasskey) {
        const start = await call({ action: 'reset-passkey-options', identifier: identifier.trim() });
        if (!start.options || !start.token) throw new Error('A passkey is enabled, but a passkey challenge could not be started.');
        proofs.passkey = { token: start.token, response: await startAuthentication({ optionsJSON: start.options }) };
      }
      const result = await call({
        action: 'reset-finish',
        identifier: identifier.trim(),
        target: rTarget,
        proofs,
        newPassword: rNewPw,
        newEmail: rTarget === 'email' ? rNewEmail : undefined,
      });
      setRProofs({ password: '', email: '', totp: '', passkey: null });
      setRNewPw('');
      if (result.emailChangePending) {
        setRStep('new-email-code');
        setRMsg('A verification code was sent to the new email address.');
      } else {
        setRStep('done');
        setRMsg('Done. Log in again. You will be asked to set up anything you reset.');
      }
    });
  };

  // Each screen has its own address. Progress lives in this page, so opening
  // one of these addresses directly starts from the log-in page.
  const path = mode === 'login' || mode === 'profile' ? ''
    : mode === 'chain' ? `/sign-in/${stage?.next ?? ''}`
      : mode === 'reset' ? `/reset/${rStep}`
        : mode === 'forgot' ? '/forgot-username' : `/${mode}`;
  useEffect(() => {
    const url = `/hallie/account${path}`;
    if (window.location.pathname !== url) window.history.replaceState(null, '', url + window.location.search);
  }, [path]);

  const needs = stage ? STAGE_TEXT[stage.next] : '';
  const isCode = stage && (stage.next === 'email' || stage.next === 'totp' || stage.next === 'enroll-totp');

  return (
    <>
      <div className="fade-top"></div>
      <main>
        <a href="/hallie/login" className="back-link">← Back</a>
        <h1>TJB account</h1>
        {error && <p className="login-error">{error}</p>}

        {mode === 'login' && (
          <>
            <form className="acct-form" onSubmit={doLogin}>
              <div><label className="acct-label">Username or email</label>
                <input className="acct-input" value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" required />
                {hasSymbol(identifier) && <p className="login-note">{SYMBOL_NOTE}</p>}</div>
              <div><label className="acct-label">Password</label>
                <input className="acct-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></div>
              <button className="acct-btn" disabled={busy}>{busy ? 'Working…' : 'Continue'}</button>
            </form>
            <div className="acct-form">
              <AppleButton busy={busy} onClick={loginWithApple}>Sign in with Apple</AppleButton>
              <button className="acct-link" onClick={() => { setError(''); setMode('signup'); }}>Create an account</button>
              <button className="acct-link" onClick={openReset}>Reset something</button>
              <button className="acct-link" onClick={() => { setError(''); setRMsg(''); setMode('forgot'); }}>Forgot username?</button>
            </div>
          </>
        )}

        {mode === 'signup' && (
          <>
            <p className="login-note">Pick a username and password. We email a code to confirm it is you. Then you set up an authenticator app and a passkey. Every account needs both.</p>
            <form className="acct-form" onSubmit={doSignup}>
              <div><label className="acct-label">Username</label>
                <input className="acct-input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" maxLength={20} required />
                {hasSymbol(username) && <p className="login-note">{SYMBOL_NOTE}</p>}</div>
              <div><label className="acct-label">Email</label>
                <input className="acct-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required /></div>
              <div><label className="acct-label">Password (10 or more characters)</label>
                <input className="acct-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={10} required /></div>
              <button className="acct-btn" disabled={busy}>{busy ? 'Working…' : 'Create account'}</button>
            </form>
            <div className="acct-form"><AppleButton busy={busy} onClick={loginWithApple}>Sign up with Apple</AppleButton></div>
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

        {mode === 'chain' && stage && (
          <>
            <p className="login-note">{needs}</p>
            {stage.next === 'apple-username' && (
              <form className="acct-form" onSubmit={doAppleSignup}>
                <div><label className="acct-label">Username</label>
                  <input className="acct-input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" maxLength={20} required />
                  {hasSymbol(username) && <p className="login-note">{SYMBOL_NOTE}</p>}</div>
                <button className="acct-btn" disabled={busy}>{busy ? 'Working…' : 'Create account'}</button>
              </form>
            )}
            {stage.next === 'passkey' && <div className="acct-form"><button className="acct-btn" disabled={busy} onClick={usePasskey}>Use Face ID / Touch ID</button></div>}
            {stage.next === 'enroll-passkey' && (
              <div className="acct-form">
                <input className="acct-input" placeholder="Name, for example iPhone" maxLength={40} value={pkName} onChange={(e) => setPkName(e.target.value)} />
                <button className="acct-btn" disabled={busy} onClick={enrollPasskey}>Create passkey</button>
              </div>
            )}
            {stage.next === 'enroll-totp' && totpSetup && (
              <div className="acct-form">
                <img src={totpSetup.qr} alt="Authenticator QR code" width="220" height="220" style={{ borderRadius: 8 }} />
                <p className="login-note">Or add it by hand. Key: <strong style={{ wordBreak: 'break-all' }}>{totpSetup.secret}</strong></p>
                <a className="acct-link" href={totpSetup.uri}>Open in my authenticator app</a>
              </div>
            )}
            {(stage.next === 'enroll-passkey' || stage.next === 'enroll-totp') && (
              <button className="acct-link" disabled={busy} onClick={skipStage}>Skip for now (turn on later in account settings)</button>
            )}
            {isCode && (
              <form className="acct-form" onSubmit={submitCode}>
                <input className="acct-input" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoComplete="one-time-code" placeholder="6-digit code" required />
                <button className="acct-btn" disabled={busy}>{busy ? 'Working…' : 'Continue'}</button>
              </form>
            )}
            <button className="acct-link" onClick={() => { setStage(null); setMode('login'); }}>Start over</button>
          </>
        )}

        {mode === 'forgot' && (
          <>
            <p className="login-note">Enter your account email and we will send you your username.</p>
            {rMsg && <p className="login-note">{rMsg}</p>}
            <form className="acct-form" onSubmit={sendUsername}>
              <div><label className="acct-label">Email address</label>
                <input className="acct-input" type="email" value={forgotEmail} onChange={(e) => setForgotEmail(e.target.value)} autoComplete="email" required /></div>
              <button className="acct-btn" disabled={busy}>{busy ? 'Working…' : 'Email my username'}</button>
            </form>
            <button className="acct-link" onClick={() => { setError(''); setRMsg(''); setMode('login'); }}>Back to log in</button>
          </>
        )}

        {mode === 'reset' && (
          <>
            {rMsg && <p className="login-note">{rMsg}</p>}
            {rStep !== 'done' && (
              <form className="acct-form" onSubmit={resetNext} key={rStep}>
                {rStep === 'target' && <div><label className="acct-label">What do you want to reset?</label>
                  <select className="acct-input" value={rTarget} onChange={(e) => { setRTarget(e.target.value); setRMethods(null); }}>
                    <option value="password">My password</option>
                    <option value="authenticator">My authenticator app</option>
                    <option value="passkey">My passkey</option>
                    <option value="email">My email address</option>
                  </select></div>}
                {rStep === 'who' && <div><label className="acct-label">Username or email</label>
                  <input className="acct-input" value={identifier} onChange={(e) => setIdentifier(e.target.value)} autoComplete="username" required />
                  {hasSymbol(identifier) && <p className="login-note">{SYMBOL_NOTE}</p>}</div>}
                {rStep === 'password' && <div><label className="acct-label">Password</label>
                  <input className="acct-input" type="password" value={rProofs.password} onChange={(e) => setRProofs({ ...rProofs, password: e.target.value })} autoComplete="current-password" required /></div>}
                {rStep === 'email-code' && <div><label className="acct-label">Emailed code</label>
                  <input className="acct-input" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={rProofs.email} onChange={(e) => setRProofs({ ...rProofs, email: e.target.value.replace(/\D/g, '') })} autoComplete="one-time-code" required />
                  <button type="button" className="acct-link" disabled={busy} onClick={resetSendEmail}>Email me a code</button></div>}
                {rStep === 'authenticator' && <div><label className="acct-label">Authenticator code</label>
                  <input className="acct-input" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={rProofs.totp} onChange={(e) => setRProofs({ ...rProofs, totp: e.target.value.replace(/\D/g, '') })} required /></div>}
                {rStep === 'new-password' && <div><label className="acct-label">New password (10 or more characters)</label>
                  <input className="acct-input" type="password" minLength={10} value={rNewPw} onChange={(e) => setRNewPw(e.target.value)} autoComplete="new-password" required /></div>}
                {rStep === 'new-email' && <div><label className="acct-label">New email address</label>
                  <input className="acct-input" type="email" value={rNewEmail} onChange={(e) => setRNewEmail(e.target.value)} autoComplete="email" required /></div>}
                {rStep === 'confirm' && <p className="login-note">{needsPasskey ? 'Last step: use Face ID, Touch ID or your screen lock to unlock your passkey.' : 'Last step: confirm the reset.'}</p>}
                {rStep === 'new-email-code' && <div><label className="acct-label">Code sent to your new email</label>
                  <input className="acct-input" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={rEmailCode} onChange={(e) => setREmailCode(e.target.value.replace(/\D/g, ''))} autoComplete="one-time-code" required /></div>}
                <button className="acct-btn" disabled={busy}>{busy ? 'Working…' : rStep === 'confirm' ? (needsPasskey ? 'Use passkey and reset' : 'Reset') : 'Continue'}</button>
              </form>
            )}
            <button className="acct-link" onClick={resetBack}>{rStep === 'target' || rStep === 'done' || rStep === 'new-email-code' ? 'Back to log in' : 'Back'}</button>
          </>
        )}

        {mode === 'profile' && me && (
          <>
            <p className="login-note">Signed in as <strong>{me.username}</strong> ({me.email}).</p>
            {me.deactivated && (
              <div className="acct-form">
                <p className="login-error">This account is deactivated and will be deleted for good on {new Date(me.deactivated.deleteAfter).toLocaleDateString()}.</p>
                <button className="acct-btn" disabled={busy} onClick={restoreAccountNow}>Restore my account</button>
              </div>
            )}
            {firstPwMsg && <p className="login-note">{firstPwMsg}</p>}
            {me.hasPassword === false && (
              <>
                <h2 style={{ color: '#d4a5ff', fontSize: 20 }}>Add a password</h2>
                <p className="login-note">You sign in with Apple, so this account has no password. Add one to also sign in with your username, change your email address or turn off a sign-in step.</p>
                <form className="acct-form" onSubmit={addFirstPassword}>
                  <input className="acct-input" type="password" placeholder="New password (10 or more characters)" minLength={10} value={firstPw} onChange={(e) => setFirstPw(e.target.value)} autoComplete="new-password" required />
                  <button className="acct-btn" disabled={busy || firstPw.length < 10}>Add password</button>
                </form>
              </>
            )}
            <h2 style={{ color: '#d4a5ff', fontSize: 20 }}>Account settings</h2>
            <p className="login-note">Your password and the email check at sign-up always stay. Each step below is an extra check when you sign in. Turning one off asks for your password.</p>
            {setMsg && <p className="login-note">{setMsg}</p>}
            {[['email', 'Emailed code at sign-in'], ['totp', 'Authenticator code'], ['passkey', 'Passkey']].map(([key, label]) => (
              <div key={key} className="acct-row">
                <span>{label}<br /><small>{me.requirements?.[key] === false ? 'Off' : 'On'}</small></span>
                <button className="acct-link" disabled={busy || (me.requirements?.[key] === false ? false : !setPw)}
                  onClick={() => toggleReq(key, me.requirements?.[key] === false)}>
                  {me.requirements?.[key] === false ? 'Turn on' : 'Turn off'}
                </button>
              </div>
            ))}
            <input className="acct-input" type="password" placeholder="Your password (needed to turn a step off)" value={setPw} onChange={(e) => setSetPw(e.target.value)} autoComplete="current-password" />
            <h2 style={{ color: '#d4a5ff', fontSize: 20 }}>Change email address</h2>
            <p className="login-note">We will send a verification code to the new address. Your current email stays on the account until the new address is verified.</p>
            {emailChangeMsg && <p className="login-note">{emailChangeMsg}</p>}
            {!emailChangePending ? (
              <div className="acct-form">
                <input className="acct-input" type="email" placeholder="New email address" value={changeEmail} onChange={(e) => setChangeEmail(e.target.value)} autoComplete="email" required />
                <input className="acct-input" type="password" placeholder="Your current password" value={changeEmailPw} onChange={(e) => setChangeEmailPw(e.target.value)} autoComplete="current-password" required />
                <button className="acct-btn" disabled={busy || !changeEmail || !changeEmailPw} onClick={startEmailChange}>Send verification code</button>
              </div>
            ) : (
              <div className="acct-form">
                <input className="acct-input" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} placeholder="6-digit email verification code" value={changeEmailCode} onChange={(e) => setChangeEmailCode(e.target.value.replace(/\D/g, '').slice(0, 6))} autoComplete="one-time-code" />
                <button className="acct-btn" disabled={busy || changeEmailCode.length !== 6} onClick={finishEmailChange}>Verify and change email</button>
                <button className="acct-link" disabled={busy} onClick={() => { setEmailChangePending(false); setChangeEmailCode(''); setEmailChangeMsg(''); }}>Cancel</button>
              </div>
            )}
            <h2 style={{ color: '#d4a5ff', fontSize: 20 }}>Connected accounts</h2>
            {[['google', 'Google'], ['apple', 'Apple'], ['x', 'X'], ['tiktok', 'TikTok']].map(([id, name]) => {
              const c = connections.find((x) => x.provider === id);
              return (
                <div key={id} className="acct-row">
                  <span>{name}<br /><small>{c ? 'Connected' : 'Not connected'}</small></span>
                  <button className="acct-link" disabled={busy} onClick={() => (c ? disconnectProvider(id) : connectProvider(id))}>{c ? 'Disconnect' : 'Connect'}</button>
                </div>
              );
            })}
            <h2 style={{ color: '#d4a5ff', fontSize: 20 }}>Passkeys</h2>
            {passkeys.map((k) => (
              <div key={k.id} className="acct-row">
                <span>{k.name}<br /><small>Added {new Date(k.createdAt).toLocaleDateString()}</small></span>
                <button className="acct-link danger" disabled={busy} onClick={() => removePasskey(k.id)}>Remove</button>
              </div>
            ))}
            <div className="acct-form" style={{ marginTop: 14 }}>
              <input className="acct-input" placeholder="Name, for example iPad" maxLength={40} value={pkName} onChange={(e) => setPkName(e.target.value)} />
              <button className="acct-btn" disabled={busy} onClick={addPasskey}>Add another passkey</button>
              <a className="acct-btn" href="/hallie/chat" style={{ textDecoration: 'none', textAlign: 'center' }}>Go to Hallie chat</a>
              <button className="acct-link" disabled={busy} onClick={logout}>Log out</button>
            </div>
            {!me.deactivated && (
              <>
                <h2 style={{ color: '#d4a5ff', fontSize: 20 }}>Delete account</h2>
                <p className="login-note">Your account will be deactivated and you will be signed out. You have 30 days to change your mind by logging back in. After that it is deleted for good.</p>
                <div className="acct-form">
                  {me.hasPassword !== false && <input className="acct-input" type="password" placeholder="Your password" value={delPw} onChange={(e) => setDelPw(e.target.value)} autoComplete="current-password" />}
                  <button className="acct-btn" disabled={busy || (me.hasPassword !== false && !delPw)} onClick={deleteAccount}>Delete my account</button>
                </div>
              </>
            )}
          </>
        )}
        <div className="footer">
          <p><a href="/legal/policies/and/procedures/tjb/accounts" className="back-link">TJB ACCOUNTS</a></p>
          <p>© 2026 TJB Management Inc. All rights reserved.</p>
        </div>
      </main>
    </>
  );
}
