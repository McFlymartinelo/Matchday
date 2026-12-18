import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { Router } from '../server/lib/asyncRouter.js';

describe('asyncRouter — les erreurs async atteignent le gestionnaire global', () => {
  let server;
  let base;

  before(async () => {
    const router = Router();
    const asyncMiddleware = async (req, _res, next) => {
      if (req.query.failMiddleware) throw new Error('middleware en échec');
      next();
    };
    router.get('/boom', async () => {
      throw new Error('route async en échec');
    });
    router.get('/sync-boom', () => {
      throw new Error('route sync en échec');
    });
    router.get('/ok', asyncMiddleware, async (_req, res) => {
      res.json({ ok: true });
    });

    const app = express();
    app.use('/t', router);
    app.use((err, _req, res, _next) => {
      res.status(500).json({ error: err.message });
    });

    await new Promise(resolve => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise(resolve => server.close(resolve));
  });

  it('transmet le rejet d’une route async', async () => {
    const res = await fetch(`${base}/t/boom`);
    assert.equal(res.status, 500);
    assert.equal((await res.json()).error, 'route async en échec');
  });

  it('transmet une exception synchrone', async () => {
    const res = await fetch(`${base}/t/sync-boom`);
    assert.equal(res.status, 500);
    assert.equal((await res.json()).error, 'route sync en échec');
  });

  it('transmet le rejet d’un middleware async et laisse passer le cas nominal', async () => {
    const failed = await fetch(`${base}/t/ok?failMiddleware=1`);
    assert.equal(failed.status, 500);
    assert.equal((await failed.json()).error, 'middleware en échec');

    const ok = await fetch(`${base}/t/ok`);
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { ok: true });
  });
});
