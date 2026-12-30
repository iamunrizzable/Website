import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { verifyPendingAction } from '@/lib/hallie-chat-actions';
import { executeConfirmedAction, executeConfirmedBatch, connectionReply } from '@/lib/hallie-chat-tools';
import { isAdminSessionValid } from '@/lib/auth';
import { ADMIN_TOOLS, ADMIN_IDENTITY, logAdminAction } from '@/lib/hallie-admin-tools';
import { isHallieSuspended } from '@/lib/tokens';
import { deleteHallieChat } from '@/lib/hallie-chats';
import { isChatWipe } from '@/lib/chat-wipe';
import { hasTjbAccess } from '@/lib/tjb-gate';
import { getTikTokUserToken } from '@/lib/tiktok/user-tokens';

// Hallie's answers are made on the visitor's own device: in the app, or in the browser
// (app/hallie/useLocalModel.js). No AI company is ever called. This route only says whether
// she may be used, wipes a chat, and runs a change after its Confirm tap.
const ERROR_REPLY = 'Connection error. Please try emailing us at support@tjbmanagementinc.com instead.';
// Hallie kill switch (/admin/security/kill/switches) is on.
const OFF_REPLY = 'Hallie is offline right now. Please email support@tjbmanagementinc.com instead.';

async function runConfirmed(verified, tools) {
  if (verified.tool === '__batch') return executeConfirmedBatch(verified.args?.actions, tools);
  return executeConfirmedAction(verified.tool, verified.args, tools);
}

// The visitor's own TikTok connection — same parsing and expiry check as
// /api/system/status. { state: 'none' } (no cookie), { state: 'expired' } (cookie present but expired or unreadable),
// or { state: 'connected', identity } (what confirm tokens are bound to).
async function connection() {
  const raw = (await cookies()).get('acct_token')?.value;
  if (!raw) return { state: 'none' };
  const token = await getTikTokUserToken();
  if (!token) return { state: 'expired' };
  const identity = String(token.open_id ?? token.business_id ?? '');
  if (!identity) return { state: 'expired' };
  return { state: 'connected', identity };
}

const NEED_ACCOUNT = { reply: 'Create or sign in to a TJB account to chat with me.', connect: true, needAccount: true };
const LOCAL_REPLY = 'I run on your own device now. Reload the page to use me here, or use the TJB app.';

// May this visitor use Hallie right now? Asked before every message in the browser.
export async function GET() {
  if (await isHallieSuspended().catch(() => false)) return NextResponse.json({ reply: OFF_REPLY }, { status: 503 });
  if (!(await hasTjbAccess())) return NextResponse.json(NEED_ACCOUNT, { status: 401 });
  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}

function withCookies(response, setCookies = []) {
  for (const c of setCookies) response.headers.append('set-cookie', c);
  return response;
}

export async function POST(req) {
  try {
    const { message, confirm } = await req.json();

    // Kill switch: before anything else, including admin tools and pending
    // confirms. Fails open on a Redis error, like the other kill switches.
    if (await isHallieSuspended().catch(() => false)) {
      return NextResponse.json({ reply: OFF_REPLY }, { status: 503 });
    }

    // Chatting with Hallie needs a TJB account (the admin session counts).
    if (!(await hasTjbAccess())) {
      return NextResponse.json(NEED_ACCOUNT, { status: 401 });
    }

    // Wiping the chat does not wait on the model. She was refusing this
    // ("the platform manages the log") and the browser then saved it back.
    if (typeof message === 'string' && isChatWipe(message)) {
      const conn = await connection();
      if (conn.state === 'connected') await deleteHallieChat(conn.identity).catch(() => {});
      const reply = conn.state === 'connected'
        ? 'Done. This chat is wiped, including the copy saved to your TikTok account.'
        : 'Done. This chat is wiped on this device.';
      return NextResponse.json({ reply, chatDeleted: true });
    }

    // Admin tools only exist for a logged-in admin session (password +
    // authenticator code). Anyone else never gets them, whatever they say.
    const admin = await isAdminSessionValid(await cookies());

    // Confirm tap on a pending admin change: signed for the admin identity,
    // and it only runs while the admin session is still valid.
    if (confirm !== undefined) {
      const adminPending = verifyPendingAction(confirm, ADMIN_IDENTITY);
      if (!adminPending.error || adminPending.error === 'expired') {
        if (adminPending.error === 'expired') {
          return NextResponse.json({ reply: 'That confirmation expired. Ask me again and I will set it up fresh.' }, { status: 400 });
        }
        if (!admin) {
          return NextResponse.json({ reply: 'Your admin session expired, so I did not run that. Log in again with the button below and ask me again.', adminLogin: true }, { status: 401 });
        }
        const done = await runConfirmed(adminPending, ADMIN_TOOLS);
        if (adminPending.tool === '__batch') {
          for (const item of done.results ?? []) {
            await logAdminAction(item.tool, item.args, item.ok ? {} : { error: true });
          }
        } else {
          await logAdminAction(adminPending.tool, adminPending.args, done.ok ? {} : { error: true });
        }
        const body = { reply: done.reply };
        if (done.adminLogin) body.adminLogin = true;
        return NextResponse.json(body);
      }
    }

    // Confirm tap on a pending change from the tool-enabled path: run
    // exactly the signed action, only for the same connected account.
    if (confirm !== undefined) {
      const conn = await connection();
      if (conn.state !== 'connected') {
        return NextResponse.json({ reply: connectionReply('not_connected'), connect: true }, { status: 401 });
      }
      const verified = verifyPendingAction(confirm, conn.identity);
      if (verified.error) {
        const reply = verified.error === 'expired'
          ? 'That confirmation expired. Ask me again and I will set it up fresh.'
          : "I couldn't confirm that action. Make sure your TikTok account is still connected and ask me again.";
        return NextResponse.json({ reply }, { status: 400 });
      }
      const result = await runConfirmed(verified);
      const body = { reply: result.reply };
      if (result.connect) body.connect = true;
      if (result.disconnected) body.disconnected = true;
      return withCookies(NextResponse.json(body), result.setCookies);
    }

    return NextResponse.json({ reply: LOCAL_REPLY, local: true }, { status: 410 });
  } catch (err) {
    return NextResponse.json({ reply: ERROR_REPLY }, { status: 502 });
  }
}
