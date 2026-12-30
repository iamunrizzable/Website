// Builds lib/app-pages.json: every public page as content blocks for the
// iPhone app. It renders the real page components, so the app shows the same
// words, links, tables, pictures and styles as the site. Runs before every build.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { parse } from 'parse5';
import { backdrop, parseCss, stylist } from './app-page-styles.mjs';

const require = createRequire(import.meta.url);
const ROOT = process.cwd();
const APP = path.join(ROOT, 'app');
const { transformSync, loadBindings } = require('next/dist/build/swc');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
await loadBindings();

// Interactive pages: the app has its own native screens for these.
const SKIP = [/^admin(\/|$)/, /^api(\/|$)/, /^auth(\/|$)/, /^go-home/, /^costa-city/, /^hallie\/(account|chat|local|login|writer|tiktok)(\/|$)/, /\[/];

const cache = new Map();
function load(file) {
  if (cache.has(file)) return cache.get(file).exports;
  const mod = { exports: {} };
  cache.set(file, mod);
  if (file.endsWith('.json')) { mod.exports = JSON.parse(fs.readFileSync(file, 'utf8')); return mod.exports; }
  const { code } = transformSync(fs.readFileSync(file, 'utf8'), {
    filename: file, module: { type: 'commonjs' },
    jsc: { parser: { syntax: 'ecmascript', jsx: true }, transform: { react: { runtime: 'automatic' } }, target: 'es2022' },
  });
  const req = (id) => {
    if (/\.css$/.test(id)) return {};
    if (id === 'next/link') return { __esModule: true, default: (p) => React.createElement('a', p) };
    if (id === 'next/image') return { __esModule: true, default: ({ src, alt }) => React.createElement('img', { src: src?.src ?? src, alt }) };
    if (id === 'next/navigation') return { redirect: (to) => { throw Object.assign(new Error('redirect'), { to }); }, permanentRedirect: (to) => { throw Object.assign(new Error('redirect'), { to }); }, usePathname: () => '/', useRouter: () => ({}), useSearchParams: () => new URLSearchParams() };
    if (id.startsWith('.') || id.startsWith('@/')) {
      const base = id.startsWith('@/') ? path.join(ROOT, id.slice(2)) : path.resolve(path.dirname(file), id);
      const hit = [base, `${base}.js`, `${base}.jsx`, `${base}.json`, path.join(base, 'index.js')].find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
      if (hit) return load(hit);
    }
    return require(id);
  };
  new Function('module', 'exports', 'require', code)(mod, mod.exports, req);
  return mod.exports;
}

const clean = (s) => s.replace(/\s+/g, ' ');

// Small helpers over parse5's tree.
const kids = (n) => n.childNodes ?? [];
const attr = (n, k) => n.attrs?.find((a) => a.name === k)?.value;
const cls = (n) => attr(n, 'class') || '';
const isEl = (n) => Boolean(n.tagName);
const all = (n, test, out = []) => { for (const c of kids(n)) { if (isEl(c) && test(c)) out.push(c); all(c, test, out); } return out; };
const tag = (...names) => (n) => names.includes(n.tagName);
const hasClass = (c) => (n) => cls(n).split(/\s+/).includes(c);
const plain = (n) => (n.nodeName === '#text' ? n.value : kids(n).map(plain).join(''));
const textOf = (n) => (n ? clean(plain(n)).trim() : '');

const DROP = ['script', 'style', 'svg', 'button', 'form', 'input', 'select', 'textarea'];
const BLOCK = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'ul', 'ol', 'table', 'div', 'section', 'article', 'footer', 'header', 'img', 'iframe', 'video', 'blockquote', 'figure', 'nav', 'main', 'details', 'hr'];

let look;   // the styles of the page being built

function styleOf(n, style = {}) {
  const next = { ...style };
  if (['strong', 'b'].includes(n.tagName)) next.b = 1;
  if (['em', 'i'].includes(n.tagName)) next.i = 1;
  if (n.tagName === 'a' && attr(n, 'href')) next.u = attr(n, 'href');
  return next;
}

