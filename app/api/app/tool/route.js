import { NextResponse, after } from 'next/server';
import { cookies } from 'next/headers';
import { getTikTokUserToken } from '@/lib/tiktok/user-tokens';
import { isAdminSessionValid } from '@/lib/auth';
import { hasTjbAccess } from '@/lib/tjb-gate';
import { isHallieSuspended } from '@/lib/tokens';
import { auditChatMessage } from '@/lib/hallie-audit';
import { signPendingAction, verifyPendingAction } from '@/lib/hallie-chat-actions';
import { ADMIN_TOOLS, ADMIN_IDENTITY, logAdminAction, adminPrefetchPlan } from '@/lib/hallie-admin-tools';
import { TOOLS, executeConfirmedAction, executeConfirmedBatch, toolResultForModel, visitorPrefetchPlan } from '@/lib/hallie-chat-tools';

// Tools for the Hallie iPhone app, whose model runs on the phone. The phone
// model decides what to do; this route does it, with exactly the same tools
// and admin session as the app chat (lib/hallie-admin-tools.js).
//
//   plan    { message }          -> read-only results the site can fetch outright, plus the
//                                   few tools that best match the message
//   find    { query }            -> tools that do what she needs, when none of the ones she has fit
//   run     { tool, args }       -> a read tool runs now; a change tool is only PREPARED and
//                                   comes back as a signed pending action
//   confirm { confirm }          -> runs a signed pending action (after the Confirm tap)
//
// A TJB account or the admin session (the same cookies, kept in the Keychain), plus a
// custom header a cross-site page cannot send. Nothing here returns tokens,
// cookies or secrets, and no tool for those exists.
const APP_HEADER = 'x-hallie-app';
const OFF_REPLY = 'Hallie is offline right now. Please email support@tjbmanagementinc.com instead.';
const MAX_RESULT_CHARS = 6000;
const TOP_TOOLS = 6;
// These are chat-session tools, not things to run from the app.
const VISITOR_EXCLUDED = new Set(['connect_account', 'disconnect_account', 'delete_saved_chat']);
// The internet: for everyone with a TJB account, connected to TikTok or not.
const WEB_SET = { web_search: TOOLS.web_search, read_page: TOOLS.read_page };

const ADMIN_SET = { ...WEB_SET, ...ADMIN_TOOLS };
// The TikTok tools that need a TikTok login: the visitor tools, with that login.
const TIKTOK_SET = Object.fromEntries(Object.entries(TOOLS).filter(([n]) => !VISITOR_EXCLUDED.has(n)));

// The TikTok login the app sends (the same cookie the website keeps).
async function tiktokIdentity() {
  const token = await getTikTokUserToken();
  return token ? String(token.open_id ?? token.business_id ?? '') || null : null;
}

const ACTION_WORDS = /\b(turn|set|switch|enable|disable|toggle|shut|put|take|ban|unban|delete|remove|lift|clear|run|create|hide|pin|reply|like|post|publish|add|block|authorize|update|bind)\b/i;
const STOP = new Set(['the', 'a', 'an', 'to', 'of', 'and', 'or', 'for', 'on', 'in', 'is', 'it', 'me', 'my', 'please', 'can', 'you', 'what', 'show', 'get', 'list', 'with', 'that', 'this']);

