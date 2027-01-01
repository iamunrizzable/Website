// The app's own chat-reading script on TikTok's LIVE page, in Safari's engine, as narrow as a phone and at full width.
// Prints counts and the names of page parts only: never a person's name or comment.
import { webkit, chromium } from 'playwright';
import { readFileSync } from 'fs';
const script = readFileSync(new URL('../Hallie/LiveReader.swift', import.meta.url), 'utf8').match(/static let script = #"""\n([\s\S]*?)"""#/)[1];
const t0 = Date.now(), log = (...a) => console.log('PROBE', ((Date.now() - t0) / 1000).toFixed(0) + 's', ...a);
const soon = (p, ms, or) => Promise.race([p.catch(e => or ?? 'error: ' + e.message.split('\n')[0]), new Promise(k => setTimeout(() => k(or ?? 'stuck'), ms))]);
setTimeout(() => { log('OUT OF TIME'); process.exit(1); }, 100000);
const site = process.env.SITE || 'https://www.tiktok.com';
const browser = process.argv[2] === 'chrome' ? await chromium.launch(process.env.SITE ? {} : { channel: 'chrome' }) : await webkit.launch();
log('browser open', process.argv[2] || 'webkit');
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';   // what the app's web view says
const open = async (width, url, run, touch) => {
  const c = await browser.newContext({ viewport: { width, height: 900 }, userAgent: UA, hasTouch: !!touch }), p = await c.newPage(), got = [];
  await p.exposeFunction('probePost', m => { got.push(m); });
  await p.addInitScript(() => { window.webkit = { messageHandlers: { live: { postMessage: m => window.probePost(JSON.parse(JSON.stringify(m))) } } }; });
  if (run) await p.addInitScript(s => document.addEventListener('DOMContentLoaded', () => { (0, eval)(s); }), script);
  const g = await soon(p.goto(url, { waitUntil: 'commit', timeout: 20000 }).then(x => x?.status()), 21000); log('page', width, 'answered', g);
  return { c, p, got };
};
const look = p => soon(p.evaluate(() => { const t = document.body.innerText; return {
  width: innerWidth, text: t.length, nodes: document.querySelectorAll('*').length, video: document.querySelectorAll('video').length, captcha: document.querySelectorAll('[id*=captcha],[class*=captcha]').length,
  says: ['Something went wrong', 'LIVE has ended', 'Log in to', 'Log in', 'Verify', 'not available', 'Access Denied', 'Welcome to TikTok LIVE'].filter(x => t.includes(x)),
  parts: [...new Set([...document.querySelectorAll('[data-e2e]')].map(e => e.dataset.e2e))].join(' '),
  chat: [...new Set([...document.querySelectorAll('[class*="hat"],[class*="omment"]')].flatMap(e => [...e.classList]).filter(c => /chat|comment/i.test(c)))].slice(0, 40).join(' ') }; }), 6000);
// The boxes of the chat and how long their text is, never the text.
const shape = p => soon(p.evaluate(() => {
  const box = document.querySelector('[data-e2e="live-chat-container"], [data-e2e="chat-room"]'); if (!box) return 'no chat box';
  const draw = (e, d) => { const own = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data.trim().length).filter(Boolean); const kids = [...e.children];
    return '<' + e.tagName.toLowerCase() + (e.dataset.e2e ? ' e2e=' + e.dataset.e2e : '') + (e.dataset.index ? ' index' : '') + ' c="' + String(e.className?.baseVal ?? e.className).split(/\s+/).slice(0, 5).join(' ').slice(0, 90) + '"' + (own.length ? ' text' + own : '') + (d > 13 ? ' …' : '>' + (kids.length > 5 ? '[' + kids.length + ' kids]' : '') + kids.slice(-3).map(k => draw(k, d + 1)).join('') ) + '</>'; };
  return draw(box, 0).slice(0, 7000);
}), 6000);
const tries = [['gbnews', 1280], ['gbnews', 358], ['gbnews', 1280, true], ['gbnews', 358, true], ...(process.env.NAMES || 'livenowfox,abcnews,foxweather,aljazeeraenglish').split(',').map(n => [n, 1280])];
let shapes = 0;
const one = async ([n, w, touch]) => {
  const { c, p, got } = await open(w, `${site}/@${n}/live`, true, touch);
  await p.waitForTimeout(22000);
  const said = got.filter(m => m.name !== undefined), what = `${n} width ${w}${touch ? ' TOUCH' : ''}`;
  log(`${what}: chat ${got.some(m => m.room) ? 'FOUND' : 'not found'} | comments ${said.length} | empty ${said.filter(m => !m.name || !m.text).length} | people ${new Set(said.map(m => m.name)).size} | ended ${got.some(m => m.ended)}`);
  log(what, JSON.stringify(await look(p)));
  if (w > 1000 && !touch && !got.some(m => m.ended) && shapes++ < 2) log('SHAPE', what, await shape(p));
  await soon(c.close(), 4000);
};
await Promise.all(tries.slice(0, 4).map(one)); await Promise.all(tries.slice(4).map(one));
log('DONE'); process.exit(0);
