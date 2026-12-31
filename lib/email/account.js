import nodemailer from 'nodemailer';

// Account and sign-in emails (codes, "you already have an account"). Each is
// sent as branded HTML plus a plain-text copy. Nothing a visitor typed is
// ever put into the HTML.
// Sender: iCloud first (ICLOUD_EMAIL_ADDRESS + ICLOUD_APP_PASSWORD, sent from
// that address). Only if iCloud is not configured does it fall back to a
// company SMTP host (SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_FROM). A host,
// user and password always travel together, so one provider is never sent
// the other's login.
function viaICloud() {
  return !!(process.env.ICLOUD_EMAIL_ADDRESS && process.env.ICLOUD_APP_PASSWORD);
}

function viaCompany() {
  return !viaICloud() && !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function transporter() {
  if (viaCompany()) {
    return nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT ?? '465'),
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : parseInt(process.env.SMTP_PORT ?? '465') === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  return nodemailer.createTransport({
    host: 'smtp.mail.me.com',
    port: 587,
    secure: false,
    auth: { user: process.env.ICLOUD_EMAIL_ADDRESS, pass: process.env.ICLOUD_APP_PASSWORD },
  });
}

function fromAddress() {
  if (viaCompany() && process.env.SMTP_FROM) {
    return process.env.SMTP_FROM.includes('<') ? process.env.SMTP_FROM : `"TJB Management" <${process.env.SMTP_FROM}>`;
  }
  return `"TJB Management" <${process.env.ICLOUD_EMAIL_ADDRESS}>`;
}

export function accountEmailConfigured() {
  return viaCompany() || !!(process.env.ICLOUD_EMAIL_ADDRESS && process.env.ICLOUD_APP_PASSWORD);
}

// TJB Management branded email: the homepage logo background (public/email-bg.jpg,
// made from public/bg-main.jpeg) behind a dark card, purple heading, cyan code.
// Colors follow the site (never white). Only digits or fixed text are put
// into the HTML, so nothing a visitor typed ever reaches the markup.
function branded({ heading, intro, code, outro }) {
  const codeBlock = code
    ? `<div style="margin:26px 0;padding:18px 8px;text-align:center;background:#020617;border:2px solid #22d3ee;border-radius:12px;font-family:'SF Mono',Menlo,Consolas,monospace;font-size:42px;font-weight:700;letter-spacing:10px;color:#a5f3fc;">${code}</div>`
    : '';
  // Solid colors only: a picture behind the text made it faint in the Gmail app.
  // The flat gradient stops mail apps from recoloring the dark background.
  const solid = 'background:#0f172a;background-image:linear-gradient(#0f172a,#0f172a);';
  return `<!doctype html><html style="background:#0f172a;color-scheme:dark only;"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark only"><meta name="supported-color-schemes" content="dark only">
<style>:root{color-scheme:dark only;supported-color-schemes:dark only;}body{background:#0f172a !important;}</style>
</head><body style="margin:0;padding:0;background:#0f172a;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#0f172a" style="${solid}"><tr><td align="center" style="padding:44px 22px 36px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
<tr><td style="padding:0 0 6px;text-align:center;font-size:28px;font-weight:700;color:#e9d5ff;">TJB Management</td></tr>
<tr><td style="padding:0 0 4px;text-align:center;font-size:15px;color:#67e8f9;">${heading}</td></tr>
<tr><td style="padding:18px 0 0;font-size:16px;line-height:1.5;color:#ede9fe;">${intro}${codeBlock}</td></tr>
<tr><td style="padding:0 0 28px;font-size:14px;line-height:1.5;color:#ddd6fe;">${outro}</td></tr>
<tr><td style="text-align:center;font-size:12px;color:#c4b5fd;">\u00a9 2026 TJB Management Inc.</td></tr>
</table>
</td></tr></table></body></html>`;
}

async function send(to, subject, text, html) {
  if (!accountEmailConfigured()) throw new Error('Email is not set up yet.');
  try {
    await transporter().sendMail({
      from: fromAddress(),
      to,
      subject,
      text,
      html,
    });
  } catch (error) {
    // Never log the password or the recipient.
    const user = (viaCompany() ? process.env.SMTP_USER : process.env.ICLOUD_EMAIL_ADDRESS) || '';
    console.error('[account-email] send failed:', JSON.stringify({
      provider: viaCompany() ? 'company' : 'icloud',
      login: user.replace(/^(.{2})[^@]*/, '$1***'),
      code: error?.code,
      responseCode: error?.responseCode,
      command: error?.command,
      message: String(error?.message ?? '').slice(0, 200),
    }));
    throw error;
  }
}

export function sendVerificationCode(to, code) {
  return send(
    to,
    'Your TJB account verification code',
    `Your TJB account verification code is ${code}.\n\nIt works for 15 minutes. If you did not sign up, ignore this email.`,
    branded({ heading: 'Verify your email', intro: 'Enter this code to finish creating your TJB account.', code, outro: 'It works for 15 minutes. If you did not sign up, ignore this email.' }),
  );
}

export function sendAlreadyHaveAccount(to) {
  return send(
    to,
    'You already have a TJB account',
    'Someone tried to sign up for a TJB account with this email, but it already has one. If that was you, sign in instead. If it was not you, you can ignore this email.',
    branded({ heading: 'You already have an account', intro: 'Someone tried to sign up for a TJB account with this email, but it already has one. If that was you, sign in instead.', code: null, outro: 'If it was not you, you can ignore this email.' }),
  );
}

export function sendCode(to, purpose, code) {
  return send(
    to,
    `Your ${purpose} code`,
    `Your ${purpose} code is ${code}.\n\nIt works for 10 minutes. If you did not ask for it, ignore this email and consider changing your password.`,
    branded({ heading: purpose, intro: `Enter this code to continue. It is your ${purpose} code.`, code, outro: 'It works for 10 minutes. If you did not ask for it, ignore this email and consider changing your password.' }),
  );
}

// Usernames are limited to letters, numbers, periods and underscores, so one is safe in HTML.
export function sendUsername(to, username) {
  return send(
    to,
    'Your TJB account username',
    `Your TJB account username is ${username}.\n\nIf you did not ask for it, you can ignore this email.`,
    branded({ heading: 'Your username', intro: `Your TJB account username is <strong>${username}</strong>.`, code: null, outro: 'If you did not ask for it, you can ignore this email.' }),
  );
}

// A reply somebody reported in the app. The reply goes in the plain text only, never into HTML.
export function sendReplyReport(username, reply) {
  return send(
    'support@tjbmanagementinc.com',
    'Reported Hallie reply',
    `The TJB account "${username}" reported this Hallie reply in the app:\n\n${reply}`,
  );
}
