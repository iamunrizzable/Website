'use client';

import '../page.css';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import QRCode from 'qrcode';

export default function AdminLogin() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  function goNext() {
    // ?next= lets Hallie's chat send the admin back to the page they
    // were on. Same-site paths only (no //host, no scheme).
    const next = new URLSearchParams(window.location.search).get('next');
    router.push(next && /^\/(?!\/)[\w\-./]*$/.test(next) && !next.startsWith('/admin/login') ? next : '/admin');
  }

  const [stage, setStage] = useState(null); // { next, stageToken, options, token }
  const [totpQr, setTotpQr] = useState('');
  const [resetMode, setResetMode] = useState(false);
  const [resetTarget, setResetTarget] = useState('password');
  const [resetProofs, setResetProofs] = useState({ password: '', email: '', totp: '', passkey: null });
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetMessage, setResetMessage] = useState('');
  const [resetMethods, setResetMethods] = useState(null);
  const [resetStep, setResetStep] = useState('target');
  const [resetNewEmail, setResetNewEmail] = useState('');
  const [resetEmailCode, setResetEmailCode] = useState('');

  async function post(payload) {
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Invalid credentials');
    return data;
  }

  async function advance(data) {
    if (data.complete) { goNext(); return; }
    setStage(data);
    setCode('');
    setTotpQr(data.next === 'enroll-totp' && data.uri ? await QRCode.toDataURL(data.uri, { margin: 1, width: 220 }) : '');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      if (!stage) {
        await advance(await post({ username, password }));
        setPassword('');
      } else {
        await advance(await post({ stageToken: stage.stageToken, stage: stage.next, code }));
      }
    } catch (err) {
      setError(err.message || 'Something went wrong. Try again.');
    } finally {
      setLoading(false);
    }
  }

  async function resetPost(payload) {
    const res = await fetch('/api/admin/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Recovery failed.');
    return data;
  }

  // Reset: one page per item, the same path TJB accounts use. Proofs are
  // collected page by page and checked together by the server at the end.
  async function openReset() {
    setResetMode(true); setResetStep('target'); setResetMethods(null); setError(''); setResetMessage('');
    setResetProofs({ password: '', email: '', totp: '', passkey: null }); setResetNewPassword(''); setResetNewEmail(''); setResetEmailCode('');
    try {
      const data = await resetPost({ action: 'reset-options' });
      setResetMethods(data.methods);
    } catch (err) { setError(err.message); }
  }

  const resetSteps = () => {
    const m = resetMethods || {};
    return ['target',
      ...(resetTarget !== 'password' && m.password ? ['password'] : []),
      ...(resetTarget !== 'email' && m.email ? ['email-code'] : []),
      ...(resetTarget !== 'authenticator' && m.authenticator ? ['authenticator'] : []),
      ...(resetTarget === 'password' ? ['new-password'] : []),
      ...(resetTarget === 'email' ? ['new-email'] : []),
      'confirm'];
  };
  const needsPasskey = resetTarget !== 'passkey' && !!resetMethods?.passkey;

  function resetBack() {
    setError(''); setResetMessage('');
    const steps = resetSteps();
    const i = steps.indexOf(resetStep);
    if (i <= 0 || resetStep === 'new-email-code') { setResetMode(false); return; }
    setResetStep(steps[i - 1]);
  }

  async function sendResetCode() {
    setLoading(true); setError(''); setResetMessage('');
    try {
      await resetPost({ action: 'reset-start' });
      setResetMessage('A recovery code was sent to the admin email address.');
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }

  async function resetNext(e) {
    e.preventDefault(); setError(''); setResetMessage('');
    if (resetStep === 'new-email-code') {
      setLoading(true);
      try {
        await resetPost({ action: 'reset-email-finish', code: resetEmailCode });
        setResetStep('done');
        setResetMessage('Admin email changed. Sign in again.');
      } catch (err) { setError(err.message); }
      finally { setLoading(false); }
      return;
    }
    if (resetStep !== 'confirm') {
      const steps = resetSteps();
      setResetStep(steps[steps.indexOf(resetStep) + 1]);
      return;
    }
    setLoading(true);
    try {
      const proofs = { ...resetProofs };
      if (needsPasskey) {
        const start = await resetPost({ action: 'reset-passkey-options' });
        if (!start.options) throw new Error('No admin passkey is registered.');
        proofs.passkey = { token: start.token, response: await startAuthentication({ optionsJSON: start.options }) };
      }
      const result = await resetPost({ action: 'reset-finish', target: resetTarget, proofs, newPassword: resetNewPassword, newEmail: resetNewEmail });
      setResetProofs({ password: '', email: '', totp: '', passkey: null });
      setResetNewPassword('');
      if (result.emailChangePending) {
        setResetStep('new-email-code');
        setResetMessage('A verification code was sent to the new email address.');
        return;
      }
      setResetStep('done');
      setResetMessage(`Admin ${resetTarget} reset. Sign in again; anything you reset will be set up again if needed.`);
    } catch (err) {
      setError(err?.name === 'NotAllowedError' ? 'Passkey was cancelled.' : err.message);
    } finally { setLoading(false); }
  }

  // Each screen has its own address. Progress lives in this page, so opening
  // one of these addresses directly starts from the sign-in page.
  const path = resetMode ? `/reset/${resetStep}` : stage ? `/sign-in/${stage.next}` : '';
  useEffect(() => {
    const url = `/admin/login${path}`;
    if (window.location.pathname !== url) window.history.replaceState(null, '', url + window.location.search);
  }, [path]);

  async function handleEnroll() {
    setLoading(true);
    setError('');
    try {
      const start = await post({ stageToken: stage.stageToken, stage: 'enroll-passkey', phase: 'options' });
      const response = await startRegistration({ optionsJSON: start.options });
      await advance(await post({ stageToken: stage.stageToken, stage: 'enroll-passkey', phase: 'verify', token: start.token, response, name: 'Admin passkey' }));
    } catch (err) {
      setError(err?.name === 'NotAllowedError' ? 'Passkey was cancelled.' : err.message || 'Passkey was not added');
    } finally {
      setLoading(false);
    }
  }

  async function handlePasskey() {
    setLoading(true);
    setError('');
    try {
      const response = await startAuthentication({ optionsJSON: stage.options });
      await advance(await post({ stageToken: stage.stageToken, stage: 'passkey', token: stage.token, response }));
    } catch (err) {
      setError(err?.name === 'NotAllowedError' ? 'Passkey was cancelled.' : err.message || 'Passkey check failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <>

      <div className="login-container">
        <div className="login-box">
          <h1 className="login-title">
            TJB Management
          </h1>
          <p className="login-subtitle">
            Admin Dashboard
          </p>

          <div className="login-card">
            {resetMode ? (
              <form onSubmit={resetNext} key={resetStep}>
                {error && <div className="login-error">{error}</div>}
                {resetMessage && <p style={{ color: '#a5f3fc', fontSize: 13 }}>{resetMessage}</p>}
                {resetStep === 'target' && <div className="field-group">
                  <label className="field-label">What do you need to reset?</label>
                  <select className="field-input" value={resetTarget} onChange={(e) => setResetTarget(e.target.value)}>
                    {(!resetMethods || resetMethods.password) && <option value="password">Admin password</option>}
                    {(!resetMethods || resetMethods.authenticator) && <option value="authenticator">Authenticator app</option>}
                    {(!resetMethods || resetMethods.passkey) && <option value="passkey">Passkey</option>}
                    <option value="email">Admin email address</option>
                  </select>
                </div>}
                {resetStep === 'password' && <div className="field-group">
                  <label className="field-label">Current admin password</label>
                  <input className="field-input" type="password" value={resetProofs.password} onChange={(e) => setResetProofs((p) => ({ ...p, password: e.target.value }))} autoComplete="current-password" required />
                </div>}
                {resetStep === 'email-code' && <div className="field-group">
                  <label className="field-label">Emailed recovery code</label>
                  <input className="field-input" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={resetProofs.email} onChange={(e) => setResetProofs((p) => ({ ...p, email: e.target.value.replace(/\D/g, '').slice(0, 6) }))} autoComplete="one-time-code" required />
                  <button type="button" className="sign-in-btn" style={{ marginTop: 8 }} disabled={loading} onClick={sendResetCode}>Email me a code</button>
                </div>}
                {resetStep === 'authenticator' && <div className="field-group">
                  <label className="field-label">Authenticator code</label>
                  <input className="field-input" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={resetProofs.totp} onChange={(e) => setResetProofs((p) => ({ ...p, totp: e.target.value.replace(/\D/g, '').slice(0, 6) }))} required />
                </div>}
                {resetStep === 'new-password' && <div className="field-group">
                  <label className="field-label">New admin password (10+ characters)</label>
                  <input className="field-input" type="password" minLength={10} maxLength={128} value={resetNewPassword} onChange={(e) => setResetNewPassword(e.target.value)} autoComplete="new-password" required />
                </div>}
                {resetStep === 'new-email' && <div className="field-group">
                  <label className="field-label">New admin email address</label>
                  <input className="field-input" type="email" value={resetNewEmail} onChange={(e) => setResetNewEmail(e.target.value)} autoComplete="email" required />
                </div>}
                {resetStep === 'new-email-code' && <div className="field-group">
                  <label className="field-label">Code sent to your new email</label>
                  <input className="field-input" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={resetEmailCode} onChange={(e) => setResetEmailCode(e.target.value.replace(/\D/g, ''))} autoComplete="one-time-code" required />
                </div>}
                {resetStep === 'confirm' && <div className="field-group"><label className="field-label">{needsPasskey ? 'Last step: use Face ID, Touch ID or your screen lock to unlock your passkey' : 'Last step: confirm the reset'}</label></div>}
                {resetStep !== 'done' && <button type="submit" className="sign-in-btn" disabled={loading || !resetMethods}>{loading ? 'Verifying…' : resetStep === 'confirm' ? (needsPasskey ? 'Use passkey and reset' : 'Reset') : 'Continue'}</button>}
                <button type="button" className="sign-in-btn" style={{ marginTop: 8 }} disabled={loading} onClick={resetStep === 'done' ? () => { setResetMode(false); setResetMessage(''); } : resetBack}>{resetStep === 'target' || resetStep === 'done' || resetStep === 'new-email-code' ? 'Back to sign in' : 'Back'}</button>
              </form>
            ) : (
              <form onSubmit={handleSubmit}>
                {error && <div className="login-error">{error}</div>}
                {!stage && (
                  <>
                    <div className="field-group">
                      <label className="field-label">Username</label>
                      <input type="text" value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" required className="field-input" />
                    </div>
                    <div className="field-group">
                      <label className="field-label">Password</label>
                      <input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required className="field-input" />
                    </div>
                  </>
                )}
                {stage && stage.next === 'passkey' && <div className="field-group"><label className="field-label">Last step: use Face ID, Touch ID or your screen lock to unlock your passkey</label></div>}
                {stage && stage.next === 'enroll-passkey' && <div className="field-group"><label className="field-label">Create your passkey. Your phone will ask for Face ID, Touch ID or your screen lock.</label></div>}
                {stage && stage.next === 'enroll-totp' && (
                  <div className="field-group">
                    <label className="field-label">Scan this QR code with your authenticator app, then enter its 6-digit code</label>
                    {totpQr && <img src={totpQr} alt="Admin authenticator QR code" width="220" height="220" style={{ display: 'block', margin: '12px auto', borderRadius: 8 }} />}
                    <p style={{ color: '#a5f3fc', fontSize: 12, wordBreak: 'break-all' }}>Manual key: {stage.secret}</p>
                  </div>
                )}
                {stage && (stage.next === 'email' || stage.next === 'totp' || stage.next === 'enroll-totp') && (
                  <div className="field-group field-group-password">
                    <label className="field-label">{stage.next === 'email' ? 'Code we emailed you' : 'Authenticator code'}</label>
                    <input type="text" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={code}
                      onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      autoComplete="one-time-code" placeholder="6-digit code" required className="field-input" />
                  </div>
                )}
                {stage && (stage.next === 'passkey' || stage.next === 'enroll-passkey') ? (
                  <button type="button" className="sign-in-btn" disabled={loading} onClick={stage.next === 'passkey' ? handlePasskey : handleEnroll}>
                    {loading ? 'Waiting…' : stage.next === 'passkey' ? 'Use passkey' : 'Create passkey'}
                  </button>
                ) : (
                  <button type="submit" className="sign-in-btn" disabled={loading}>{loading ? 'Signing in…' : stage ? 'Continue' : 'Sign In'}</button>
                )}
                {!stage && <button type="button" className="sign-in-btn" style={{ marginTop: 8 }} onClick={openReset}>Reset admin account</button>}
              </form>
            )}
          </div>
        </div>
      </div>
    </>
  );
}