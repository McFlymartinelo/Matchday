import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, unlinkSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-jwt-secret-for-api';
process.env.TEST_DB_PATH = 'data/test-api-security.db';
process.env.AUTH_RATE_LIMIT_MAX = '10000';
process.env.AUTH_OTP_RATE_LIMIT_MAX = '10000';
delete process.env.TURSO_DATABASE_URL;
delete process.env.TURSO_AUTH_TOKEN;

const { migrate, run, get, closeDb } = await import('../server/db/connection.js');
const { seedCompetitions } = await import('../server/db/seed.js');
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

async function jsonFetch(base, path, { method = 'GET', token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

describe('API — membership, pronos verrouillés, reset public', () => {
  let server;
  let base;
  let userA;
  let groupId;
  let openMatchId;
  let lockedMatchId;

  before(async () => {
    mkdirSync(join(root, 'data'), { recursive: true });
    if (existsSync(dbFile)) unlinkSync(dbFile);
    await migrate();
    await seedCompetitions();

    const hash = await bcrypt.hash('secret1', 10);
    const a = await run(
      'INSERT INTO users (username, password_hash, display_name) VALUES (?, ?, ?)',
      ['alice_api', hash, 'Alice']
    );
    userA = { id: Number(a.lastInsertRowid), username: 'alice_api' };
    await run(
      'INSERT INTO users (username, password_hash, display_name) VALUES (?, ?, ?)',
      ['bob_api', hash, 'Bob']
    );

    const comp = await get("SELECT id FROM competitions WHERE code = 'L1'");
    const g = await run(
      'INSERT INTO groups (name, invite_code, admin_id) VALUES (?, ?, ?)',
      ['Groupe API', 'APISEC1', userA.id]
    );
    groupId = Number(g.lastInsertRowid);
    await run('INSERT INTO group_members (group_id, user_id) VALUES (?, ?)', [groupId, userA.id]);
    await run('INSERT INTO group_competitions (group_id, competition_id) VALUES (?, ?)', [groupId, comp.id]);

    const future = new Date(Date.now() + 86400000).toISOString();
    const past = new Date(Date.now() - 86400000).toISOString();
    const open = await run(
      `INSERT INTO matches (bsd_event_id, competition_id, home_team_name, away_team_name, status, matchday, kickoff_at, season)
       VALUES (?, ?, 'PSG', 'OM', 'scheduled', 1, ?, '2025-2026')`,
      [-91001, comp.id, future]
    );
    const locked = await run(
      `INSERT INTO matches (bsd_event_id, competition_id, home_team_name, away_team_name, status, matchday, kickoff_at, season)
       VALUES (?, ?, 'Lyon', 'Nice', 'scheduled', 1, ?, '2025-2026')`,
      [-91002, comp.id, past]
    );
    openMatchId = Number(open.lastInsertRowid);
    lockedMatchId = Number(locked.lastInsertRowid);

    const app = createApp();
    ({ server, base } = await listen(app));
  });

  after(async () => {
    if (server) {
      await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
    }
    await closeDb();
  });

  async function login(username) {
    const { status, data } = await jsonFetch(base, '/api/auth/login', {
      method: 'POST',
      body: { username, password: 'secret1' },
    });
    assert.equal(status, 200, data.error);
    return data.token;
  }

  it('refuse le reset de mot de passe public', async () => {
    const { status } = await jsonFetch(base, '/api/auth/reset-password', {
      method: 'POST',
      body: { username: 'alice_api', password: 'hacked1' },
    });
    assert.ok(status === 404 || status === 401 || status === 403);
  });

  it('refuse l’accès aux matchs d’un groupe dont on n’est pas membre', async () => {
    const token = await login('bob_api');
    const { status, data } = await jsonFetch(base, `/api/groups/${groupId}/matches`, { token });
    assert.equal(status, 403);
    assert.match(data.error, /Accès refusé/i);
  });

  it('refuse un pronostic sur un match déjà commencé', async () => {
    const token = await login('alice_api');
    const { status, data } = await jsonFetch(base, `/api/groups/${groupId}/predictions`, {
      method: 'POST',
      token,
      body: { matchId: lockedMatchId, homeScore: 1, awayScore: 0 },
    });
    assert.equal(status, 400);
    assert.match(data.error, /verrouillé/i);
  });

  it('accepte un pronostic sur un match encore ouvert', async () => {
    const token = await login('alice_api');
    const { status, data } = await jsonFetch(base, `/api/groups/${groupId}/predictions`, {
      method: 'POST',
      token,
      body: { matchId: openMatchId, homeScore: 2, awayScore: 1 },
    });
    assert.equal(status, 200);
    assert.equal(data.ok, true);
  });

  it('change le mot de passe uniquement avec l’ancien', async () => {
    const token = await login('alice_api');
    const bad = await jsonFetch(base, '/api/auth/change-password', {
      method: 'POST',
      token,
      body: { currentPassword: 'wrong', newPassword: 'secret2' },
    });
    assert.equal(bad.status, 401);

    const ok = await jsonFetch(base, '/api/auth/change-password', {
      method: 'POST',
      token,
      body: { currentPassword: 'secret1', newPassword: 'secret2' },
    });
    assert.equal(ok.status, 200);

    const oldLogin = await jsonFetch(base, '/api/auth/login', {
      method: 'POST',
      body: { username: 'alice_api', password: 'secret1' },
    });
    assert.equal(oldLogin.status, 401);

    const newLogin = await jsonFetch(base, '/api/auth/login', {
      method: 'POST',
      body: { username: 'alice_api', password: 'secret2' },
    });
    assert.equal(newLogin.status, 200);

    await run('UPDATE users SET password_hash = ? WHERE id = ?', [
      await bcrypt.hash('secret1', 10),
      userA.id,
    ]);
  });

  it('protège /api/auth/me et n’expose jamais le hash', async () => {
    const anonymous = await jsonFetch(base, '/api/auth/me');
    assert.equal(anonymous.status, 401);

    const token = await login('alice_api');
    const me = await jsonFetch(base, '/api/auth/me', { token });
    assert.equal(me.status, 200, me.data.error);
    assert.equal(me.data.username, 'alice_api');
    assert.ok(!('password_hash' in me.data));
  });

  it('renvoie le même message pour un compte inconnu et un mauvais mot de passe', async () => {
    const unknown = await jsonFetch(base, '/api/auth/login', {
      method: 'POST',
      body: { username: 'personne', password: 'secret1' },
    });
    const badPassword = await jsonFetch(base, '/api/auth/login', {
      method: 'POST',
      body: { username: 'alice_api', password: 'mauvais' },
    });
    assert.equal(unknown.status, 401);
    assert.equal(badPassword.status, 401);
    assert.equal(unknown.data.error, 'Identifiants incorrects');
    assert.equal(badPassword.data.error, 'Identifiants incorrects');
  });

  it('valide la mise à jour du profil', async () => {
    const token = await login('alice_api');
    const bad = await jsonFetch(base, '/api/auth/me', {
      method: 'PATCH',
      token,
      body: { profileColor: 'pas-une-couleur' },
    });
    assert.equal(bad.status, 400);

    const ok = await jsonFetch(base, '/api/auth/me', {
      method: 'PATCH',
      token,
      body: { displayName: 'Alice API', profileColor: '#123abc' },
    });
    assert.equal(ok.status, 200);

    const me = await jsonFetch(base, '/api/auth/me', { token });
    assert.equal(me.data.displayName, 'Alice API');
    assert.equal(me.data.profileColor, '#123abc');
  });

  it('rejette les scores de pronostic invalides', async () => {
    const token = await login('alice_api');
    const invalid = [-1, 21, 1.5, 'abc', '', null, true, '2; DROP'];
    for (const value of invalid) {
      const { status } = await jsonFetch(base, `/api/groups/${groupId}/predictions`, {
        method: 'POST',
        token,
        body: { matchId: openMatchId, homeScore: value, awayScore: 0 },
      });
      assert.equal(status, 400, `score ${JSON.stringify(value)} devrait être refusé`);
    }
    const badMatch = await jsonFetch(base, `/api/groups/${groupId}/predictions`, {
      method: 'POST',
      token,
      body: { matchId: 'x', homeScore: 1, awayScore: 0 },
    });
    assert.equal(badMatch.status, 400);
  });

  it('accepte un score envoyé en texte numérique', async () => {
    const token = await login('alice_api');
    const { status } = await jsonFetch(base, `/api/groups/${groupId}/predictions`, {
      method: 'POST',
      token,
      body: { matchId: String(openMatchId), homeScore: '3', awayScore: '0' },
    });
    assert.equal(status, 200);
    const saved = await get(
      'SELECT home_score, away_score FROM predictions WHERE group_id = ? AND match_id = ? AND user_id = ?',
      [groupId, openMatchId, userA.id]
    );
    assert.equal(Number(saved.home_score), 3);
    assert.equal(Number(saved.away_score), 0);
  });

  it('enregistre les sources d’actus coupées sur le compte de chacun', async () => {
    const path = '/api/news/sources';
    assert.equal((await jsonFetch(base, path)).status, 401);
    const token = await login('alice_api');
    const first = await jsonFetch(base, path, { token });
    assert.deepEqual(first.data.off, []);
    assert.ok(first.data.sources.some(s => s.id === 'videos/So Foot'));

    const off = ['etranger/Sky Sports', 'etranger/Sky Sports', 'inconnue', 42];
    const saved = await jsonFetch(base, path, { method: 'PUT', token, body: { off } });
    assert.deepEqual(saved.data, { off: ['etranger/Sky Sports'] });
    assert.deepEqual((await jsonFetch(base, path, { token })).data.off, ['etranger/Sky Sports']);
    assert.deepEqual((await jsonFetch(base, path, { token: await login('bob_api') })).data.off, []);
    assert.equal((await jsonFetch(base, path, { method: 'PUT', token, body: { off: 'tout' } })).status, 400);
  });

  it('règle les rappels d’un groupe, réservé à ses membres', async () => {
    const path = `/api/notifications/groups/${groupId}`;
    const token = await login('alice_api');
    const put = (body, as = token) => jsonFetch(base, path, { method: 'PUT', token: as, body });

    assert.equal((await put({ enabled: 'non' })).status, 400);
    assert.equal((await put({ enabled: false }, await login('bob_api'))).status, 403);

    const saved = await put({ enabled: false });
    assert.equal(saved.status, 200);
    assert.equal(saved.data.groups.find(g => g.id === groupId).enabled, false);

    const prefs = await jsonFetch(base, '/api/notifications/preferences', { token });
    assert.equal(prefs.data.groups.find(g => g.id === groupId).enabled, false);
    await put({ enabled: true });
  });

  it('réserve le recalcul des points à l’admin du groupe', async () => {
    const hash = await bcrypt.hash('secret1', 10);
    const c = await run(
      'INSERT INTO users (username, password_hash, display_name) VALUES (?, ?, ?)',
      ['carol_api', hash, 'Carol']
    );
    await run('INSERT INTO group_members (group_id, user_id) VALUES (?, ?)', [groupId, Number(c.lastInsertRowid)]);

    const member = await jsonFetch(base, `/api/groups/${groupId}/recalculate`, {
      method: 'POST',
      token: await login('carol_api'),
    });
    assert.equal(member.status, 403);

    const admin = await jsonFetch(base, `/api/groups/${groupId}/recalculate`, {
      method: 'POST',
      token: await login('alice_api'),
    });
    assert.equal(admin.status, 200);
    assert.equal(admin.data.ok, true);
  });

  it('recalcule sans erreur un groupe sans championnat', async () => {
    const g = await run(
      'INSERT INTO groups (name, invite_code, admin_id) VALUES (?, ?, ?)',
      ['Groupe vide', 'APIEMPTY', userA.id]
    );
    const emptyGroupId = Number(g.lastInsertRowid);
    await run('INSERT INTO group_members (group_id, user_id) VALUES (?, ?)', [emptyGroupId, userA.id]);
    const { status, data } = await jsonFetch(base, `/api/groups/${emptyGroupId}/recalculate`, {
      method: 'POST',
      token: await login('alice_api'),
    });
    assert.equal(status, 200);
    assert.equal(data.recalculated, 0);
  });

  it('contrôle les réactions aux pronostics', async () => {
    const token = await login('alice_api');
    const lockedPred = await run(
      'INSERT INTO predictions (user_id, group_id, match_id, home_score, away_score) VALUES (?, ?, ?, 1, 1)',
      [userA.id, groupId, lockedMatchId]
    );
    const lockedPredId = Number(lockedPred.lastInsertRowid);
    const openPred = await get(
      'SELECT id FROM predictions WHERE group_id = ? AND match_id = ? AND user_id = ?',
      [groupId, openMatchId, userA.id]
    );

    const badEmoji = await jsonFetch(base, `/api/groups/${groupId}/predictions/${lockedPredId}/reactions`, {
      method: 'POST', token, body: { emoji: '<script>' },
    });
    assert.equal(badEmoji.status, 400);

    const hidden = await jsonFetch(base, `/api/groups/${groupId}/predictions/${openPred.id}/reactions`, {
      method: 'POST', token, body: { emoji: '🔥' },
    });
    assert.equal(hidden.status, 403);

    const otherGroup = await get("SELECT id FROM groups WHERE invite_code = 'APIEMPTY'");
    const wrongGroup = await jsonFetch(base, `/api/groups/${otherGroup.id}/predictions/${lockedPredId}/reactions`, {
      method: 'POST', token, body: { emoji: '🔥' },
    });
    assert.equal(wrongGroup.status, 404);

    const ok = await jsonFetch(base, `/api/groups/${groupId}/predictions/${lockedPredId}/reactions`, {
      method: 'POST', token, body: { emoji: '🔥' },
    });
    assert.equal(ok.status, 200);
  });

  it('répond 400 à un JSON mal formé', async () => {
    const res = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{pas du json',
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'JSON invalide');
  });
});
