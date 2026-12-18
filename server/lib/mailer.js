const DEFAULT_FROM = 'Matchday <noreply@matchday.app>';

function fromAddress() {
  return process.env.SMTP_FROM?.trim()
    || process.env.MAIL_FROM?.trim()
    || DEFAULT_FROM;
}

export function mailerConfigured() {
  if (process.env.NODE_ENV === 'test') return false;
  return Boolean(process.env.SMTP_URL?.trim() || process.env.SMTP_HOST?.trim());
}

function otpCopy(purpose) {
  if (purpose === 'login') {
    return {
      subject: 'Ton code de connexion Matchday',
      lead: 'Voici le code pour te connecter :',
      textLead: 'Voici ton code de connexion Matchday :',
    };
  }
  return {
    subject: 'Confirme ton compte Matchday',
    lead: 'Voici le code pour confirmer ton compte :',
    textLead: 'Voici ton code de confirmation Matchday :',
  };
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function otpHtml(code, lead) {
  const digits = escapeHtml(String(code).split('').join(' '));
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark">
  <title>Matchday</title>
</head>
<body style="margin:0;padding:24px;background:#080b12;font-family:Nunito,'Segoe UI',Arial,sans-serif;color:#f3f4f6">
  <div style="max-width:420px;margin:0 auto;background:#121722;border:1px solid #243044;border-radius:16px;padding:28px 24px;text-align:center">
    <div style="font-size:22px;font-weight:800;margin-bottom:8px;color:#fff">🏆 Matchday</div>
    <p style="color:#8b93a7;font-size:14px;margin:0 0 20px">${escapeHtml(lead)}</p>
    <div style="font-size:34px;line-height:1.2;letter-spacing:.28em;font-weight:800;color:#2ee6a8;font-family:Consolas,Menlo,monospace;padding:14px 8px;background:#0d1119;border-radius:12px">${digits}</div>
    <p style="color:#6b7280;font-size:12px;line-height:1.5;margin:20px 0 0">Ce code expire dans 10 minutes.<br>Si tu n'es pas à l'origine de cette demande, ignore ce mail.</p>
  </div>
</body>
</html>`;
}

function otpText(code, textLead) {
  return `${textLead}\n\n${code}\n\nCe code expire dans 10 minutes.\nSi tu n'es pas à l'origine de cette demande, ignore ce mail.`;
}

function isLocalSmtp(host, port) {
  const h = String(host || '').toLowerCase();
  return port === 1025 || h === 'localhost' || h === '127.0.0.1';
}

function smtpTransportOptions() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const local = isLocalSmtp(host, port);
  return {
    host,
    port,
    secure: !local && (process.env.SMTP_SECURE === 'true' || port === 465),
    tls: local ? { rejectUnauthorized: false } : undefined,
    auth: process.env.SMTP_USER
      ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' }
      : undefined,
  };
}

/** Utilisé par le mailer et par scripts/test-mail.js (diagnostic Brevo/Mailpit). */
export function describeSmtpConfig() {
  const url = process.env.SMTP_URL?.trim();
  if (url) return { mode: 'url', url: url.replace(/:\/\/[^@]+@/, '://***@') };

  const opts = smtpTransportOptions();
  return {
    mode: 'host',
    host: opts.host || null,
    port: opts.port,
    secure: opts.secure,
    local: isLocalSmtp(opts.host, opts.port),
    user: opts.auth?.user || null,
    hasPassword: Boolean(opts.auth?.pass),
    from: fromAddress(),
  };
}

export async function createSmtpTransporter() {
  const mod = await import('nodemailer');
  const nodemailer = mod.default ?? mod;
  const url = process.env.SMTP_URL?.trim();
  return url
    ? nodemailer.createTransport(url)
    : nodemailer.createTransport(smtpTransportOptions());
}

async function sendViaSmtp(to, subject, html, text) {
  const transporter = await createSmtpTransporter();
  await transporter.sendMail({ from: fromAddress(), to, subject, html, text });
}

/**
 * Envoie un code OTP. Retourne `null` si SMTP n'est pas configuré : l'appelant
 * décide alors du comportement (log en dev, erreur claire en production).
 */
export async function sendOtpEmail(email, code, purpose) {
  if (!mailerConfigured()) return null;

  const copy = otpCopy(purpose);
  await sendViaSmtp(
    email,
    copy.subject,
    otpHtml(code, copy.lead),
    otpText(code, copy.textLead)
  );
  return 'email';
}

export async function sendTestEmail(to) {
  if (!mailerConfigured()) {
    throw new Error('SMTP non configuré (SMTP_HOST/SMTP_URL manquant dans .env)');
  }
  const subject = 'Matchday — test SMTP';
  const html = otpHtml('000000', 'Ceci est un email de test (script test-mail.js), pas un vrai code.');
  const text = 'Email de test Matchday — SMTP fonctionnel.';
  await sendViaSmtp(to, subject, html, text);
}
