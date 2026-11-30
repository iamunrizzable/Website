'use client';

import './page.css';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { startAuthentication } from '@simplewebauthn/browser';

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

  async function handleSubmit(e) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, code }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.passkeyRequired) {
        // Password and code were right; one more step: the passkey.
        let assertion;
        try {
          assertion = await startAuthentication({ optionsJSON: data.options });
        } catch {
          setError('Passkey was cancelled or not available. Sign in again to retry.');
          return;
        }
        const second = await fetch('/api/admin/login/passkey', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: data.token, response: assertion }),
        });
        if (!second.ok) {
          const d2 = await second.json().catch(() => ({}));
          setError(d2.error || 'Passkey check failed');
          return;
        }
        goNext();
      } else if (res.ok) {
        goNext();
      } else {
        setError(data.error || 'Invalid credentials');
      }
      return;
    } catch {
      setError('Something went wrong. Try again.');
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

              <div className="field-group">
                <label className="field-label">Username</label>
                <input
                  type="text"
                  value={username}
                  onChange={e => setUsername(e.target.value)}
                  autoComplete="username"
                  required
                  className="field-input"
                />
              </div>

              <div className="field-group">
                <label className="field-label">Password</label>
                <input
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                  className="field-input"
                />
              </div>

              <div className="field-group field-group-password">
                <label className="field-label">Authenticator code</label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  value={code}
                  onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  autoComplete="one-time-code"
                  placeholder="6-digit code"
                  required
                  className="field-input"
                />
              </div>

              <button
                type="submit"
                className="sign-in-btn"
                disabled={loading}
              >
                {loading ? 'Signing in…' : 'Sign In'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </>
  );
}
