import { getRedis } from '../tokens.js';
import { parseCidr } from './cidrMatch.js';
import { pack, unpack, toSets, ipInSets } from './packRanges.js';

// Free, public, no-API-key IP reputation feeds — refreshed hourly by
// app/api/cron/sync-reputation/route.js, never fetched inline on a request
// (an inline fetch here would add latency to every near-miss/block, and
// risk this becoming a new fail point for the site-wide gate).
//
// Tor: official Tor Project bulk exit list. They explicitly allow
// unauthenticated, unrate-limited access and ask for hourly refresh — we
// refresh DAILY instead (see app/api/cron/sync-reputation/route.js), not
// because hourly wouldn't be better, but because this project is on
// Vercel's Hobby plan, which caps cron jobs at once per day (an hourly
// schedule fails deployment outright). Worth revisiting if this project
// ever moves to Pro.
const TOR_EXIT_LIST_URL = 'https://check.torproject.org/torbulkexitlist';

// VPN/datacenter: X4BNet/lists_vpn — free, open-source, auto-rebuilt from
// ASN data by GitHub Actions. `vpn` is VPN providers only; `datacenter`
// additionally covers general hosting/cloud ranges (broader, noisier).
const VPN_LIST_URL = [
  'https://raw.githubusercontent.com/X4BNet/lists_vpn/main/output/vpn/ipv4.txt',
  'https://raw.githubusercontent.com/X4BNet/lists_vpn/main/output/vpn/ipv6.txt',
];
const DATACENTER_LIST_URL = [
  'https://raw.githubusercontent.com/X4BNet/lists_vpn/main/output/datacenter/ipv4.txt',
  'https://raw.githubusercontent.com/X4BNet/lists_vpn/main/output/datacenter/ipv6.txt',
];

// Apple's own published list of iCloud Private Relay egress ranges —
// CSV, one row per range: IP prefix (CIDR) first, then country/region/
// city/internal-id columns we don't need. Checked ahead of the VPN/
// datacenter lists in lib/tokens.js so a visitor using Private Relay
// (a legitimate iCloud+ feature, not an abuse signal) never gets
// auto-banned just because its egress ranges also appear in third-party
// VPN/datacenter feeds like X4BNet's.
const PRIVATE_RELAY_LIST_URL = 'https://mask-api.icloud.com/egress-ip-ranges.csv';

const TOR_KEY = 'reputation:tor_exit_nodes';
const VPN_KEY = 'reputation:vpn_ranges';
const DATACENTER_KEY = 'reputation:datacenter_ranges';
const PRIVATE_RELAY_KEY = 'reputation:private_relay_ranges';
// A bit more than the daily refresh cadence, so a single missed cron run
// degrades to "unknown" rather than serving indefinitely stale data.
const CACHE_TTL_SECONDS = 26 * 60 * 60;
const FETCH_TIMEOUT_MS = 15000;

const mem = { torNodes: null, vpnRanges: null, datacenterRanges: null, privateRelayRanges: null };

// Parsed lists are kept per server instance for a few minutes, so a request
// does not pull the whole list out of Redis each time.
const SETS_TTL_MS = 10 * 60 * 1000;
const setsCache = new Map();
async function loadSets(redisKey, memField) {
  const hit = setsCache.get(redisKey);
  if (hit && Date.now() - hit.at < SETS_TTL_MS) return hit.sets;
  const redis = getRedis();
  let sets;
  if (redis) {
    const raw = await redis.get(redisKey);
    sets = raw ? unpack(raw) : { v4: [], v6: [] };
  } else {
    sets = toSets(mem[memField] ?? []);
  }
  setsCache.set(redisKey, { at: Date.now(), sets });
  return sets;
}

async function fetchLines(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`fetch ${url} failed: ${res.status}`);
  const text = await res.text();
  return text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}

export async function refreshTorList() {
  const ips = await fetchLines(TOR_EXIT_LIST_URL);
  const redis = getRedis();
  if (redis) {
    await redis.del(TOR_KEY);
    if (ips.length) await redis.sadd(TOR_KEY, ...ips);
    await redis.expire(TOR_KEY, CACHE_TTL_SECONDS);
  } else {
    mem.torNodes = new Set(ips);
  }
  return ips.length;
}

async function refreshRangeList(urls, redisKey, memField) {
  const lines = (await Promise.all([].concat(urls).map(fetchLines))).flat();
  const ranges = lines.map(parseCidr).filter(Boolean);
  const redis = getRedis();
  if (redis) {
    await redis.set(redisKey, pack(ranges), { ex: CACHE_TTL_SECONDS });
    setsCache.delete(redisKey);
  } else {
    mem[memField] = ranges;
  }
  return ranges.length;
}

export async function refreshVpnLists() {
  const [vpnCount, datacenterCount] = await Promise.all([
    refreshRangeList(VPN_LIST_URL, VPN_KEY, 'vpnRanges'),
    refreshRangeList(DATACENTER_LIST_URL, DATACENTER_KEY, 'datacenterRanges'),
  ]);
  return { vpnCount, datacenterCount };
}

export async function refreshPrivateRelayList() {
  const lines = await fetchLines(PRIVATE_RELAY_LIST_URL);
  // Each row is "cidr,country,region,city,id" — only the CIDR (first
  // field) matters here. Any row whose first field isn't a valid CIDR
  // (e.g. an unexpected header row) is silently dropped by the .filter,
  // not treated as a fetch failure.
  const ranges = lines.map((line) => parseCidr(line.split(',')[0])).filter(Boolean);
  const redis = getRedis();
  if (redis) {
    await redis.set(PRIVATE_RELAY_KEY, pack(ranges), { ex: CACHE_TTL_SECONDS });
    setsCache.delete(PRIVATE_RELAY_KEY);
  } else {
    mem.privateRelayRanges = ranges;
  }
  return ranges.length;
}

export async function isPrivateRelayIp(ip) {
  if (!ip) return false;
  try {
    return ipInSets(ip, await loadSets(PRIVATE_RELAY_KEY, 'privateRelayRanges'));
  } catch {
    return false;
  }
}

export async function isTorExitNode(ip) {
  if (!ip) return false;
  try {
    const redis = getRedis();
    if (redis) return (await redis.sismember(TOR_KEY, ip)) === 1;
    return mem.torNodes?.has(ip) ?? false;
  } catch {
    return false;
  }
}

export async function checkVpnReputation(ip) {
  if (!ip) return { vpn: false, datacenter: false };
  try {
    const [vpnSets, dcSets] = await Promise.all([loadSets(VPN_KEY, 'vpnRanges'), loadSets(DATACENTER_KEY, 'datacenterRanges')]);
    return {
      vpn: ipInSets(ip, vpnSets),
      datacenter: ipInSets(ip, dcSets),
    };
  } catch {
    return { vpn: false, datacenter: false };
  }
}
