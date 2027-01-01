import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';
import { pickNotice, unseenReleases, versionFromUrl } from '../public/js/appUpdate.js';

const releases = [{ id: 'c' }, { id: 'b' }, { id: 'a' }];
const ids = list => list.map(r => r.id);

describe('annonce de nouvelle version', () => {
  it('lit la version dans l\'adresse du fichier', () => {
    assert.equal(versionFromUrl('https://x.fr/v/0123456789ab/js/appUpdate.js'), '0123456789ab');
    assert.equal(versionFromUrl('https://x.fr/js/appUpdate.js'), null);
  });

  it('garde toutes les nouveautés manquées, ou la dernière si on ignore où le joueur en était', () => {
    assert.deepEqual(ids(unseenReleases(releases, 'a')), ['c', 'b']);
    assert.deepEqual(ids(unseenReleases(releases, 'c')), []);
    assert.deepEqual(ids(unseenReleases(releases, null)), ['c']);
    assert.deepEqual(unseenReleases([], null), []);
  });

  it('annonce une version différente, sauf si elle vient d\'être écartée', () => {
    const base = { current: 'v1', latest: 'v2', releases, seenId: 'c', dismissed: null };
    assert.deepEqual(pickNotice(base), { kind: 'update', version: 'v2', news: [] });
    assert.equal(pickNotice({ ...base, dismissed: 'v2' }), null);
    assert.equal(pickNotice({ ...base, latest: 'v3', dismissed: 'v2' }).version, 'v3');
  });

  it('à jour : montre seulement les nouveautés pas encore vues', () => {
    const base = { current: 'v1', latest: 'v1', releases, seenId: 'b', dismissed: null };
    assert.deepEqual(pickNotice(base), { kind: 'news', version: 'v1', news: [{ id: 'c' }] });
    assert.equal(pickNotice({ ...base, seenId: 'c' }), null);
  });

  it('whats-new.json est complet, avec des identifiants uniques', () => {
    const list = JSON.parse(readFileSync(new URL('../public/whats-new.json', import.meta.url), 'utf8'));
    assert.equal(new Set(ids(list)).size, list.length);
    for (const r of list) {
      assert.ok(r.id && r.items.length);
      for (const i of r.items) assert.ok(i.title && i.text);
    }
  });
});