// Inline text as runs: { t, b?, i?, u?, c?, g? } (u = link, c = color, g = gradient).
function runs(nodes, style = {}, out = []) {
  nodes.forEach((n) => { if (n.nodeName === '#text' && n.parentNode?.tagName) style = { ...style, ...ink(n.parentNode) }; });
  for (const n of nodes) {
    if (n.nodeName === '#text') { const t = clean(n.value); if (t) out.push({ t, ...style }); continue; }
    if (!isEl(n) || DROP.includes(n.tagName)) continue;
    if (n.tagName === 'br') { out.push({ t: '\n' }); continue; }
    runs(kids(n), styleOf(n, style), out);
  }
  return out;
}
const LILAC = 'c4b5fdff';   // the app's normal text color, left out to keep the file small
function ink(n) {
  const t = look.text(n);
  return { c: t.g || t.c === LILAC ? undefined : t.c, g: t.g };
}
function tidy(list) {
  const out = [];
  for (const r of list) {
    const last = out[out.length - 1];
    if (last && last.b === r.b && last.i === r.i && last.u === r.u && last.c === r.c && last.g === r.g) last.t += r.t; else out.push({ ...r });
  }
  for (const r of out) r.t = r.t.replace(/ *\n */g, '\n').replace(/ {2,}/g, ' ');
  while (out.length && !out[0].t.trim()) out.shift();
  while (out.length && !out[out.length - 1].t.trim()) out.pop();
  if (out.length) { out[0].t = out[0].t.trimStart(); out[out.length - 1].t = out[out.length - 1].t.trimEnd(); }
  return out.filter((r) => r.t);
}

// How a block of text sits: ce = centered, up = capitals, z = size when it is not the normal one.
function shape(n, normal = 16) {
  const z = look.size(n, normal);
  return { ...(look.center(n) ? { ce: 1 } : {}), ...(look.upper(n) ? { up: 1 } : {}), ...(z !== normal ? { z } : {}) };
}

function blocks(node, out) {
  const push = (k, n, nodes, extra = {}, normal = 16) => { const r = tidy(runs(nodes)); if (r.length) out.push({ k, r, ...shape(n, normal), ...extra }); };
  const img = (n) => {
    if (!attr(n, 'src')) return;
    const w = parseFloat(String(look.own(n).width || '').match(/^\d+px$/)?.[0]);
    out.push({ k: 'img', src: attr(n, 'src'), alt: attr(n, 'alt') || '', ...(w ? { w } : {}) });
  };
  let loose = [];
  const flush = () => { const r = tidy(loose); loose = []; if (r.length) out.push({ k: 'p', r, ...(node.tagName ? shape(node) : {}) }); };
  for (const n of kids(node)) {
    if (n.nodeName === '#text') { const t = clean(n.value); if (t.trim() || loose.length) loose.push({ t, ...(n.parentNode?.tagName ? ink(n.parentNode) : {}) }); continue; }
    if (!isEl(n) || DROP.includes(n.tagName)) continue;
    // The app has its own menu and Back button.
    if (/menu-dropdown|fade-top|back-link/.test(cls(n))) continue;
    const name = n.tagName;
    const isCard = name === 'a' && attr(n, 'href') && (/\b(card|btn|button)\b|-btn|-card/.test(cls(n)) || all(n, tag('img', ...BLOCK)).length);
    if (!isCard && !BLOCK.includes(name) && !all(n, tag(...BLOCK)).length) {
      // A label on its own background (a badge) is a block of its own.
      const pill = look.box(n);
      if (pill && textOf(n)) { flush(); push('p', n, kids(n), { box: pill }); } else runs([n], {}, loose);
      continue;
    }
    flush();
    if (attr(n, 'id')) out.push({ k: 'anchor', id: attr(n, 'id') });
    if (isCard) {
      const part = (...c) => all(n, (x) => c.some((y) => hasClass(y)(x)))[0];
      const pick = (...c) => textOf(part(...c));
      const pic = all(n, tag('img'))[0];
      const card = { k: 'card', u: attr(n, 'href'), icon: pick('card-icon', 'contact-icon'), title: pick('card-title', 'contact-name'), desc: pick('card-desc'), link: pick('card-link') };
      if (pic) card.src = attr(pic, 'src');
      if (!card.title) card.title = tidy(runs(kids(n))).map((r) => r.t).join('') || (pic && attr(pic, 'alt')) || '';
      const named = part('card-title', 'contact-name') ?? kids(n).find(isEl) ?? n;
      card.box = look.box(n);
      card.ts = { ...ink(named), ...shape(named) };
      for (const [key, c] of [['desc', 'card-desc'], ['link', 'card-link']]) if (part(c)) card[`${key}s`] = { ...ink(part(c)), ...shape(part(c)) };
      if (look.own(n)['flex-direction'] === 'row') card.row = 1;
      out.push(card);
    } else if (/^h[1-6]$/.test(name)) push('h', n, kids(n), { l: Number(name[1]) }, [32, 24, 19, 16, 13, 11][name[1] - 1]);
    // A link drawn as a button inside a paragraph stays a button.
    else if (name === 'p' && kids(n).some((c) => c.tagName === 'a' && look.box(c))) blocks(n, out);
    else if (name === 'p') { all(n, tag('img')).forEach(img); push('p', n, kids(n), look.box(n) ? { box: look.box(n) } : {}); }
    else if (name === 'ul' || name === 'ol') {
      let i = 0;
      for (const li of kids(n).filter((c) => c.tagName === 'li')) {
        i += 1;
        const sub = kids(li).filter((c) => ['ul', 'ol'].includes(c.tagName));
        push('li', li, kids(li).filter((c) => !sub.includes(c)), name === 'ol' ? { n: i } : { m: i });
        if (sub.length) blocks({ childNodes: sub }, out);
      }
    } else if (name === 'table') {
      const rows = all(n, tag('tr')).map((tr) => {
        const cells = kids(tr).filter((c) => ['th', 'td'].includes(c.tagName));
        return { h: cells.length && cells.every((c) => c.tagName === 'th') ? 1 : 0, c: cells.map((c) => tidy(runs(kids(c)))) };
      });
      if (rows.length) out.push({ k: 'table', rows });
    } else if (name === 'img') img(n);
    else if (name === 'iframe' || name === 'video') {
      const src = attr(n, 'src') || attr(all(n, tag('source'))[0] ?? {}, 'src');
      if (src) out.push({ k: 'media', u: src, title: attr(n, 'title') || '' });
    } else if (name === 'hr') out.push({ k: 'hr' });
    else {
      const box = look.box(n), min = look.column(n);
      if (!box && !min) { blocks(n, out); continue; }
      let inner = [];
      blocks(n, inner);
      if (min) inner = [{ k: 'grid', min, blocks: inner }];
      if (box) inner = [{ k: 'box', box, blocks: inner }];
      if (inner[0].blocks.length) out.push(...inner);
    }
  }
  flush();
}