// "scan", "scanner" and "scanning" are the same word here, and so are "moderate" and "moderation".
const stem = (w) => {
  const s = w.replace(/(ations?|ators?|ate[ds]?|ating|ners?|ning|ers?|ing|ed|s)$/, '');
  return s.length > 2 ? s : w;
};
function words(text) {
  return String(text ?? '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w)).map(stem);
}

// People ask for the comment scanner without naming it: "scan my tiktok for negativity".
const NEGATIVE = /\b(negativ\w*|hate(rs?|ful)|hate (comments?|speech)|toxic\w*|troll\w*|bully\w*|bullies|harass\w*|nasty|rude|(being|so|are) mean|mean comments?|bad comments?|spam\w*|scam\w*|clean ?up)\b/i;
const TIKTOK_BASICS = ['run_comment_scanner', 'get_comments', 'list_videos', 'get_account', 'biz_run_comment_scanner', 'biz_get_comments', 'biz_list_videos', 'biz_get_account'];

// Everything she can do, one short line each, so she knows what to look for.
const abilities = (toolset) => Object.entries(toolset)
  .filter(([n]) => !Object.hasOwn(WEB_SET, n))
  .map(([n, t]) => `${n}: ${String(t.description ?? '').split(/(?<=[a-z)])[.:;]\s/)[0].slice(0, 90)}`);

// Few tools, best match first: a phone model cannot choose well from dozens.
function bestTools(message, toolset, { least = 3, basics = false } = {}) {
  const want = new Set(words(message));
  if (NEGATIVE.test(message)) for (const w of words('comment scanner')) want.add(w);
  const best = Object.entries(toolset)
    .map(([name, t]) => {
      let score = 0;
      for (const w of words(name.replace(/_/g, ' '))) if (want.has(w)) score += 3;
      for (const w of new Set(words(t.description))) if (want.has(w)) score += 1;
      return { name, t, score };
    })
    .filter((x) => x.score >= least && !Object.hasOwn(WEB_SET, x.name))
    .sort((a, b) => b.score - a.score)
    .slice(0, TOP_TOOLS)
    .map(({ name, t }) => forPhone(name, t));
  if (best.length || !basics) return best;
  // Nothing matched by name: she still gets the basic ones, so there is always something to try.
  return TIKTOK_BASICS.filter((n) => Object.hasOwn(toolset, n)).slice(0, TOP_TOOLS).map((n) => forPhone(n, toolset[n]));
}

const forPhone = (name, t) => ({
  name,
  description: String(t.description ?? '').slice(0, 400),
  changes: Boolean(t.changesAccount),
  args: argsText(t.parameters), // read by app builds before the local model swap
  parameters: t.parameters ?? { type: 'object', properties: {} },
});
const WEB_FOR_PHONE = Object.entries(WEB_SET).map(([name, t]) => forPhone(name, t));

// "on: boolean (required)" per argument, for the phone model's tool list.
function argsText(parameters) {
  const props = parameters?.properties ?? {};
  const req = new Set(parameters?.required ?? []);
  return Object.entries(props).map(([k, v]) => `${k}: ${v?.type ?? 'string'}${req.has(k) ? ' (required)' : ''}`).join(', ') || 'none';
}

const json = (body, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

// acct_token=<value>; ... from a refreshed-login Set-Cookie, for the app to keep.
function acctTokenFrom(setCookies) {
  for (const c of setCookies ?? []) {
    const m = /^acct_token=([^;]*)/.exec(c);
    if (m && m[1]) return m[1];
  }
  return null;
}

export async function POST(req) {
  if (req.headers.get(APP_HEADER) !== '1') return json({ error: 'Not allowed' }, 403);
  // Admin tools need the admin login; the TikTok tools need the TikTok login.
  // Either one (or both) unlocks its own tools; with neither, nothing is.
  const jar = await cookies();
  const admin = await isAdminSessionValid(jar);
  const tiktokId = await tiktokIdentity();
  // Hallie needs a TJB account, exactly like (app/api/chat).
  if (await isHallieSuspended().catch(() => false)) return json({ suspended: true, reply: OFF_REPLY }, 503);
  if (!(await hasTjbAccess())) return json({ error: 'Create or sign in to a TJB account to chat with me.', needAccount: true }, 401);
  const toolset = { ...WEB_SET, ...(admin ? ADMIN_SET : {}), ...(tiktokId ? TIKTOK_SET : {}) };
  // Which login signs a change to this tool: admin tools -> admin, TikTok tools -> that TikTok account.
  const identityFor = (name) => (admin && Object.hasOwn(ADMIN_SET, name) ? ADMIN_IDENTITY : tiktokId);

  let body;
  try { body = await req.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
  const action = body?.action;

  if (action === 'plan') {
    const message = String(body.message ?? '').slice(0, 2000);
    if (!admin && message) {
      const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
      after(() => auditChatMessage({ message, ip, surface: 'iPhone app chat' }));
    }
    // Earlier messages only help pick tools for "hide the second one" and the like.
    const recent = Array.isArray(body.recent) ? body.recent.filter((m) => typeof m === 'string').slice(-2).map((m) => m.slice(0, 500)) : [];
    const prefetched = [];
    const steps = [...(admin ? (adminPrefetchPlan(message) ?? []) : []), ...(tiktokId ? (visitorPrefetchPlan(message) ?? []) : [])];
    const seen = new Set();
    for (const step of steps) {
      if (seen.has(step.name)) continue;
      seen.add(step.name);
      const tool = Object.hasOwn(toolset, step.name) ? toolset[step.name] : null;
      if (!tool?.run || tool.changesAccount) continue;
      const args = typeof step.args === 'function' ? step.args({}) : (step.args ?? {});
      if (args == null) continue;
      const result = await tool.run(args).catch((e) => ({ error: e.message }));
      prefetched.push({ tool: step.name, result: toolResultForModel(result).slice(0, MAX_RESULT_CHARS) });
      if (prefetched.length >= 2) break;
    }
    return json({ prefetched, can: abilities(toolset), tools: prefetched.length ? WEB_FOR_PHONE : [...WEB_FOR_PHONE, ...bestTools([...recent, message].join(' '), toolset, { basics: true })], actionLike: ACTION_WORDS.test(message), admin, tiktok: Boolean(tiktokId) });
  }

  if (action === 'find') {
    const query = String(body.query ?? '').slice(0, 500);
    // The name of a tool, or what it should do. A close match first, then a looser one.
    const exact = Object.hasOwn(toolset, query.trim()) ? [forPhone(query.trim(), toolset[query.trim()])] : [];
    const close = exact.length ? exact : bestTools(query, toolset);
    return json({ tools: close.length ? close : bestTools(query, toolset, { least: 2 }) });
  }

  if (action === 'run') {
    const name = String(body.tool ?? '');
    const tool = Object.hasOwn(toolset, name) ? toolset[name] : null;
    if (!tool) return json({ error: `Unknown tool ${name}` }, 400);
    const args = body.args && typeof body.args === 'object' && !Array.isArray(body.args) ? body.args : {};
    if (JSON.stringify(args).length > 4000) return json({ error: 'Arguments too large' }, 400);

    if (tool.changesAccount) {
      const prepared = await tool.prepare(args).catch((e) => ({ error: e.message }));
      if (prepared.error) return json({ error: prepared.error });
      if (prepared.connection) return json({ error: 'Your TikTok login is missing or expired. Connect TikTok again in the app.', tiktokLogin: true });
      const id = signPendingAction({ tool: name, args: prepared.args, identity: identityFor(name) });
      return json({ pending: { id, tool: name, summary: prepared.summary } });
    }
    const result = await tool.run(args).catch((e) => ({ error: e.message }));
    return json({
      result: toolResultForModel(result).slice(0, MAX_RESULT_CHARS),
      adminLogin: Boolean(result.admin_login),
      tiktokLogin: Boolean(result.connection || result.connect_button),
    });
  }

  if (action === 'confirm') {
    let verified = admin ? verifyPendingAction(body.confirm, ADMIN_IDENTITY) : { error: 'invalid' };
    let set = ADMIN_SET;
    if (verified.error === 'invalid' && tiktokId) {
      verified = verifyPendingAction(body.confirm, tiktokId);
      set = TIKTOK_SET;
    }
    if (verified.error === 'expired') return json({ reply: 'That confirmation expired. Ask me again and I will set it up fresh.' }, 400);
    if (verified.error) return json({ reply: "I couldn't confirm that action." }, 400);
    const done = verified.tool === '__batch'
      ? await executeConfirmedBatch(verified.args?.actions, set)
      : await executeConfirmedAction(verified.tool, verified.args, set);
    if (set === ADMIN_SET) await logAdminAction(verified.tool, verified.args, done.ok === false ? { error: true } : {});
    return json({ reply: done.reply, adminLogin: Boolean(done.adminLogin), tiktokLogin: Boolean(done.connect), acctToken: acctTokenFrom(done.setCookies) });
  }

  return json({ error: 'Unknown action' }, 400);
}
