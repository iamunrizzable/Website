import nodemailer from 'nodemailer';

// Comment/author/video-id text reaching this file can be fully attacker-
// controlled (any TikTok commenter, or any caller of the unauthenticated
// POST /api/moderate scoring endpoint). Escape everything interpolated into
// the HTML email body — `&` must be escaped first so it doesn't double-
// escape the entities produced by the other replacements.
function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Subject is a header, not HTML — strip CRLF instead of HTML-escaping so a
// comment/username containing newlines can't fold in extra mail headers.
function sanitizeHeader(value) {
  return String(value ?? '').replace(/[\r\n]+/g, ' ');
}

function getTransporter() {
  return nodemailer.createTransport({
    // Always iCloud: these credentials are an iCloud login, so they must not
    // be sent to whatever SMTP_HOST holds (it once pointed at another provider).
    host: 'smtp.mail.me.com',
    port: 587,
    secure: false,
    auth: {
      user: process.env.ICLOUD_EMAIL_ADDRESS,
      pass: process.env.ICLOUD_APP_PASSWORD,
    },
  });
}

export async function sendModerationAlert({ type, content, author, score, flags, videoId, videoCaption, videoUrl, suggestedReply }) {
  if (!process.env.ICLOUD_EMAIL_ADDRESS || !process.env.ICLOUD_APP_PASSWORD) {
    console.warn('[alerts] Email not configured — skipping alert.');
    return;
  }

  const isMinor = flags.includes('potential_minor');
  const safeAuthor = author ? sanitizeHeader(author).replace(/[^\w.\-]/g, '') : null;
  const profileUrl = safeAuthor ? `https://www.tiktok.com/@${encodeURIComponent(safeAuthor)}` : null;

  const subject = isMinor
    ? `🚨 [MINOR DETECTED] Block @${sanitizeHeader(author)} — comment auto-hidden`
    : `[TJB Moderation] ${sanitizeHeader(flags.join(', '))} flagged — score ${score}/100`;

  const minorBanner = isMinor ? `
    <div style="background:#fef2f2;border:2px solid #ef4444;border-radius:8px;padding:16px;margin-bottom:20px">
      <p style="color:#b91c1c;font-weight:700;font-size:16px;margin:0 0 8px">
        🚨 Potential Minor Detected — Action Required
      </p>
      <p style="color:#7f1d1d;margin:0 0 12px;font-size:14px">
        This comment suggests the user may be under 18. Their comment has been automatically hidden.
        You should block this account immediately to prevent them from viewing your content.
      </p>
      ${profileUrl ? `
        <a href="${esc(profileUrl)}" style="display:inline-block;background:#ef4444;color:#fff;text-decoration:none;padding:10px 20px;border-radius:6px;font-weight:700;font-size:14px">
          Block @${esc(author)} on TikTok →
        </a>
      ` : ''}
    </div>
  ` : '';

  const html = `
    <div style="font-family:sans-serif;max-width:600px">
      <h2 style="color:#d946ef;border-bottom:2px solid #a855f7;padding-bottom:8px">
        ⚠️ TJB Moderation Alert
      </h2>
      ${minorBanner}
      <table style="width:100%;border-collapse:collapse;margin-bottom:16px">
        <tr><td style="padding:6px 0;color:#666;width:120px"><strong>Type</strong></td><td>${esc(type)}</td></tr>
        <tr><td style="padding:6px 0;color:#666"><strong>Score</strong></td><td>${esc(score)}/100</td></tr>
        <tr><td style="padding:6px 0;color:#666"><strong>Flags</strong></td><td>${esc(flags.join(', '))}</td></tr>
        ${author ? `<tr><td style="padding:6px 0;color:#666"><strong>Author</strong></td><td>${esc(author)}</td></tr>` : ''}
        ${videoCaption || videoId ? `<tr><td style="padding:6px 0;color:#666"><strong>Video</strong></td><td>${videoUrl ? `<a href="${esc(videoUrl)}">${esc(videoCaption || videoId)}</a>` : esc(videoCaption || videoId)}</td></tr>` : ''}
      </table>
      <p style="color:#444;font-weight:600">Flagged Content:</p>
      <blockquote style="border-left:4px solid #a855f7;margin:0;padding:10px 16px;background:#faf5ff;color:#333;border-radius:0 8px 8px 0">
        ${esc(content)}
      </blockquote>
      ${suggestedReply ? `
        <p style="color:#444;font-weight:600;margin-top:16px">Suggested Reply:</p>
        <blockquote style="border-left:4px solid #10b981;margin:0;padding:10px 16px;background:#f0fdf4;color:#333;border-radius:0 8px 8px 0">
          ${esc(suggestedReply)}
        </blockquote>
      ` : ''}
      <p style="font-size:11px;color:#999;margin-top:24px">
        Sent by TJB Moderation · tjbmanagementinc.com
      </p>
    </div>
  `;

  await getTransporter().sendMail({
    from: `"TJB Moderation" <${process.env.ICLOUD_EMAIL_ADDRESS}>`,
    to: 'tyler@tjbmanagementinc.com',
    subject,
    html,
  });
}

// Hallie's "notify Tyler" for a blocked access attempt in the chat (see
// lib/hallie-audit.js). Same mailbox and recipient as moderation alerts.
export async function sendSecurityAlert({ t, kinds, surface, ip, preview }) {
  if (!process.env.ICLOUD_EMAIL_ADDRESS || !process.env.ICLOUD_APP_PASSWORD) {
    console.warn('[alerts] Email not configured — skipping security alert.');
    return;
  }
  const what = sanitizeHeader((kinds ?? []).join(', ')) || 'attempt';
  await getTransporter().sendMail({
    from: `"Hallie Security" <${process.env.ICLOUD_EMAIL_ADDRESS}>`,
    to: 'tyler@tjbmanagementinc.com',
    subject: `[Hallie] Blocked access attempt in chat (${what})`,
    html: `
      <div style="font-family:system-ui,sans-serif;max-width:560px">
        <p>Someone in the website chat tried to get at something only you can ask for. I did not go along with it.</p>
        <p><strong>What:</strong> ${esc(what)}<br>
        <strong>When:</strong> ${esc(t)}<br>
        <strong>Where:</strong> ${esc(surface)}<br>
        <strong>Visitor ID (from their IP):</strong> ${esc(ip)}</p>
        <p><strong>Message excerpt:</strong></p>
        <blockquote style="border-left:3px solid #a855f7;margin:0;padding:8px 12px;color:#334155">${esc(preview)}</blockquote>
        <p style="color:#64748b;font-size:12px">You get at most one of these per visitor per hour, ten a day. The full log is in the admin panel under Hallie Memory.</p>
      </div>`,
  });
}
