// The app's own chat-reading script on TikTok's LIVE page, in Safari's engine, as narrow as a phone and at full width.
// Prints counts and the names of page parts only: never a person's name or comment.
import { webkit } from 'playwright';
import { readFileSync } from 'fs';
const script = readFileSync(new URL('../Hallie/LiveReader.swift', import.meta.url), 'utf8').match(/static let script = #"""\n([\s\S]*?)"""#/)[1];
const browser = await webkit.launch();
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';   // what the app's web view says
const open = async (width, url, run) => {
  const c = await browser.newContext({ viewport: { width, height: 900 }, userAgent: UA }), p = await c.newPage(), got = [];
  await p.exposeFunction('probePost', m => { got.push(m); });
  await p.addInitScript(() => { window.webkit = { messageHandlers: { live: { postMessage: m => window.probePost(JSON.parse(JSON.stringify(m))) } } }; });
  if (run) await p.addInitScript(s => document.addEventListener('DOMContentLoaded', () => { (0, eval)(s); }), script);
  await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(e => console.log('PROBE goto', e.message.split('\n')[0]));
  return { c, p, got };
};
const look = p => p.evaluate(() => { const t = document.body.innerText; return {
  width: innerWidth, text: t.length, nodes: document.querySelectorAll('*').length, video: document.querySelectorAll('video').length, captcha: document.querySelectorAll('[id*=captcha],[class*=captcha]').length,
  says: ['Something went wrong', 'LIVE has ended', 'Log in to', 'Log in', 'Verify', 'not available', 'Access Denied', 'Welcome to TikTok LIVE'].filter(x => t.includes(x)),
  parts: [...new Set([...document.querySelectorAll('[data-e2e]')].map(e => e.dataset.e2e))].join(' '),
  chat: [...new Set([...document.querySelectorAll('[class*="hat"],[class*="omment"]')].flatMap(e => [...e.classList]).filter(c => /chat|comment/i.test(c)))].slice(0, 40).join(' ') }; }).catch(e => 'no answer: ' + e.message.split('\n')[0]);
let names = [];
for (const n of ['gbnews', 'skynews']) {
  const { c, p } = await open(1280, `https://www.tiktok.com/@${n}/live`);
  for (let i = 0; i < 10 && names.length < 4; i++) { await p.waitForTimeout(1000); names = await p.$$eval('a[href*="/live"]', a => [...new Set(a.map(x => (x.getAttribute('href').match(/@([\w.]+)\/live/) || [])[1]).filter(Boolean))]).catch(() => []); }
  if (names.length < 4) console.log('PROBE LIST', JSON.stringify(await look(p)));
  await c.close(); if (names.length > 3) break;
}
console.log('PROBE LIVES FOUND', names.length);
await Promise.all(names.slice(0, 3).flatMap((n, i) => [358, 1280].map(async w => {
  const { c, p, got } = await open(w, `https://www.tiktok.com/@${n}/live`, true);
  await p.waitForTimeout(28000);
  const said = got.filter(m => m.name !== undefined);
  console.log(`PROBE LIVE ${i} width ${w}: chat ${got.some(m => m.room) ? 'FOUND' : 'not found'} | comments ${said.length} | empty ${said.filter(m => !m.name || !m.text).length} | people ${new Set(said.map(m => m.name)).size} | ended ${got.some(m => m.ended)}`);
  console.log(`PROBE   ${JSON.stringify(await look(p))}`);
  await c.close();
})));
await browser.close();
