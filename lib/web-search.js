import { cookies } from 'next/headers';
import { SESSION_COOKIE, connectionSubject } from '@/lib/hallie-identity';
import { isAdminSessionValid } from '@/lib/auth';
import { countHit } from '@/lib/tokens';

// Hallie's internet: search, then open and read the pages that look right.
// Tavily does both, so this server never fetches an address a visitor or a web
// page chose. Needs TAVILY_API_KEY; without it callers fall back to what they had.
const BASE = process.env.TAVILY_API_URL ?? 'https://api.tavily.com';
const MAX_PAGE_CHARS = 8000;
const DAILY_LIMIT = 40; // lookups per TJB account; the admin has no limit

export const webConfigured = () => Boolean(process.env.TAVILY_API_KEY);

async function overLimit() {
  const jar = await cookies();
  if (await isAdminSessionValid(jar)) return false;
  const id = await connectionSubject(jar.get(SESSION_COOKIE)?.value, 'account').catch(() => null);
  return (await countHit(`web:${id ?? 'none'}`, 86400)) > DAILY_LIMIT;
}

async function ask(path, body) {
  if (await overLimit()) return { error: 'This account has used all its internet lookups for today.' };
  try {
    const r = await fetch(`${BASE}/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.TAVILY_API_KEY}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
      cache: 'no-store',
    });
    if (!r.ok) {
      console.error(`[web] ${path} failed: ${r.status}`);
      return { error: 'Internet search is unavailable right now.' };
    }
    return await r.json();
  } catch (err) {
    console.error(`[web] ${path} failed: ${err.name}`);
    return { error: 'Internet search is unavailable right now.' };
  }
}

export async function searchWeb(query) {
  const data = await ask('search', { query, search_depth: 'basic', max_results: 6 });
  if (data.error) return data;
  return {
    results: (data.results ?? []).map((r) => ({
      title: String(r.title ?? '').slice(0, 200),
      url: String(r.url ?? ''),
      ...(r.published_date ? { published: r.published_date } : {}),
      text: String(r.content ?? '').slice(0, 700),
    })).filter((r) => publicUrl(r.url)),
  };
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
  const data = await ask('extract', { urls: [url], extract_depth: 'basic', format: 'markdown' });
  if (data.error) return data;
  const text = String(data.results?.[0]?.raw_content ?? '').replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) return { error: 'That page could not be read. Try another one.' };
  return { url, text: text.slice(0, MAX_PAGE_CHARS), ...(text.length > MAX_PAGE_CHARS ? { note: 'The page is longer than this.' } : {}) };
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
