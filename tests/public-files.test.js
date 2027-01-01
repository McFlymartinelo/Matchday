import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import express from 'express';
import { assetVersion, publicFiles } from '../server/lib/publicFiles.js';

describe('adresses versionnées du JS et du CSS', () => {
  let dir; let server; let base; let version;
  const start = opts => new Promise((resolve) => {
    const s = express().use(publicFiles(dir, opts)).listen(0, '127.0.0.1', () => resolve(s));
  });
  const get = async (path) => {
    const res = await fetch(base + path);
    return { status: res.status, cache: res.headers.get('cache-control'), type: res.headers.get('content-type'), body: await res.text() };
  };

  before(async () => {
    delete process.env.PREPROD;
    dir = mkdtempSync(join(tmpdir(), 'matchday-public-'));
    mkdirSync(join(dir, 'js')); mkdirSync(join(dir, 'css'));
    writeFileSync(join(dir, 'index.html'), '<link href="/css/a.css"><script src="/js/a.js"></script><link href="/manifest.json">');
    writeFileSync(join(dir, 'manifest.json'), '{}');
    writeFileSync(join(dir, 'js/a.js'), '1');
    writeFileSync(join(dir, 'css/a.css'), 'a{}');
    version = assetVersion(dir);
    server = await start({ production: true });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });

  it('la page pointe vers la version en cours, sur toutes ses adresses', async () => {
    for (const path of ['/', '/index.html', '/groupe/abc']) {
      const page = await get(path);
      assert.equal(page.cache, 'no-cache');
      assert.ok(page.body.includes(`src="/v/${version}/js/a.js"`) && page.body.includes(`href="/v/${version}/css/a.css"`));
      assert.ok(page.body.includes('href="/manifest.json"'));
    }
  });

  it('seule la version en cours est gardée longtemps', async () => {
    const current = await get(`/v/${version}/js/a.js`);
    assert.deepEqual([current.status, current.body, current.cache], [200, '1', 'public, max-age=31536000, immutable']);
    const old = await get('/v/000000000000/js/a.js');
    assert.deepEqual([old.status, old.body, old.cache], [200, '1', 'no-store']);
    assert.deepEqual([(await get('/js/a.js')).status, (await get('/js/a.js')).cache], [200, 'no-cache']);
  });

  it('un fichier absent ne renvoie pas la page, et ne se mémorise pas', async () => {
    const missing = await get(`/v/${version}/js/absent.js`);
    assert.deepEqual([missing.status, missing.cache], [404, 'no-store']);
    assert.equal((await get(`/v/${version}/index.html`)).status, 404);
  });

  it('en préprod, les fichiers ne sont pas mémorisés par Cloudflare', async () => {
    process.env.PREPROD = 'true';
    try {
      assert.match((await get(`/v/${version}/js/a.js`)).cache, /^private,/);
    } finally { delete process.env.PREPROD; }
  });

  it('donne la version en ligne et ses nouveautés, sans cache', async () => {
    const empty = await get('/version.json');
    assert.equal(empty.cache, 'no-store');
    assert.deepEqual(JSON.parse(empty.body), { version, releases: [] });
    const releases = [{ id: 'a', items: [{ title: 'T', text: 'D' }] }];
    writeFileSync(join(dir, 'whats-new.json'), JSON.stringify(releases));
    const dev = await start({ production: false });
    const body = await (await fetch(`http://127.0.0.1:${dev.address().port}/version.json`)).json();
    dev.close();
    assert.deepEqual(body, { version, releases });
  });

  it('modifier un fichier change l\'adresse', async () => {
    writeFileSync(join(dir, 'css/a.css'), 'a{color:red}');
    assert.notEqual(assetVersion(dir), version);
    const dev = await start({ production: false });
    const html = await (await fetch(`http://127.0.0.1:${dev.address().port}/`)).text();
    dev.close();
    assert.ok(html.includes(`/v/${assetVersion(dir)}/css/a.css`));
  });
});
