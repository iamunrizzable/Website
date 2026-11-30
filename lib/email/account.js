import nodemailer from 'nodemailer';

// Account emails (verification code, "you already have an account").
// Plain text only: nothing the visitor typed is put into an HTML body.
function transporter() {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST ?? 'smtp.mail.me.com',
    port: parseInt(process.env.SMTP_PORT ?? '587'),
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: process.env.ICLOUD_EMAIL_ADDRESS, pass: process.env.ICLOUD_APP_PASSWORD },
  });
}

export function accountEmailConfigured() {
  return !!(process.env.ICLOUD_EMAIL_ADDRESS && process.env.ICLOUD_APP_PASSWORD);
}

async function send(to, subject, text) {
  if (!accountEmailConfigured()) throw new Error('Email is not set up yet.');
  await transporter().sendMail({
    from: `"Hallie" <${process.env.ICLOUD_EMAIL_ADDRESS}>`,
    to,
    subject,
    text,
  });
}

export function sendVerificationCode(to, code) {
  return send(to, 'Your TJB account verification code', `Your TJB account verification code is ${code}.\n\nIt works for 15 minutes. If you did not sign up, ignore this email.`);
}

export function sendAlreadyHaveAccount(to) {
  return send(to, 'You already have a TJB account', 'Someone tried to sign up for a TJB account with this email, but it already has one. If that was you, sign in instead. If it was not you, you can ignore this email.');
}

export function sendCode(to, purpose, code) {
  return send(to, `Your ${purpose} code`, `Your ${purpose} code is ${code}.\n\nIt works for 10 minutes. If you did not ask for it, ignore this email and consider changing your password.`);
}
