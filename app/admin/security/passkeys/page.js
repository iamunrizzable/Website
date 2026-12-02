'use client';

import { themedConfirm } from '@/lib/themedDialog';
import '../../login/page.css';

import { useCallback, useEffect, useState } from 'react';
import { startRegistration } from '@simplewebauthn/browser';

const note = { color: '#a5f3fc', fontSize: 14, lineHeight: 1.5, margin: '0 0 14px' };
const row = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '10px 0', borderTop: '1px solid rgba(168,85,247,0.25)', color: '#a5f3fc', fontSize: 14 };

export default function AdminPasskeys() {
  const [keys, setKeys] = useState([]);
  const [required, setRequired] = useState(true);
  const [name, setName] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/passkeys');
    if (!res.ok) return;
    const data = await res.json();
    setKeys(data.passkeys || []);
    setRequired(data.requiredAtLogin !== false);
  }, []);

  useEffect(() => { load().catch(() => {}); }, [load]);

  async function add() {
    setBusy(true);
    setMsg('');
    try {
      const start = await fetch('/api/admin/passkeys', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'options' }),
      }).then((r) => r.json());
      if (!start.options) throw new Error(start.error || 'Could not start.');
      const response = await startRegistration({ optionsJSON: start.options });
      const done = await fetch('/api/admin/passkeys', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'verify', token: start.token, response, name }),
      }).then((r) => r.json());
      if (!done.ok) throw new Error(done.error || 'Passkey was not added.');
      setName('');
      setMsg('Passkey added. It is now required at sign-in.');
      await load();
    } catch (err) {
      setMsg(err?.name === 'NotAllowedError' ? 'Cancelled.' : err.message || 'Passkey was not added.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(id) {
    if (!await themedConfirm('Remove this passkey?')) return;
    await fetch('/api/admin/passkeys', {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    await load();
  }

  return (
    <div className="login-container">
      <div className="login-box">
        <h1 className="login-title">Passkeys</h1>
        <p className="login-subtitle">Admin sign-in</p>
        <div className="login-card">
          <p style={note}>
            {keys.length
              ? (required
                ? 'Sign-in needs your password, then a code we email you, then your authenticator code, and last, a passkey.'
                : 'Passkeys exist but are switched off by ADMIN_PASSKEY_REQUIRED=false.')
              : 'No passkey yet, so that step is skipped. Sign-in still needs your password, an emailed code and your authenticator code. Add a passkey to require it as the last step.'}
          </p>
          {msg && <div className="login-error">{msg}</div>}
          {keys.map((k) => (
            <div key={k.id} style={row}>
              <span>{k.name}<br /><small>Added {new Date(k.createdAt).toLocaleDateString()}{k.lastUsedAt ? ` · used ${new Date(k.lastUsedAt).toLocaleDateString()}` : ''}</small></span>
              <button type="button" className="sign-in-btn" style={{ width: 'auto', padding: '6px 12px' }} onClick={() => remove(k.id)}>Remove</button>
            </div>
          ))}
          <div className="field-group" style={{ marginTop: 16 }}>
            <label className="field-label">Name for this passkey</label>
            <input className="field-input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="iPhone" />
          </div>
          <button type="button" className="sign-in-btn" disabled={busy} onClick={add}>{busy ? 'Waiting…' : 'Add a passkey'}</button>
          <p style={{ ...note, marginTop: 14 }}>
            Add at least two (for example iPhone and iPad). If every passkey is lost, set ADMIN_PASSKEY_REQUIRED=false in Vercel to sign in without one.
          </p>
        </div>
      </div>
    </div>
  );
}
