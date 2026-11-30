'use client';

import './page.css';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { startAuthentication, startRegistration } from '@simplewebauthn/browser';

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
            <form onSubmit={handleSubmit}>
              {error && (
                <div className="login-error">
                  {error}
                </div>
              )}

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
              {stage && stage.next === 'passkey' && (
                <div className="field-group">
                  <label className="field-label">Last step: use Face ID, Touch ID or your screen lock to unlock your passkey</label>
                </div>
              )}
              {stage && stage.next === 'enroll-passkey' && (
                <div className="field-group">
                  <label className="field-label">Last step: create your passkey. Your phone will ask for Face ID, Touch ID or your screen lock, and keep it safe in your Apple ID.</label>
                </div>
              )}
              {stage && (stage.next === 'email' || stage.next === 'totp') && (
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
                <button type="submit" className="sign-in-btn" disabled={loading}>
                  {loading ? 'Signing in…' : stage ? 'Continue' : 'Sign In'}
                </button>
              )}
            </form>
          </div>
        </div>
      </div>
    </>
  );
}