const GLOBAL = parseCss(fs.readFileSync(path.join(APP, 'globals.css'), 'utf8'));
function render(component, cssFile, props = {}) {
  const sheets = [GLOBAL, ...(fs.existsSync(cssFile) ? [parseCss(fs.readFileSync(cssFile, 'utf8'), 1e4)] : [])];
  look = stylist(sheets);
  const doc = parse(renderToStaticMarkup(React.createElement(component, props)));
  const root = all(doc, tag('main'))[0] || all(doc, tag('body'))[0];
  const list = [];
  blocks(root, list);
  return { title: textOf(all(doc, tag('h1'))[0]) || 'TJB Management Inc.', bg: backdrop(sheets), blocks: list };
}

function find(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) find(p, out); else if (e.name === 'page.js') out.push(p);
  }
  return out;
}

const pages = {};
const failed = [];
for (const file of find(APP).sort()) {
  const rel = path.relative(APP, path.dirname(file)).split(path.sep).join('/');
  if (SKIP.some((r) => r.test(rel))) continue;
  try {
    pages['/' + rel] = render(load(file).default, path.join(path.dirname(file), 'page.css'));
  } catch (e) {
    if (e.to) pages['/' + rel] = { redirect: e.to, title: '', blocks: [] };
    else failed.push(`${rel || '/'}: ${e.message}`);
  }
}
pages['#maintenance'] = render(load(path.join(APP, 'MaintenanceNotice.js')).default, path.join(APP, 'MaintenanceNotice.css'));
pages['#tiktok'] = render(load(path.join(APP, 'agencies/tiktok/SuspensionNotice.js')).default, path.join(APP, 'agencies/tiktok/page.css'));
pages['#c2'] = render(load(path.join(APP, 'agencies/c2/C2SuspensionNotice.js')).default, path.join(APP, 'agencies/c2/page.css'));
// A page the app cannot show is a build error, never a silent gap.
if (failed.length) { console.error('app pages failed:\n' + failed.join('\n')); process.exit(1); }
fs.writeFileSync(path.join(ROOT, 'lib', 'app-pages.json'), JSON.stringify(pages));
console.log(`app pages: ${Object.keys(pages).length}, ${Math.round(JSON.stringify(pages).length / 1024)} KB`);
