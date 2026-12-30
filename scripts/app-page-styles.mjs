// Works out how the site's own CSS styles an element, for build-app-pages.mjs.
// Covers what the site uses: tag and class selectors, descendants, inheritance.
const OPEN = /^(?:[a-z][a-z0-9]*)?(?:\.[\w-]+)*$/i;

export function parseCss(text, order = 0) {
  let css = text.replace(/\/\*[\s\S]*?\*\//g, '');
  // @media and @keyframes describe hover, motion and other screen sizes.
  for (let at; (at = css.search(/@[\w-]+[^;{]*\{/)) !== -1;) {
    let depth = 0, end = css.indexOf('{', at);
    do { if (css[end] === '{') depth += 1; if (css[end] === '}') depth -= 1; end += 1; } while (depth && end < css.length);
    css = css.slice(0, at) + css.slice(end);
  }
  const rules = [], vars = {};
  let backdrop = null;
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const props = declarations(body);
    for (const raw of selectors.split(',')) {
      const selector = raw.trim();
      if (selector === ':root') { for (const k in props) if (k.startsWith('--')) vars[k] = props[k].value; continue; }
      if (selector === 'body::before') { backdrop = { ...backdrop, ...props }; continue; }
      const parts = selector.split(/[\s>]+/).filter(Boolean);
      if (!parts.length || !parts.every((p) => OPEN.test(p))) continue;
      const path = parts.map((p) => ({ tag: p.split('.')[0].toLowerCase(), classes: p.split('.').slice(1) }));
      const weight = path.reduce((n, p) => n + p.classes.length * 100 + (p.tag ? 1 : 0), 0);
      rules.push({ path, weight, order: order + rules.length, props });
    }
  }
  return { rules, vars, backdrop };
}

function declarations(body) {
  const out = {};
  for (const line of body.split(';')) {
    const at = line.indexOf(':');
    if (at === -1) continue;
    const value = line.slice(at + 1).trim();
    out[line.slice(0, at).trim().toLowerCase()] = { value: value.replace(/\s*!important/, ''), important: /!important/.test(value) };
  }
  return out;
}

const attr = (n, k) => n.attrs?.find((a) => a.name === k)?.value;
const fits = (n, p) => (!p.tag || p.tag === n.tagName) && p.classes.every((c) => (attr(n, 'class') || '').split(/\s+/).includes(c));
function matches(n, path) {
  if (!fits(n, path[path.length - 1])) return false;
  let i = path.length - 2;
  for (let up = n.parentNode; up && i >= 0; up = up.parentNode) if (up.tagName && fits(up, path[i])) i -= 1;
  return i < 0;
}

const two = (n) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');
/** Any CSS color as rrggbbaa. */
export function color(value) {
  const v = String(value || '').trim().toLowerCase();
  let m = v.match(/^#([0-9a-f]{3,8})$/);
  if (m) {
    const h = m[1].length < 6 ? [...m[1]].map((c) => c + c).join('') : m[1];
    return h.length === 6 ? `${h}ff` : h;
  }
  m = v.match(/^rgba?\(([^)]+)\)$/);
  if (m) { const [r, g, b, a = 1] = m[1].split(/[\s,/]+/).map(Number); return two(r) + two(g) + two(b) + two(a * 255); }
  return { white: 'ffffffff', black: '000000ff' }[v] ?? null;
}
const colorsIn = (v) => (v.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]+\)/gi) || []).map(color).filter(Boolean);

export function stylist(sheets) {
  const rules = sheets.flatMap((s) => s.rules);
  const vars = Object.assign({}, ...sheets.map((s) => s.vars));
  const cache = new Map();
  const own = (n) => {
    if (cache.has(n)) return cache.get(n);
    const won = {};
    const take = (props, weight, order) => {
      for (const k in props) {
        const rank = [props[k].important ? 1 : 0, weight, order];
        const old = won[k]?.rank;
        if (!old || rank[0] > old[0] || (rank[0] === old[0] && (rank[1] > old[1] || (rank[1] === old[1] && rank[2] >= old[2])))) won[k] = { rank, value: props[k].value };
      }
    };
    rules.forEach((r, i) => { if (matches(n, r.path)) take(r.props, r.weight, i); });
    take(declarations(attr(n, 'style') || ''), 1e6, 0);
    const out = {};
    for (const k in won) out[k] = won[k].value.replace(/var\((--[\w-]+)\)/g, (_, v) => vars[v] ?? '');
    cache.set(n, out);
    return out;
  };
  const up = (n, get) => { for (let e = n; e; e = e.parentNode) { if (!e.tagName) continue; const v = get(own(e), e); if (v != null && v !== '' && v !== 'inherit') return v; } return null; };
  const paint = (s) => s['background-image'] ?? s.background ?? '';
  const isClip = (s) => (s['background-clip'] || s['-webkit-background-clip'] || '').includes('text');

  return {
    own,
    /** { c } a color, or { g } the gradient the text is filled with. */
    text(n) {
      const fill = up(n, (s) => s['-webkit-text-fill-color']);
      if (fill && fill !== 'transparent') return { c: color(fill) };
      if (fill) {
        const g = up(n, (s) => (isClip(s) && /gradient/.test(paint(s)) ? colorsIn(paint(s)).join(',') : null));
        if (g) return { g };
      }
      return { c: color(up(n, (s) => s.color)) ?? 'c4b5fdff' };
    },
    center: (n) => up(n, (s) => s['text-align']) === 'center',
    upper: (n) => up(n, (s) => s['text-transform']) === 'uppercase',
    size(n, normal) {
      for (let e = n, scale = 1; e?.tagName; e = e.parentNode) {
        const m = String(own(e)['font-size'] || '').match(/^([\d.]+)(px|rem|em)$/);
        if (!m) { if (/^h[1-6]$/.test(e.tagName) && e === n) return normal; continue; }
        if (m[2] === 'px') return Math.round(m[1] * scale);
        if (m[2] === 'rem') return Math.round(m[1] * 16 * scale);
        scale *= Number(m[1]);
        if (!e.parentNode?.tagName) return Math.round(16 * scale);
      }
      return normal;
    },
    /** The box an element draws behind itself, or null. */
    box(n) {
      const s = own(n);
      const out = {};
      if (!isClip(s)) {
        const p = `${s['background-color'] ?? ''} ${paint(s)}`;
        const found = colorsIn(p);
        if (/gradient/.test(p) && found.length > 1) out.bgg = found.join(',');
        else if (found[0] && !found[0].endsWith('00')) out.bg = found[0];
      }
      const line = s.border ? colorsIn(s.border)[0] : null;
      if (line) { out.bd = line; out.bw = Number((s.border.match(/([\d.]+)px/) || [])[1] || 1); }
      if (!out.bg && !out.bgg && !out.bd) return null;
      out.rad = Math.min(999, parseFloat(s['border-radius']) || 0);
      return out;
    },
    column: (n) => { const m = (own(n).display === 'grid' ? own(n)['grid-template-columns'] || '' : '').match(/auto-fi[tl]+\s*,\s*minmax\(\s*(\d+)px/); return m ? Number(m[1]) : null; },
  };
}

/** The picture behind a page: { src, o: opacity, photo: 1 when it is a photo and not the logo mark }. */
export function backdrop(sheets) {
  const b = Object.assign({}, ...sheets.map((s) => s.backdrop ?? {}));
  const src = (b['background-image']?.value ?? '').match(/url\(["']?([^"')]+)/)?.[1];
  if (!src) return null;
  return { src, o: Number(b.opacity?.value ?? 1), ...(b['mix-blend-mode'] ? {} : { photo: 1 }) };
}
