'use client';

import '../../login/page.css';

import { useEffect, useState } from 'react';

const mb = (n) => `${(n / 1048576).toFixed(2)} MB`;
const row = { padding: '8px 0', borderTop: '1px solid rgba(168,85,247,0.25)', color: '#a5f3fc', fontSize: 14 };

export default function AdminStorage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    fetch('/api/admin/storage-usage').then(async (r) => {
      const d = await r.json().catch(() => ({}));
      if (r.ok) setData(d); else setError(d.error || 'Failed.');
    }).catch(() => setError('Failed.'));
  }, []);
  return (
    <div className="login-container">
      <div className="login-box" style={{ maxWidth: 640 }}>
        <h1 className="login-title">Storage</h1>
        <div className="login-card">
          {error && <div className="login-error">{error}</div>}
          {!data && !error && <p style={{ color: '#a5f3fc' }}>Measuring…</p>}
          {data && (
            <>
              <p style={{ color: '#d4a5ff' }}>{mb(data.usedBytes)}{data.maxBytes ? ` of ${mb(data.maxBytes)}` : ''} used · {data.scanned} keys checked</p>
              {data.families.map((f) => (
                <div key={f.family} style={row}>
                  <strong>{f.family}</strong><br />
                  <small>{mb(f.bytes)} · {f.keys} key(s) · biggest {mb(f.biggest)}</small>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
