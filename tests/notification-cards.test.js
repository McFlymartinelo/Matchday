import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createFixtureDb } from './helpers/fixtureDb.js';

process.env.JWT_SECRET ||= 'secret-de-test-assez-long';
await createFixtureDb('test-notification-cards');

const { createApp } = await import('../server/app.js');
const { closeDb } = await import('../server/db/connection.js');
const { cardUrl, readCard } = await import('../server/lib/cardLink.js');
const { layoutScorers } = await import('../server/services/cardImage.js');
const { buildPreview } = await import('../server/services/notificationPreview.js');

const TYPES = ['kickoff', 'goal', 'halftime', 'end', 'before', 'morning'];
const parts = url => url.match(/card\/([^/]+)\/(.+)\.png$/).slice(1);

describe('images des notifications', () => {
  const realFetch = globalThis.fetch;
  let server;
  let base;

  before(async () => {
    server = createApp().listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
    // Écussons injoignables : l'image doit sortir quand même, avec le code du club.
    globalThis.fetch = (url, options) => (String(url).startsWith(base) ? realFetch(url, options) : Promise.reject(new Error('hors ligne')));
  });
  after(async () => {
    globalThis.fetch = realFetch;
    server.close();
    await closeDb();
  });

  for (const type of TYPES) {
    it(`${type} : image 1350 × 675 et contenu assez court pour un push`, async () => {
      const payload = buildPreview(type);
      assert.ok(Buffer.byteLength(JSON.stringify(payload)) < 3000);
      const res = await fetch(base + payload.image);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('content-type'), 'image/png');
      const png = Buffer.from(await res.arrayBuffer());
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1350, 675]);
    });
  }

  it('refuse une adresse modifiée', async () => {
    const [signature, data] = parts(cardUrl({ kind: 'match', label: 'But' }));
    assert.deepEqual(readCard(signature, data), { kind: 'match', label: 'But' });
    const forged = Buffer.from(JSON.stringify({ kind: 'match', label: 'Faux' })).toString('base64url');
    assert.equal((await fetch(`${base}/api/notifications/card/${signature}/${forged}.png`)).status, 404);
  });

  it('demande une connexion pour les aperçus', async () => {
    assert.equal((await fetch(`${base}/api/notifications/preview/goal`)).status, 401);
    assert.equal(buildPreview('toString'), null);
  });

  it('garde trois lignes de buteurs au plus, le dernier but compris', () => {
    assert.deepEqual(layoutScorers("A 1'\nB 2'"), ["A 1'", "B 2'"]);
    const lines = layoutScorers([1, 2, 3, 4, 5, 6, 7].map(n => `J${n} ${n}'`).join(' · '));
    assert.equal(lines.length, 3);
    assert.match(lines.at(-1), /J7/);
  });
});
