import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { all, get, closeDb } from '../server/db/connection.js';
import { sendPushToUser, saveAndroidDevice, removeAndroidDevice } from '../server/services/notifications.js';
import { isFcmConfigured } from '../server/services/fcm.js';
import { liveCard, reminderCard, morningCard } from '../server/lib/androidCards.js';
import { createFixtureDb } from './helpers/fixtureDb.js';

await createFixtureDb('test-android-push');

const keys = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const account = { project_id: 'essai', client_email: 'envoi@essai.example', private_key: keys.privateKey };
const TOKEN = 'jeton-android-de-test:0123456789';
const payload = {
  title: 't', body: 'b', url: '/', tag: 'live-7',
  android: { kind: 'notice', title: 't', text: 'b', url: '/', ttl: 120 },
};

describe('envoi vers l’app Android', () => {
  const realFetch = globalThis.fetch;
  const saved = { ...process.env };
  let calls;
  let fcmReply;
  let userId;

  before(async () => {
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    process.env.FIREBASE_SERVICE_ACCOUNT = Buffer.from(JSON.stringify(account)).toString('base64');
    userId = Number((await get('SELECT id FROM users LIMIT 1')).id);
    globalThis.fetch = async (url, options) => {
      calls.push({ url: String(url), options });
      if (String(url).includes('oauth2')) return Response.json({ access_token: 'acces', expires_in: 3600 });
      return fcmReply();
    };
  });
  beforeEach(async () => {
    calls = [];
    fcmReply = () => Response.json({ name: 'ok' });
    await saveAndroidDevice(userId, TOKEN);
  });
  after(async () => {
    globalThis.fetch = realFetch;
    process.env = saved;
    await closeDb();
  });

  it('signe la demande et envoie un message de données prioritaire', async () => {
    const result = await sendPushToUser(userId, payload);
    assert.equal(result.sent, 1);
    assert.equal(result.skipped, false);
    const claims = jwt.verify(calls[0].options.body.get('assertion'), keys.publicKey, { algorithms: ['RS256'] });
    assert.equal(claims.iss, account.client_email);
    assert.match(calls[1].url, /\/projects\/essai\/messages:send$/);
    const { message } = JSON.parse(calls[1].options.body);
    assert.equal(message.token, TOKEN);
    assert.equal(message.notification, undefined, 'sinon Android dessine lui-même la notification');
    assert.deepEqual(message.android, { priority: 'HIGH', ttl: '120s', collapse_key: 'live-7' });
    assert.deepEqual(JSON.parse(message.data.card), { kind: 'notice', title: 't', text: 'b', url: '/' });
  });

  it('oublie un téléphone où l’app est désinstallée, garde les autres erreurs', async () => {
    fcmReply = () => Response.json({ error: { status: 'UNAVAILABLE' } }, { status: 503 });
    assert.equal((await sendPushToUser(userId, payload)).failed, 1);
    assert.equal((await all('SELECT token FROM android_devices')).length, 1);
    fcmReply = () => Response.json({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }, { status: 404 });
    await sendPushToUser(userId, payload);
    assert.equal((await all('SELECT token FROM android_devices')).length, 0);
  });

  it('ne retire que le téléphone de son propre joueur', async () => {
    await removeAndroidDevice(userId + 1, TOKEN);
    assert.equal((await all('SELECT token FROM android_devices')).length, 1);
    await removeAndroidDevice(userId, TOKEN);
    const result = await sendPushToUser(userId, payload);
    assert.equal(result.skipped, true, 'plus aucun appareil');
  });

  it('se désactive avec une clé illisible', () => {
    const good = process.env.FIREBASE_SERVICE_ACCOUNT;
    process.env.FIREBASE_SERVICE_ACCOUNT = 'pas-du-json';
    assert.equal(isFcmConfigured(), false);
    process.env.FIREBASE_SERVICE_ACCOUNT = good;
    assert.equal(isFcmConfigured(), true);
  });
});

describe('cartes de l’app Android', () => {
  const match = {
    id: 7, home_team_name: 'Newcastle United', away_team_name: 'Manchester City',
    home_bsd_team_id: 4, away_bsd_team_id: 12, home_score: 1, away_score: 3, live_minute: 78,
  };
  const goal = (side, player, label, kind = 'regular') => ({ side, player, label, kind });
  const scorers = [goal('home', 'Gordon', "12'"), goal('away', 'Haaland', "43'"), goal('away', 'Foden', "50'", 'penalty'), goal('away', 'Haaland', "78'")];
  const prono = { home_score: 1, away_score: 3, points: null };

  it('décrit un but avec les buteurs regroupés', () => {
    const card = liveCard(match, { type: 'goal', side: 'away', scorers, scorer: scorers[3] }, { prono, url: '/' });
    assert.deepEqual(card.home, { id: 4, code: 'NEW', name: 'Newcastle' });
    assert.deepEqual(card.score, [1, 3]);
    assert.equal(card.scoredBy, 'away');
    assert.equal(card.label, "But, 78'");
    assert.deepEqual(card.scorers, ["Gordon 12'", "⚽ Haaland 43', 78'\nFoden 50' (pen.)"]);
    assert.equal(card.line.join(''), "⚽ Haaland 78' · prono 1–3 pile dessus 🎯");
  });

  it('annonce le but sans buteur connu ni prono', () => {
    const card = liveCard(match, { type: 'goal', side: 'away', scorers: null, scorer: null }, { url: '/' });
    assert.equal(card.line.join(''), "⚽ Man City 78'");
    assert.equal(card.scorers, null);
    assert.equal(card.prono, null);
  });

  it('met les points en avant à la fin', () => {
    const end = points => liveCard(match, { type: 'end', scorers }, { prono: { ...prono, points }, url: '/' });
    assert.deepEqual(end(3).line, ['Fin · ', '+3 pts', ' · Score exact 🎯']);
    assert.equal(end(3).verdictHit, 'Score exact 🎯 +3 pts');
    const missed = liveCard(match, { type: 'end' }, { prono: { home_score: 2, away_score: 0, points: 0 }, url: '/' });
    assert.equal(missed.line.join(''), 'Fin · Pas de point');
    assert.equal(liveCard(match, { type: 'end' }, { url: '/' }).line.join(''), 'Fin du match');
  });

  it('décrit les rappels', () => {
    const target = { ...match, match_id: 7, group_id: 2, kickoff_at: '2026-12-27T20:00:00Z' };
    const before = reminderCard(target, { lead: 'Plus qu’1 h', time: '21:00', url: '/' });
    assert.equal(before.line.join(''), 'Plus qu’1 h · prono manquant');
    assert.equal(before.score, undefined);
    const morning = morningCard({ ...target, matches: Array(6).fill(target) }, { title: '6 pronos à faire', body: 'b', formatTime: () => '21:00', url: '/' });
    assert.equal(morning.matches.length, 4);
    assert.equal(morning.matches[0].away.code, 'MCI');
  });
});
