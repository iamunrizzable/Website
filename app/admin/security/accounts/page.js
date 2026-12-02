'use client';

import { themedConfirm, themedPrompt } from '@/lib/themedDialog';
import '../../login/page.css';

import { useCallback, useEffect, useState } from 'react';

const row = { padding: '10px 0', borderTop: '1px solid rgba(168,85,247,0.25)', color: '#a5f3fc', fontSize: 14 };

export default function AdminHallieAccounts() {
  const [accounts, setAccounts] = useState([]);
  const [msg, setMsg] = useState('');
  const [openId, setOpenId] = useState(null);
  const [devs, setDevs] = useState({}); // accountId → device sessions

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/hallie-accounts');
    if (res.ok) setAccounts((await res.json()).accounts || []);
  }, []);
  useEffect(() => { load().catch(() => {}); }, [load]);

  async function act(id, action, username) {
    if (action === 'ban' && !await themedConfirm(`Ban ${username} and every device they signed in from?`)) return;
    const res = await fetch('/api/admin/hallie-accounts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, action }),
    });
    const d = await res.json().catch(() => ({}));
    setMsg(res.ok ? (action === 'ban' ? `Banned. ${d.devices ?? 0} device(s) banned too.` : 'Unbanned the account. Banned devices stay banned until lifted in Security.') : d.error || 'Failed.');
    await load();
  }

  async function edit(a, action) {
    setOpenId(null);
    let value;
    if (action === 'logout') {
      if (!await themedConfirm(`Sign ${a.username} out on every device?`)) return;
    } else if (action === 'delete') {
      if (!await themedConfirm(`Delete ${a.username} permanently? Their username and email are freed and they are signed out. This cannot be undone.`)) return;
    } else {
      value = await themedPrompt(action === 'username' ? `New username for ${a.username}` : `New email for ${a.username}`);
      if (!value) return;
    }
    const res = await fetch('/api/admin/hallie-accounts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: a.id, action, value }),
    });
    const d = await res.json().catch(() => ({}));
    setMsg(res.ok ? (action === 'delete' ? `Deleted ${a.username}.` : action === 'logout' ? `Signed ${a.username} out everywhere.` : `Changed the ${action} for ${a.username}.`) : d.error || 'Failed.');
    await load();
  }

  async function showDevices(a) {
    setOpenId(null);
    const res = await fetch('/api/admin/hallie-accounts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: a.id, action: 'devices' }),
    });
    const d = await res.json().catch(() => ({}));
    setDevs((m) => ({ ...m, [a.id]: res.ok ? { sessions: d.devices, seen: d.seen } : null }));
    if (!res.ok) setMsg(d.error || 'Failed.');
  }
  async function logOutDevice(a, deviceId) {
    const res = await fetch('/api/admin/hallie-accounts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: a.id, action: 'logout-device', deviceId }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) { setDevs((m) => ({ ...m, [a.id]: { sessions: d.devices, seen: d.seen } })); setMsg('Signed that device out.'); } else setMsg(d.error || 'Failed.');
  }

  async function reset(a, target) {
    setOpenId(null);
    let newPassword;
    if (target === 'password') {
      newPassword = await themedPrompt(`New password for ${a.username} (12+ characters). They are signed out everywhere.`, { password: true });
      if (!newPassword) return;
    } else if (!await themedConfirm(`Reset the ${target} for ${a.username}? They are signed out everywhere and set it up again at their next sign-in.`)) return;
    const res = await fetch('/api/admin/hallie-accounts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: a.id, action: 'reset', target, newPassword }),
    });
    const d = await res.json().catch(() => ({}));
    setMsg(res.ok ? `Reset the ${target} for ${a.username}.` : d.error || 'Failed.');
    await load();
  }

  return (
    <div className="login-container">
      <div className="login-box" style={{ maxWidth: 640 }}>
        <h1 className="login-title">TJB Accounts</h1>
        <p className="login-subtitle">{accounts.length} verified</p>
        <div className="login-card">
          {msg && <div className="login-error">{msg}</div>}
          {!accounts.length && <p style={{ color: '#a5f3fc' }}>No accounts yet.</p>}
          {accounts.map((a) => (
            <div key={a.id} style={row}>
              <strong>{a.username}</strong> · {a.email}<br />
              <small>Created {new Date(a.createdAt).toLocaleDateString()} · {a.devices} device(s){a.bannedAt ? ` · BANNED ${new Date(a.bannedAt).toLocaleDateString()}${a.banReason ? ` (${a.banReason})` : ''}` : ''}</small><br />
              <button type="button" className="sign-in-btn" style={{ width: 'auto', padding: '6px 12px', marginTop: 6 }}
                onClick={() => setOpenId(openId === a.id ? null : a.id)}>Options ▾</button>
              {devs[a.id] && (
                <div style={{ marginTop: 8 }}>
                  <small><strong>All devices ({devs[a.id].seen?.length ?? 0})</strong></small>
                  {!devs[a.id].seen?.length && <div><small>No devices recorded yet.</small></div>}
                  {(devs[a.id].seen ?? []).map((dv) => (
                    <div key={dv.id} style={{ marginTop: 4 }}>
                      <small>{dv.label ?? `Device ${dv.id}`} · {dv.signedIn ? 'signed in now' : 'not signed in'}{dv.last ? ` · last ${new Date(dv.last).toLocaleString()}` : ''}</small>
                    </div>
                  ))}
                  <div style={{ marginTop: 8 }}><small><strong>Signed-in sessions ({devs[a.id].sessions?.length ?? 0})</strong></small></div>
                  {!devs[a.id].sessions?.length && <div><small>No device sign-ins recorded yet. They appear after the account's next sign-in.</small></div>}
                  {(devs[a.id].sessions ?? []).map((dv) => (
                    <div key={dv.id} style={{ marginTop: 4 }}>
                      <small>{dv.label} · {new Date(dv.at).toLocaleString()}</small>{' '}
                      <button type="button" className="sign-in-btn" style={{ width: 'auto', padding: '3px 10px' }} onClick={() => logOutDevice(a, dv.id)}>Log out</button>
                    </div>
                  ))}
                </div>
              )}
              {openId === a.id && (
                <div style={{ marginTop: 6 }}>
                  {[
                    [a.bannedAt ? 'Unban' : 'Ban', () => { setOpenId(null); act(a.id, a.bannedAt ? 'unban' : 'ban', a.username); }],
                    ['Signed-in devices', () => showDevices(a)],
                    ['Log out everywhere', () => edit(a, 'logout')],
                    ['Change username', () => edit(a, 'username')],
                    ['Change email', () => edit(a, 'email')],
                    ['Reset password', () => reset(a, 'password')],
                    ['Reset authenticator', () => reset(a, 'authenticator')],
                    ['Reset passkey', () => reset(a, 'passkey')],
                    ['Delete account', () => edit(a, 'delete')],
                  ].map(([label, fn]) => (
                    <button key={label} type="button" className="sign-in-btn" style={{ width: '100%', padding: '8px 12px', marginTop: 6, textAlign: 'left' }} onClick={fn}>{label}</button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
