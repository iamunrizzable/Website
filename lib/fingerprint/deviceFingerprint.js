// A one-way hash of general browser/device characteristics, computed entirely
// in the visitor's browser with our own code (no third party). It is NEVER
// used as the device ID and never blocks anyone: lib/tokens.js only uses it,
// together with the visitor's network address, to flag a new stored ID as a
// "possible same device" for the admin to review. Only the hash leaves the
// browser, never the raw traits. Browsers (iOS Safari especially) make many
// devices look identical on purpose, so a match is a hint, not proof.
// Disclosed in app/legal/privacy/policy/page.js: keep that page in sync.

function canvasTrait() {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 200;
    canvas.height = 40;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.textBaseline = 'top';
    ctx.font = '16px Arial';
    ctx.fillStyle = '#f60';
    ctx.fillRect(10, 5, 80, 20);
    ctx.fillStyle = '#069';
    ctx.fillText('TJB device check 1.0', 4, 8);
    return canvas.toDataURL();
  } catch {
    return null;
  }
}

async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Resolves to a 32-character hex string, or null if it cannot be computed.
export async function collectDeviceFingerprint() {
  try {
    const nav = navigator;
    const traits = [
      screen.width, screen.height, screen.colorDepth, window.devicePixelRatio,
      Intl.DateTimeFormat().resolvedOptions().timeZone,
      (nav.languages ?? [nav.language]).join(','),
      nav.platform, nav.hardwareConcurrency, nav.deviceMemory, nav.maxTouchPoints,
      canvasTrait(),
    ];
    return (await sha256Hex(JSON.stringify(traits))).slice(0, 32);
  } catch {
    return null;
  }
}
