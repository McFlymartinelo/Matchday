import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, unlinkSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-for-preprod';
process.env.TEST_DB_PATH = 'data/test-preprod.db';
process.env.AUTH_RATE_LIMIT_MAX = '10000';
process.env.AUTH_OTP_RATE_LIMIT_MAX = '10000';
process.env.PREPROD = 'true';
process.env.PREPROD_GATE_PASSWORD = 'porte-preprod-test';
process.env.PREPROD_ALLOWED_EMAILS = 'alice_preprod';

const { migrate, run, closeDb } = await import('../server/db/connection.js');
const { createApp } = await import('../server/app.js');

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

async function gateCookie(base) {
  const res = await fetch(`${base}/__preprod_gate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ password: process.env.PREPROD_GATE_PASSWORD }).toString(),
    redirect: 'manual',
  });
  assert.equal(res.status, 303);
  const setCookie = res.headers.get('set-cookie');
  assert.ok(setCookie && setCookie.includes('matchday_preprod_gate='));
  return setCookie.split(';')[0];
}

async function api(base, path, { method = 'GET', cookie, token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (cookie) headers.Cookie = cookie;
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data, headers: res.headers };
}

describe('Préproduction — porte d’entrée et allowlist', () => {
  let server;
  let base;
  let cookie;

  before(async () => {
    mkdirSync(join(root, 'data'), { recursive: true });
    if (existsSync(dbFile)) unlinkSync(dbFile);
    await migrate();

    const hash = await bcrypt.hash('secret1', 10);
    await run(
      'INSERT INTO users (username, password_hash, display_name, email) VALUES (?, ?, ?, ?)',
      ['alice_preprod', hash, 'Alice', 'alice@example.test']
    );
    await run(
      'INSERT INTO users (username, password_hash, display_name, email) VALUES (?, ?, ?, ?)',
      ['bob_preprod', hash, 'Bob', 'bob@example.test']
    );

    const app = createApp();
    ({ server, base } = await listen(app));
    cookie = await gateCookie(base);
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await closeDb();
  });

  it('sert la page de porte sans cookie et bloque l’API', async () => {
    const page = await fetch(`${base}/`, { headers: { Accept: 'text/html' } });
    assert.equal(page.status, 200);
    assert.match(await page.text(), /__preprod_gate/);

    const apiRes = await api(base, '/api/groups');
    assert.equal(apiRes.status, 401);
    assert.equal(apiRes.data.error, 'Préproduction verrouillée');
  });

  it('refuse un mauvais mot de passe de porte', async () => {
    const res = await fetch(`${base}/__preprod_gate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ password: 'mauvais' }).toString(),
    });
    assert.equal(res.status, 401);
    assert.equal(res.headers.get('set-cookie'), null);
  });

  it('ouvre l’app avec un cookie de porte valide et marque noindex', async () => {
    const res = await fetch(`${base}/`, {
      headers: { Accept: 'text/html', Cookie: cookie },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex, nofollow, noarchive');
    assert.match(await res.text(), /<!doctype html>/i);
  });

  it('n’autorise que les comptes de la allowlist à se connecter', async () => {
    const bob = await api(base, '/api/auth/login', {
      method: 'POST',
      cookie,
      body: { username: 'bob_preprod', password: 'secret1' },
    });
    assert.equal(bob.status, 403);

    const alice = await api(base, '/api/auth/login', {
      method: 'POST',
      cookie,
      body: { username: 'alice_preprod', password: 'secret1' },
    });
    assert.equal(alice.status, 200);
    assert.ok(alice.data.needsOtp);

    // Un compte sans email (connexion directe) hors allowlist est refusé aussi.
    await run(
      'INSERT INTO users (username, password_hash, display_name) VALUES (?, ?, ?)',
      ['charlie_preprod', await bcrypt.hash('secret1', 10), 'Charlie']
    );
    const charlie = await api(base, '/api/auth/login', {
      method: 'POST',
      cookie,
      body: { username: 'charlie_preprod', password: 'secret1' },
    });
    assert.equal(charlie.status, 403);
  });
});
