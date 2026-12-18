import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, unlinkSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-for-otp';
process.env.TEST_DB_PATH = 'data/test-auth-otp.db';
process.env.AUTH_OTP_RESEND_MS = '0';
// Les scénarios enchaînent beaucoup d'appels depuis 127.0.0.1 : on neutralise
// les plafonds de route ici. Les limites elles-mêmes sont testées séparément.
process.env.AUTH_RATE_LIMIT_MAX = '10000';
process.env.AUTH_OTP_RATE_LIMIT_MAX = '10000';
delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;
delete process.env.SMTP_URL;
delete process.env.SMTP_HOST;

const { migrate, run, get, closeDb } = await import('../server/db/connection.js');
const { createApp } = await import('../server/app.js');
const { shouldEchoOtp } = await import('../server/lib/otp.js');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dbFile = join(root, process.env.TEST_DB_PATH);

function listen(app) {
  return new Promise((resolve, reject) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, base: `http://127.0.0.1:${port}` });
    });
    server.on('error', reject);
  });
}

async function jsonFetch(base, path, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, headers: res.headers };
}

function wrongCode(code) {
  return code === '000000' ? '111111' : '000000';
}

describe('Auth — email + OTP', () => {
  let server;
  let base;
  let marieSessionToken;

  before(async () => {
    mkdirSync(join(root, 'data'), { recursive: true });
    if (existsSync(dbFile)) unlinkSync(dbFile);
    await migrate();
    const app = createApp();
    ({ server, base } = await listen(app));
  });

  after(async () => {
    if (server) {
      await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
    }
    await closeDb();
  });

  async function register(body) {
    return jsonFetch(base, '/api/auth/register', { method: 'POST', body });
  }

  async function login(body) {
    return jsonFetch(base, '/api/auth/login', { method: 'POST', body });
  }

  async function verifyOtp(body) {
    return jsonFetch(base, '/api/auth/verify-otp', { method: 'POST', body });
  }

  it('refuse une inscription sans email', async () => {
    const { status, data } = await register({ username: 'noemail', password: 'secret1' });
    assert.equal(status, 400);
    assert.match(data.error, /mail/i);
  });

  it('inscrit, exige un OTP et renvoie un code de test en mode test', async () => {
    const registered = await register({
      username: 'marie',
      password: 'secret1',
      email: 'Marie@Example.com',
    });
    assert.equal(registered.status, 201, registered.data.error);
    assert.equal(registered.data.needsOtp, true);
    assert.equal(registered.data.channel, 'email');
    assert.ok(registered.data.otpToken);
    assert.match(registered.data.devOtp, /^\d{6}$/);
    assert.equal(registered.data.emailMasked, 'm***@example.com');
    assert.ok(!('password_hash' in registered.data));

    const stored = await get('SELECT email, email_verified FROM users WHERE username = ?', ['marie']);
    assert.equal(stored.email, 'marie@example.com');
    assert.equal(Number(stored.email_verified), 0);
  });

  it('refuse un mauvais code puis accepte le bon', async () => {
    const registered = await login({ username: 'marie', password: 'secret1' });
    assert.equal(registered.status, 200, registered.data.error);

    const bad = await verifyOtp({
      otpToken: registered.data.otpToken,
      code: wrongCode(registered.data.devOtp),
    });
    assert.equal(bad.status, 400);

    const ok = await verifyOtp({
      otpToken: registered.data.otpToken,
      code: registered.data.devOtp,
    });
    assert.equal(ok.status, 200, ok.data.error);
    assert.ok(ok.data.token);
    assert.equal(ok.data.user.email, 'marie@example.com');
    assert.equal(ok.data.user.emailVerified, true);
    assert.ok(!('password_hash' in ok.data.user));
    marieSessionToken = ok.data.token;
  });

  it('refuse un email déjà utilisé', async () => {
    const { status, data } = await register({
      username: 'other',
      password: 'secret1',
      email: 'MARIE@example.com',
    });
    assert.equal(status, 409);
    assert.match(data.error, /mail/i);
  });

  it('refuse un pseudo déjà utilisé, même avec une casse différente', async () => {
    const { status, data } = await register({
      username: 'MARIE',
      password: 'secret1',
      email: 'other@example.com',
    });
    assert.equal(status, 409);
    assert.match(data.error, /pseudo/i);
  });

  it('connecte par pseudo puis OTP', async () => {
    const step1 = await login({ username: 'MARIE', password: 'secret1' });
    assert.equal(step1.status, 200, step1.data.error);
    assert.equal(step1.data.needsOtp, true);
    assert.ok(step1.data.devOtp);

    const step2 = await verifyOtp({
      otpToken: step1.data.otpToken,
      code: step1.data.devOtp,
    });
    assert.equal(step2.status, 200, step2.data.error);
    assert.ok(step2.data.token);
  });

  it('connecte par email puis OTP', async () => {
    const step1 = await login({ email: 'MARIE@EXAMPLE.COM', password: 'secret1' });
    assert.equal(step1.status, 200, step1.data.error);
    assert.equal(step1.data.needsOtp, true);

    const step2 = await verifyOtp({
      otpToken: step1.data.otpToken,
      code: step1.data.devOtp,
    });
    assert.equal(step2.status, 200, step2.data.error);
    assert.ok(step2.data.token);
  });

  it('renvoie un message générique pour un mauvais mot de passe', async () => {
    const known = await login({ username: 'marie', password: 'mauvais' });
    const unknown = await login({ username: 'inconnu', password: 'mauvais' });
    assert.equal(known.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(known.data.error, 'Identifiants incorrects');
    assert.equal(unknown.data.error, 'Identifiants incorrects');
  });

  it('renvoie un nouveau code différent', async () => {
    const step1 = await login({ username: 'marie', password: 'secret1' });
    assert.equal(step1.status, 200, step1.data.error);

    const resent = await jsonFetch(base, '/api/auth/resend-otp', {
      method: 'POST',
      body: { otpToken: step1.data.otpToken },
    });
    assert.equal(resent.status, 200, resent.data.error);
    assert.ok(resent.data.devOtp);
    assert.notEqual(resent.data.devOtp, step1.data.devOtp);
    assert.ok(resent.data.otpToken);

    const verified = await verifyOtp({
      otpToken: resent.data.otpToken,
      code: resent.data.devOtp,
    });
    assert.equal(verified.status, 200, verified.data.error);
  });

  it('bloque un renvoi trop rapide avec retryAfter', async () => {
    const previous = process.env.AUTH_OTP_RESEND_MS;
    process.env.AUTH_OTP_RESEND_MS = '30000';
    try {
      const step1 = await login({ username: 'marie', password: 'secret1' });
      assert.equal(step1.status, 200, step1.data.error);

      const resent = await jsonFetch(base, '/api/auth/resend-otp', {
        method: 'POST',
        body: { otpToken: step1.data.otpToken },
      });
      assert.equal(resent.status, 429);
      assert.ok(resent.data.retryAfter > 0);
      assert.match(resent.data.error, /Attends/i);
    } finally {
      process.env.AUTH_OTP_RESEND_MS = previous;
    }
  });

  it('refuse un code expiré', async () => {
    const step1 = await login({ username: 'marie', password: 'secret1' });
    assert.equal(step1.status, 200, step1.data.error);

    await run(
      "UPDATE email_otps SET expires_at = ? WHERE email = ? AND purpose = 'login'",
      [new Date(Date.now() - 60_000).toISOString(), 'marie@example.com']
    );

    const expired = await verifyOtp({
      otpToken: step1.data.otpToken,
      code: step1.data.devOtp,
    });
    assert.equal(expired.status, 400);
    assert.match(expired.data.error, /expir/i);
  });

  it('invalide le code après 5 tentatives', async () => {
    const step1 = await login({ username: 'marie', password: 'secret1' });
    assert.equal(step1.status, 200, step1.data.error);

    let last;
    for (let i = 0; i < 5; i += 1) {
      last = await verifyOtp({
        otpToken: step1.data.otpToken,
        code: wrongCode(step1.data.devOtp),
      });
      assert.equal(last.status, 400);
    }
    assert.match(last.data.error, /tentatives/i);

    const afterInvalidation = await verifyOtp({
      otpToken: step1.data.otpToken,
      code: step1.data.devOtp,
    });
    assert.equal(afterInvalidation.status, 400);

    const rows = await get(
      "SELECT COUNT(*) AS n FROM email_otps WHERE email = ? AND purpose = 'login'",
      ['marie@example.com']
    );
    assert.equal(Number(rows.n), 0);
  });

  it('vérifie un email inconnu puis crée le compte avec emailToken', async () => {
    const sent = await jsonFetch(base, '/api/auth/send-otp', {
      method: 'POST',
      body: { email: 'otpflow@example.com' },
    });
    assert.equal(sent.status, 200, sent.data.error);
    assert.equal(sent.data.ok, true);
    assert.match(sent.data.devOtp, /^\d{6}$/);
    assert.equal(sent.data.emailMasked, 'o***@example.com');

    const bad = await verifyOtp({
      email: 'otpflow@example.com',
      otp: wrongCode(sent.data.devOtp),
    });
    assert.equal(bad.status, 400);

    const verified = await verifyOtp({
      email: 'otpflow@example.com',
      otp: sent.data.devOtp,
    });
    assert.equal(verified.status, 200, verified.data.error);
    assert.equal(verified.data.needsProfile, true);
    assert.ok(verified.data.emailToken);

    const created = await register({
      username: 'otpflow',
      password: 'secret1',
      email: 'otpflow@example.com',
      emailToken: verified.data.emailToken,
    });
    assert.equal(created.status, 201, created.data.error);
    assert.ok(created.data.token);
    assert.equal(created.data.user.emailVerified, true);

    const duplicate = await register({
      username: 'otpflow2',
      password: 'secret1',
      email: 'otpflow@example.com',
    });
    assert.equal(duplicate.status, 409);
  });

  it('connecte un compte existant via send-otp + verify-otp', async () => {
    const sent = await jsonFetch(base, '/api/auth/send-otp', {
      method: 'POST',
      body: { email: 'marie@example.com' },
    });
    assert.equal(sent.status, 200, sent.data.error);
    assert.ok(sent.data.devOtp);

    const verified = await verifyOtp({
      email: 'marie@example.com',
      otp: sent.data.devOtp,
    });
    assert.equal(verified.status, 200, verified.data.error);
    assert.ok(verified.data.token);
    assert.equal(verified.data.user.email, 'marie@example.com');
  });

  it('protège GET /me', async () => {
    const anonymous = await jsonFetch(base, '/api/auth/me');
    assert.equal(anonymous.status, 401);

    const me = await jsonFetch(base, '/api/auth/me', { token: marieSessionToken });
    assert.equal(me.status, 200, me.data.error);
    assert.equal(me.data.username, 'marie');
    assert.equal(me.data.email, 'marie@example.com');
    assert.ok(!('password_hash' in me.data));
  });

  it('change le mot de passe uniquement avec l’ancien', async () => {
    const registered = await register({
      username: 'pwduser',
      password: 'secret1',
      email: 'pwd@example.com',
    });
    assert.equal(registered.status, 201, registered.data.error);

    const verified = await verifyOtp({
      otpToken: registered.data.otpToken,
      code: registered.data.devOtp,
    });
    assert.equal(verified.status, 200, verified.data.error);

    const bad = await jsonFetch(base, '/api/auth/change-password', {
      method: 'POST',
      token: verified.data.token,
      body: { currentPassword: 'wrong', newPassword: 'secret2' },
    });
    assert.equal(bad.status, 401);

    const ok = await jsonFetch(base, '/api/auth/change-password', {
      method: 'POST',
      token: verified.data.token,
      body: { currentPassword: 'secret1', newPassword: 'secret2' },
    });
    assert.equal(ok.status, 200);

    const oldLogin = await login({ username: 'pwduser', password: 'secret1' });
    assert.equal(oldLogin.status, 401);

    const newLogin = await login({ username: 'pwduser', password: 'secret2' });
    assert.equal(newLogin.status, 200, newLogin.data.error);
    assert.equal(newLogin.data.needsOtp, true);

    const newVerified = await verifyOtp({
      otpToken: newLogin.data.otpToken,
      code: newLogin.data.devOtp,
    });
    assert.equal(newVerified.status, 200, newVerified.data.error);
  });

  it('ne renvoie jamais le hash du mot de passe ni un code en clair', async () => {
    const step1 = await login({ username: 'marie', password: 'secret1' });
    assert.equal(step1.status, 200, step1.data.error);

    const row = await get(
      "SELECT code_hash FROM email_otps WHERE email = ? AND purpose = 'login' ORDER BY id DESC LIMIT 1",
      ['marie@example.com']
    );
    assert.ok(row.code_hash);
    assert.notEqual(row.code_hash, step1.data.devOtp);
    assert.equal(row.code_hash.length, 64);
    assert.ok(!JSON.stringify(step1.data).includes('password_hash'));

    const user = await get('SELECT password_hash FROM users WHERE username = ?', ['marie']);
    assert.ok(user.password_hash.startsWith('$2'));
    assert.ok(!JSON.stringify(step1.data).includes(user.password_hash));

    await verifyOtp({ otpToken: step1.data.otpToken, code: step1.data.devOtp });
  });

  it('ne renvoie jamais devOtp en production simulée', async () => {
    const previousNodeEnv = process.env.NODE_ENV;
    const previousEcho = process.env.AUTH_OTP_ECHO;
    try {
      process.env.NODE_ENV = 'production';
      process.env.AUTH_OTP_ECHO = '1';
      assert.equal(shouldEchoOtp(), false);
    } finally {
      process.env.NODE_ENV = previousNodeEnv;
      process.env.AUTH_OTP_ECHO = previousEcho;
    }

    // Même en mode test, l'écho reste désactivable.
    const previous = process.env.AUTH_OTP_ECHO;
    process.env.AUTH_OTP_ECHO = '0';
    try {
      const step1 = await login({ username: 'marie', password: 'secret1' });
      assert.equal(step1.status, 200, step1.data.error);
      assert.ok(!('devOtp' in step1.data));
    } finally {
      process.env.AUTH_OTP_ECHO = previous;
    }
  });

  it('refuse send-otp sans email valide', async () => {
    const { status, data } = await jsonFetch(base, '/api/auth/send-otp', {
      method: 'POST',
      body: { email: 'pas-un-mail' },
    });
    assert.equal(status, 400);
    assert.match(data.error, /mail/i);
  });

  it('refuse un token OTP invalide ou absent', async () => {
    const noToken = await jsonFetch(base, '/api/auth/change-password', {
      method: 'POST',
      body: { currentPassword: 'x', newPassword: 'secret2' },
    });
    assert.equal(noToken.status, 401);

    const invalid = await verifyOtp({ otpToken: 'pas-un-jwt', code: '123456' });
    assert.equal(invalid.status, 401);
  });
});
