import { createHash } from 'node:crypto';
import { cookies } from 'next/headers';
import { SESSION_COOKIE, connectionSubject } from '@/lib/hallie-identity';
import { isAdminSessionValid } from '@/lib/auth';
import { countHit, getRedis } from '@/lib/tokens';

// Hallie's internet, built to cost nothing: Wikipedia and GDELT (worldwide news)
// are free and tried first when they fit, answers are reused for everyone, and
// Tavily covers the rest up to a hard monthly stop inside its free plan (1,000
// credits). This server never fetches an address a visitor or a page chose.
const TAVILY = process.env.TAVILY_API_URL ?? 'https://api.tavily.com';
const WIKIPEDIA = process.env.WIKIPEDIA_API_URL ?? 'https://en.wikipedia.org/w/api.php';
const GDELT = process.env.GDELT_API_URL ?? 'https://api.gdeltproject.org/api/v2/doc/doc';
const AGENT = 'Hallie/1.0 (https://tjbmanagementinc.com)';
const MAX_PAGE_CHARS = 8000;
// A search is 1 credit and opening a page a fifth of one: 750 + 1,000 / 5 = 950.
const MONTHLY = { search: 750, extract: 1000 };
// Per TJB account per day. The admin has neither limit, only the monthly one.
const DAILY = { paid: 10, any: 100 };
const REUSE = { news: 1800, wiki: 86400, web: 21600, page: 21600 };

const TODAY_USED = { error: 'This account has used all its internet lookups for today.' };
const DOWN = { error: 'Internet search is unavailable right now.' };

async function overDaily(kind) {
  const jar = await cookies();
  if (await isAdminSessionValid(jar)) return false;
  const id = await connectionSubject(jar.get(SESSION_COOKIE)?.value, 'account').catch(() => null);
  return (await countHit(`web:${kind}:${id ?? 'none'}`, 86400)) > DAILY[kind];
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

async function tavily(path, body) {
  if (!process.env.TAVILY_API_KEY) return DOWN;
  if (await overDaily('paid')) return TODAY_USED;
  const month = new Date().toISOString().slice(0, 7);
  if ((await countHit(`web:${path}:${month}`, 32 * 86400)) > MONTHLY[path]) return DOWN;
  return (await getJson(`${TAVILY}/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.TAVILY_API_KEY}` },
    body: JSON.stringify(body),
  })) ?? DOWN;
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

const wide = (q) => reuse('web', q, async () => {
  const data = await tavily('search', { query: q, search_depth: 'basic', max_results: 6 });
  if (data.error) return data;
  return {
    results: (data.results ?? []).map((r) => ({
      title: String(r.title ?? '').slice(0, 200),
      url: String(r.url ?? ''),
      ...(r.published_date ? { published: r.published_date } : {}),
      text: String(r.content ?? '').slice(0, 700),
    })).filter((r) => publicUrl(r.url)),
  };
});

// where: 'news', 'encyclopedia' or 'web'. Whatever comes up empty moves on to the next.
export async function searchWeb(q, where = 'web') {
  if (await overDaily('any')) return TODAY_USED;
  const order = where === 'news' ? [news, wide, wiki] : where === 'encyclopedia' ? [wiki, wide, news] : [wide, news, wiki];
  let problem = null;
  for (const look of order) {
    const found = await look(q);
    if (found.results?.length) return found;
    problem ??= found.error ? found : null;
  }
  return problem ?? { results: [] };
}

export function publicUrl(raw) {
  try {
    const u = new URL(String(raw));
    if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port) return null;
    if (!/\.[a-z]{2,}$/i.test(u.hostname) || /\.(local|internal|localhost|home|lan)$/i.test(u.hostname)) return null;
    return u.href;
  } catch {
    return null;
  }
}

export async function readPage(raw) {
  const url = publicUrl(raw);
  if (!url) return { error: 'That is not a public web address.' };
  if (await overDaily('any')) return TODAY_USED;
  return reuse('page', url, async () => {
    const u = new URL(url);
    const title = u.pathname.match(/^\/wiki\/(.+)$/)?.[1];
    let text = '';
    if (u.hostname === 'en.wikipedia.org' && title) {
      let name = title;
      try { name = decodeURIComponent(title); } catch { /* as written */ }
      const data = await getJson(query(WIKIPEDIA, { action: 'query', format: 'json', prop: 'extracts', explaintext: '1', redirects: '1', titles: name }));
      text = Object.values(data?.query?.pages ?? {})[0]?.extract ?? '';
    } else {
      const data = await tavily('extract', { urls: [url], extract_depth: 'basic', format: 'markdown' });
      if (data.error) return data === DOWN ? { error: 'That page could not be opened. Answer from the search results.' } : data;
      text = data.results?.[0]?.raw_content ?? '';
    }
    text = String(text).replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\n{3,}/g, '\n\n').trim();
    if (!text) return { error: 'That page could not be read. Try another one.' };
    return { url, text: text.slice(0, MAX_PAGE_CHARS), ...(text.length > MAX_PAGE_CHARS ? { note: 'The page is longer than this.' } : {}) };
  });
}

// A page she reads could try to make her send private data out inside a link, so
// she only opens addresses that were already in front of her, word for word.
export function seenUrl(raw, texts) {
  const url = String(raw ?? '').trim();
  return url.length > 0 && texts.some((t) => {
    let i = String(t).indexOf(url);
    for (; i >= 0; i = String(t).indexOf(url, i + 1)) {
      // The whole address, not the front half of a longer one.
      if (!/[\w%=&?#~+-]/.test(String(t)[i + url.length] ?? '')) return true;
    }
    return false;
  });
}
