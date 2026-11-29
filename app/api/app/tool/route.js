import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { isAdminSessionValid } from '@/lib/auth';
import { signPendingAction, verifyPendingAction } from '@/lib/hallie-chat-actions';
import { ADMIN_TOOLS, ADMIN_IDENTITY, logAdminAction, adminPrefetchPlan } from '@/lib/hallie-admin-tools';
import { TOOLS, executeConfirmedAction, executeConfirmedBatch, toolResultForModel } from '@/lib/hallie-chat-tools';

// Tools for the Hallie iPhone app, whose model runs on the phone. The phone
// model decides what to do; this route does it, with exactly the same tools
// and admin session as the website chat (lib/hallie-admin-tools.js).
//
//   plan    { message }          -> read-only results the site can fetch outright, plus the
//                                   few tools that best match the message
//   run     { tool, args }       -> a read tool runs now; a change tool is only PREPARED and
//                                   comes back as a signed pending action
//   confirm { confirm }          -> runs a signed pending action (after the Confirm tap)
//
// Admin session only (the same cookie the app keeps in the Keychain), plus a
// custom header a cross-site page cannot send. Nothing here returns tokens,
// cookies or secrets, and no tool for those exists.
const APP_HEADER = 'x-hallie-app';
const MAX_RESULT_CHARS = 6000;
const TOP_TOOLS = 6;
// The Writer is not in the app: the phone model writes as Tyler itself.
const EXCLUDED = new Set(['write_draft']);

const TOOLSET = Object.fromEntries(
  Object.entries({ web_search: TOOLS.web_search, ...ADMIN_TOOLS }).filter(([n]) => !EXCLUDED.has(n)),
);

const ACTION_WORDS = /\b(turn|set|switch|enable|disable|toggle|shut|put|take|ban|unban|delete|remove|lift|clear|run|create|hide|pin|reply|like|post|publish|add|block|authorize|update|bind)\b/i;
const STOP = new Set(['the', 'a', 'an', 'to', 'of', 'and', 'or', 'for', 'on', 'in', 'is', 'it', 'me', 'my', 'please', 'can', 'you', 'what', 'show', 'get', 'list', 'with', 'that', 'this']);

function words(text) {
  return String(text ?? '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w));
}

// Few tools, best match first: a phone model cannot choose well from dozens.
function bestTools(message) {
  const want = new Set(words(message));
  if (!want.size) return [];
  return Object.entries(TOOLSET)
    .map(([name, t]) => {
      let score = 0;
      for (const w of words(name.replace(/_/g, ' '))) if (want.has(w)) score += 3;
      for (const w of new Set(words(t.description))) if (want.has(w)) score += 1;
      return { name, t, score };
    })
    .filter((x) => x.score >= 3)
    .sort((a, b) => b.score - a.score)
    .slice(0, TOP_TOOLS)
    .map(({ name, t }) => ({
      name,
      description: String(t.description ?? '').slice(0, 200),
      changes: Boolean(t.changesAccount),
      args: argsText(t.parameters),
    }));
}

// "on: boolean (required)" per argument, for the phone model's tool list.
function argsText(parameters) {
  const props = parameters?.properties ?? {};
  const req = new Set(parameters?.required ?? []);
  return Object.entries(props).map(([k, v]) => `${k}: ${v?.type ?? 'string'}${req.has(k) ? ' (required)' : ''}`).join(', ') || 'none';
}

const json = (body, status = 200) => NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function POST(req) {
  if (req.headers.get(APP_HEADER) !== '1') return json({ error: 'Not allowed' }, 403);
  if (!(await isAdminSessionValid(await cookies()))) return json({ error: 'Unauthorized', adminLogin: true }, 401);

  let body;
  try { body = await req.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
  const action = body?.action;

  if (action === 'plan') {
    const message = String(body.message ?? '').slice(0, 2000);
    const prefetched = [];
    for (const step of adminPrefetchPlan(message) ?? []) {
      const tool = Object.hasOwn(TOOLSET, step.name) ? TOOLSET[step.name] : null;
      if (!tool?.run || tool.changesAccount) break;
      const args = typeof step.args === 'function' ? step.args({}) : (step.args ?? {});
      if (args == null) break;
      const result = await tool.run(args).catch((e) => ({ error: e.message }));
      prefetched.push({ tool: step.name, result: toolResultForModel(result).slice(0, MAX_RESULT_CHARS) });
      if (result.error || result.admin_login) break;
    }
    return json({ prefetched, tools: prefetched.length ? [] : bestTools(message), actionLike: ACTION_WORDS.test(message) });
  }

  if (action === 'run') {
    const name = String(body.tool ?? '');
    const tool = Object.hasOwn(TOOLSET, name) ? TOOLSET[name] : null;
    if (!tool) return json({ error: `Unknown tool ${name}` }, 400);
    const args = body.args && typeof body.args === 'object' && !Array.isArray(body.args) ? body.args : {};
    if (JSON.stringify(args).length > 4000) return json({ error: 'Arguments too large' }, 400);

    if (tool.changesAccount) {
      const prepared = await tool.prepare(args).catch((e) => ({ error: e.message }));
      if (prepared.error) return json({ error: prepared.error });
      const id = signPendingAction({ tool: name, args: prepared.args, identity: ADMIN_IDENTITY });
      return json({ pending: { id, tool: name, summary: prepared.summary } });
    }
    const result = await tool.run(args).catch((e) => ({ error: e.message }));
    return json({ result: toolResultForModel(result).slice(0, MAX_RESULT_CHARS), adminLogin: Boolean(result.admin_login) });
  }

  if (action === 'confirm') {
    const verified = verifyPendingAction(body.confirm, ADMIN_IDENTITY);
    if (verified.error === 'expired') return json({ reply: 'That confirmation expired. Ask me again and I will set it up fresh.' }, 400);
    if (verified.error) return json({ reply: "I couldn't confirm that action." }, 400);
    const done = verified.tool === '__batch'
      ? await executeConfirmedBatch(verified.args?.actions, TOOLSET)
      : await executeConfirmedAction(verified.tool, verified.args, TOOLSET);
    await logAdminAction(verified.tool, verified.args, done.ok === false ? { error: true } : {});
    return json({ reply: done.reply, adminLogin: Boolean(done.adminLogin) });
  }

  return json({ error: 'Unknown action' }, 400);
}
