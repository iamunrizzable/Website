// IPv4 and IPv6 CIDR-range utilities — no I/O. Used to check a visitor's IP
// against the cached Tor/VPN/datacenter lists in lib/reputation/ipLists.js.
// IPv6 ranges are stored with 32-char hex bounds (JSON can't hold BigInt)
// and flagged v6:true; IPv4 ranges stay plain numbers.

export function ipv4ToInt(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let n = 0;
  for (const part of parts) {
    const octet = Number(part);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) return null;
    n = (n << 8) | octet;
  }
  return n >>> 0;
}

export function ipv6ToBigInt(ip) {
  if (typeof ip !== 'string') return null;
  let s = ip.split('%')[0].toLowerCase();
  const mapped = s.match(/^(?:::ffff:|::)(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return null; // an IPv4-mapped address is handled as IPv4 by the caller
  const v4tail = s.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (v4tail) {
    const n = ipv4ToInt(v4tail[2]);
    if (n === null) return null;
    s = v4tail[1] + (n >>> 16).toString(16) + ':' + (n & 0xffff).toString(16);
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  let groups;
  if (halves.length === 2) {
    const fill = 8 - head.length - tail.length;
    if (fill < 1) return null;
    groups = [...head, ...Array(fill).fill('0'), ...tail];
  } else {
    groups = head;
  }
  if (groups.length !== 8) return null;
  let n = 0n;
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    n = (n << 16n) | BigInt(parseInt(g, 16));
  }
  return n;
}

// Reduces an IP string to what the lists can match: IPv4-mapped IPv6
// (::ffff:1.2.3.4) becomes plain IPv4.
function normalizeIp(ip) {
  if (typeof ip !== 'string') return ip;
  const m = ip.trim().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  return m ? m[1] : ip.trim();
}

function hex128(n) { return n.toString(16).padStart(32, '0'); }

// '203.0.113.0/24' -> { start, end } as uint32 (inclusive range).
// '2001:db8::/32' -> { v6: true, start, end } as 32-char hex strings.
export function parseCidr(cidr) {
  const [base, bitsStr] = cidr.trim().split('/');
  if (base.includes(':')) {
    const baseInt = ipv6ToBigInt(base);
    const bits = bitsStr !== undefined ? Number(bitsStr) : 128;
    if (baseInt === null || !Number.isInteger(bits) || bits < 0 || bits > 128) return null;
    const host = (1n << BigInt(128 - bits)) - 1n;
    const start = baseInt & ~host;
    return { v6: true, start: hex128(start), end: hex128(start | host) };
  }
  const baseInt = ipv4ToInt(base);
  const bits = bitsStr !== undefined ? Number(bitsStr) : 32;
  if (baseInt === null || !Number.isInteger(bits) || bits < 0 || bits > 32) return null;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  const start = (baseInt & mask) >>> 0;
  const end = (start | (~mask >>> 0)) >>> 0;
  return { start, end };
}

export function isIpInRanges(rawIp, ranges) {
  const ip = normalizeIp(rawIp);
  if (typeof ip !== 'string') return false;
  if (ip.includes(':')) {
    const t = ipv6ToBigInt(ip);
    if (t === null) return false;
    const th = hex128(t);
    for (const r of ranges) {
      if (r.v6 && th >= r.start && th <= r.end) return true;
    }
    return false;
  }
  const target = ipv4ToInt(ip);
  if (target === null) return false;
  for (const r of ranges) {
    if (!r.v6 && target >= r.start && target <= r.end) return true;
  }
  return false;
}
