import { createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import { SESSION_COOKIE, connectionSubject } from '@/lib/hallie-identity';
import { isAdminSessionValid } from '@/lib/auth';
import { countHit, getRedis } from '@/lib/tokens';

// Hallie's internet, which costs nothing: Wikipedia, and GDELT's index of worldwide
// news. Answers are reused for everyone. Pages are opened by the phone itself
// (ios/Hallie/PageReader.swift), so this server never fetches an address it was given.
const WIKIPEDIA = process.env.WIKIPEDIA_API_URL ?? 'https://en.wikipedia.org/w/api.php';
const GDELT = process.env.GDELT_API_URL ?? 'https://api.gdeltproject.org/api/v2/doc/doc';
const AGENT = 'Hallie/1.0 (https://tjbmanagementinc.com)';
const DAILY = 100; // lookups per TJB account; the admin has no limit
const REUSE = { news: 1800, wiki: 86400 };

const TODAY_USED = { error: 'This account has used all its internet lookups for today.' };
const DOWN = { error: 'Internet search is unavailable right now.' };

async function overDaily() {
  const jar = await cookies();
  if (await isAdminSessionValid(jar)) return false;
  const id = await connectionSubject(jar.get(SESSION_COOKIE)?.value, 'account').catch(() => null);
  return (await countHit(`web:any:${id ?? 'none'}`, 86400)) > DAILY;
}

// Only answers are kept, under a hash: never who asked.
async function reuse(kind, what, make) {
  const redis = getRedis();
  const key = `web:${kind}:${createHash('sha256').update(what.toLowerCase().replace(/\s+/g, ' ').trim()).digest('hex')}`;
  try {
    const hit = await redis?.get(key);
    if (hit) return typeof hit === 'string' ? JSON.parse(hit) : hit;
  } catch { /* look it up again */ }
  const made = await make();
  if (made && !made.error) {
    try { await redis?.set(key, JSON.stringify(made), { ex: REUSE[kind] }); } catch { /* not kept */ }
  }
  return made;
}

async function getJson(url, options = {}) {
  try {
    const r = await fetch(url, { ...options, headers: { 'user-agent': AGENT, ...options.headers }, signal: AbortSignal.timeout(12_000), cache: 'no-store' });
    if (!r.ok) throw new Error(String(r.status));
    return await r.json();
  } catch (err) {
    // The address holds the question, so only the host is logged.
    console.error(`[web] ${new URL(url).hostname} failed: ${err.message.slice(0, 60)}`);
    return null;
  }
}

const query = (base, params) => `${base}?${new URLSearchParams(params)}`;

const wiki = (q) => reuse('wiki', q, async () => {
  const data = await getJson(query(WIKIPEDIA, {
    action: 'query', format: 'json', generator: 'search', gsrsearch: q.slice(0, 290), gsrlimit: '5',
    prop: 'extracts|info', exintro: '1', explaintext: '1', exlimit: '5', inprop: 'url',
  }));
  if (!data) return DOWN;
  const pages = Object.values(data.query?.pages ?? {}).sort((a, b) => a.index - b.index);
  return { results: pages.map((p) => ({ title: p.title, url: p.fullurl, text: String(p.extract ?? '').slice(0, 700) })).filter((r) => publicUrl(r.url)) };
});

const news = (q) => reuse('news', q, async () => {
  // GDELT answers one request every five seconds.
  if ((await countHit('web:gdelt', 5)) > 1) return DOWN;
  const words = q.replace(/[^\p{L}\p{N}\s-]/gu, ' ').split(/\s+/).filter((w) => w.length > 2 && !/^(the|and|for|with|what|who|when|news|latest|today|about|new|are|was|did|has)$/i.test(w)).slice(0, 6);
  if (!words.length) return { results: [] };
  const data = await getJson(query(GDELT, { query: words.join(' '), mode: 'ArtList', format: 'json', maxrecords: '10', timespan: '2w', sort: 'HybridRel' }));
  if (!data) return DOWN;
  const seen = new Set();
  return {
    results: (data.articles ?? []).filter((a) => publicUrl(a.url) && !seen.has(a.title) && seen.add(a.title)).slice(0, 8)
      .map((a) => ({ title: String(a.title ?? '').slice(0, 200), url: a.url, published: String(a.seendate ?? '').slice(0, 8), text: `${a.domain ?? ''} ${a.language ?? ''}`.trim() })),
  };
});

// where: 'news', 'encyclopedia' or 'web' (both together).
export async function searchWeb(q, where = 'web') {
  if (await overDaily()) return TODAY_USED;
  if (where !== 'news' && where !== 'encyclopedia') {
    const [a, b] = await Promise.all([wiki(q), news(q)]);
    const results = [...(a.results ?? []).slice(0, 4), ...(b.results ?? []).slice(0, 5)];
    return results.length ? { results } : a.error && b.error ? DOWN : { results };
  }
  const order = where === 'news' ? [news, wiki] : [wiki, news];
  let answered = false;
  for (const look of order) {
    const found = await look(q);
    if (found.results?.length) return found;
    if (!found.error) answered = true;
  }
  return answered ? { results: [] } : DOWN;
}

function publicUrl(raw) {
  try {
    const u = new URL(String(raw));
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port) return null;
    if (!/\.[a-z]{2,}$/i.test(u.hostname) || /\.(local|internal|localhost|home|lan)$/i.test(u.hostname)) return null;
    return u.href;
  } catch {
    return null;
  }
}
