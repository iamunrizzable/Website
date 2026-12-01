import zlib from 'zlib';
import { ipv4ToInt, ipv6ToBigInt } from './cidrMatch.js';

// Compact storage for the big IP range lists. Ranges are sorted and merged
// (overlapping or touching ones become one), then stored gzipped. The old
// format was one JSON object per range, which for Apple's Private Relay list
// alone took 24 MB of a 30 MB database.

const hexToBig = (h) => BigInt(`0x${h}`);

// ranges: [{ start, end }] (v4 numbers) and [{ v6:true, start, end }] (hex).
export function toSets(ranges) {
  const v4 = [];
  const v6 = [];
  for (const r of ranges) {
    if (r.v6) v6.push([r.start, r.end]); else v4.push([r.start, r.end]);
  }
  v4.sort((a, b) => a[0] - b[0]);
  v6.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const m4 = [];
  for (const r of v4) {
    const last = m4[m4.length - 1];
    if (last && r[0] <= last[1] + 1) { if (r[1] > last[1]) last[1] = r[1]; } else m4.push([r[0], r[1]]);
  }
  const m6 = [];
  for (const r of v6) {
    const last = m6[m6.length - 1];
    if (last && hexToBig(r[0]) <= hexToBig(last[1]) + 1n) { if (r[1] > last[1]) last[1] = r[1]; } else m6.push([r[0], r[1]]);
  }
  return { v4: m4, v6: m6 };
}

export function pack(ranges) {
  const { v4, v6 } = toSets(ranges);
  // v6 start/end share long prefixes, so they compress well once joined.
  const body = JSON.stringify({ v4, v6: v6.map(([s, e]) => `${s}${e}`) });
  return `z1:${zlib.gzipSync(Buffer.from(body), { level: 9 }).toString('base64')}`;
}

// Accepts the packed text, or the old JSON array of range objects.
export function unpack(raw) {
  const text = typeof raw === 'string' ? raw : JSON.stringify(raw);
  if (text.startsWith('z1:')) {
    const body = JSON.parse(zlib.gunzipSync(Buffer.from(text.slice(3), 'base64')).toString());
    return { v4: body.v4, v6: body.v6.map((x) => [x.slice(0, 32), x.slice(32)]) };
  }
  const parsed = JSON.parse(text);
  return toSets(Array.isArray(parsed) ? parsed : []);
}

function search(list, value, cmp) {
  let lo = 0;
  let hi = list.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [s, e] = list[mid];
    if (cmp(value, s) < 0) hi = mid - 1;
    else if (cmp(value, e) > 0) lo = mid + 1;
    else return true;
  }
  return false;
}

export function ipInSets(rawIp, sets) {
  if (typeof rawIp !== 'string' || !sets) return false;
  let ip = rawIp.trim();
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) ip = mapped[1];
  if (ip.includes(':')) {
    const n = ipv6ToBigInt(ip);
    if (n === null) return false;
    return search(sets.v6, n.toString(16).padStart(32, '0'), (a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }
  const n = ipv4ToInt(ip);
  return n === null ? false : search(sets.v4, n, (a, b) => a - b);
}
