import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createNewsService, mergeNews, parseFeed, parseVideos } from '../server/services/news.js';

const NOW = Date.parse('2026-12-26T18:00:00Z');
const item = ({ title = 'Titre', link = 'https://www.media.fr/a', date = 'Sat, 26 Dec 2026 16:00:00 +0100', extra = '' } = {}) =>
  `<item><title>${title}</title><link>${link}</link><pubDate>${date}</pubDate>${extra}</item>`;
const rss = (...items) => `<?xml version="1.0"?><rss><channel><title>Le média</title>${items.join('')}</channel></rss>`;
const media = { source: 'Média', host: 'media.fr' };

describe('parseFeed', () => {
  it('lit CDATA et entités, convertit la date en UTC et retire le marqueur de suivi', () => {
    const [a] = parseFeed(rss(item({ title: '<![CDATA[ L&#039;OM &amp; <b>Lens</b> ]]>', link: 'https://www.media.fr/a#at_medium=RSS' })), media);
    assert.deepEqual(a, {
      title: "L'OM & Lens", url: 'https://www.media.fr/a', source: 'Média', publishedAt: '2026-12-26T15:00:00.000Z', comps: [],
    });
  });

  it('reconnaît les championnats dans les catégories, en plus de celui du flux', () => {
    const categories = "<category><![CDATA[Football, France, Ligue 1 McDonald's, Liga, Liga Portugal Betclic]]></category>";
    const [a] = parseFeed(rss(item({ extra: categories })), { ...media, comps: ['LDC'] });
    assert.deepEqual(a.comps, ['LDC', 'L1', 'PD']);
  });

  it('reconnaît un championnat cité dans le titre', () => {
    const comps = (title) => parseFeed(rss(item({ title })), media)[0].comps;
    assert.deepEqual(comps('Premier League and Champions League news'), ['PL', 'LDC']);
    assert.deepEqual(comps('2. Bundesliga : le point'), []);
    assert.deepEqual(comps("Women's Champions League Power Rankings"), []);
  });

  it("comprend l'heure d'été anglaise", () => {
    const [a] = parseFeed(rss(item({ date: 'Sun, 26 Jul 2026 14:23:00 BST' })), media);
    assert.equal(a.publishedAt, '2026-07-26T13:23:00.000Z');
  });

  it('lit en UTC les heures mal étiquetées, si la source le précise', () => {
    const xml = rss(item({ date: 'Thu, 24 Dec 2026 18:06:09 EST' }));
    assert.equal(parseFeed(xml, { ...media, utc: true })[0].publishedAt, '2026-12-24T18:06:09.000Z');
    assert.equal(parseFeed(xml, media)[0].publishedAt, '2026-12-24T23:06:09.000Z');
  });

  it('écarte les liens hors du site du média et les articles incomplets', () => {
    const bad = ['javascript:alert(1)', 'http://www.media.fr/a', 'https://media.fr.pirate.com/a', 'https://pirate-media.fr/a', 'https://www.media.fr@pirate.com/', '']
      .map(link => item({ link }));
    assert.deepEqual(parseFeed(rss(...bad, item({ date: 'hier' }), item({ title: '' })), media), []);
    assert.deepEqual(parseFeed('<html>erreur</html>', media), []);
  });
});

describe('parseVideos', () => {
  const entry = (id, path) => `<entry><yt:videoId>${id}</yt:videoId><title>But &amp; résumé</title>
    <link rel="alternate" href="https://www.youtube.com/${path}${id}"/><published>2026-12-26T16:00:00+00:00</published></entry>`;
  const xml = `<feed><title>Chaîne</title>${entry('abcdefghi_1', 'watch?v=')}${entry('abcdefghi-2', 'shorts/')}${entry('"><script>', 'watch?v=')}</feed>`;

  it('construit lien et miniature, et écarte les Shorts et les identifiants invalides', () => {
    assert.deepEqual(parseVideos(xml, { source: 'Chaîne', comps: ['L1'] }), [{
      title: 'But & résumé', url: 'https://www.youtube.com/watch?v=abcdefghi_1',
      thumbnail: 'https://i.ytimg.com/vi/abcdefghi_1/mqdefault.jpg',
      source: 'Chaîne', publishedAt: '2026-12-26T16:00:00.000Z', comps: ['L1'],
    }]);
  });

  it('garde les Shorts des chaînes qui ne publient que ça', () => {
    assert.deepEqual(parseVideos(xml, { source: 'Chaîne', shorts: true }).map(v => v.url),
      ['https://www.youtube.com/watch?v=abcdefghi_1', 'https://www.youtube.com/shorts/abcdefghi-2']);
  });
});

describe('mergeNews', () => {
  const news = (url, publishedAt, comps = []) => ({ title: url, url, source: 'Média', publishedAt, comps });

  it('réunit les doublons, trie du plus récent au plus ancien et retire les vieux articles', () => {
    const list = mergeNews([
      news('a', '2026-12-25T10:00:00.000Z', ['PL']),
      news('b', '2026-12-26T10:00:00.000Z'),
      news('a', '2026-12-25T10:00:00.000Z', ['LDC']),
      news('vieux', '2025-02-18T10:00:00.000Z'),
    ], NOW);
    assert.deepEqual(list.map(n => [n.url, n.comps]), [['b', []], ['a', ['PL', 'LDC']]]);
  });
});

describe('mergeNews : cas limites', () => {
  const news = (url, publishedAt) => ({ title: 'Même titre', url, source: 'Média', publishedAt, comps: [] });

  it("n'affiche pas d'heure future et ne garde qu'une fois un titre republié", () => {
    const list = mergeNews([news('a', '2026-12-26T18:20:00.000Z'), news('b', '2026-12-25T10:00:00.000Z')], NOW);
    assert.deepEqual(list.map(n => [n.url, n.publishedAt]), [['a', '2026-12-26T18:00:00.000Z']]);
  });
});

describe('createNewsService', () => {
  const sources = [
    { name: 'Un', host: 'un.fr', feeds: [{ url: 'un' }] },
    { name: 'Deux', host: 'deux.fr', feeds: [{ url: 'deux' }] },
  ];

  function setup(t) {
    t.mock.method(console, 'warn', () => {});
    const world = { time: NOW, down: new Set(), calls: 0 };
    world.service = createNewsService({
      sources,
      now: () => world.time,
      load: async (url) => {
        world.calls += 1;
        if (world.down.has(url)) throw new Error('panne');
        return rss(item({ link: `https://www.${url}.fr/a` }));
      },
    });
    return world;
  }

  it('garde les autres sources quand une est en panne, puis réessaie vite', async (t) => {
    const world = setup(t);
    world.down.add('deux');
    const news = await world.service.list();
    assert.deepEqual(news.items.map(n => n.source), ['Un']);
    assert.deepEqual(news.sources, [{ name: 'Un', available: true }, { name: 'Deux', available: false }]);

    world.down.clear();
    world.time += 61_000;
    assert.equal((await world.service.list()).items.length, 2);
  });

  it('sépare les rubriques et filtre les chaînes multisports sans les croire en panne', async () => {
    const service = createNewsService({
      now: () => NOW,
      sources: [...sources, { name: 'Multi', host: 'multi.fr', section: 'videos', onlyComps: true, feeds: [{ url: 'multi' }] }],
      load: async (url) => rss(item({ title: 'Résumé de rugby', link: `https://www.${url}.fr/a` })),
    });
    assert.equal((await service.list()).items.length, 2);
    const videos = await service.list('videos');
    assert.deepEqual([videos.items, videos.sources], [[], [{ name: 'Multi', available: true }]]);
  });

  it('ne relit pas les flux pendant dix minutes, puis sert les derniers articles si tout tombe', async (t) => {
    const world = setup(t);
    await world.service.list();
    world.time += 9 * 60_000;
    await world.service.list();
    assert.equal(world.calls, 2);

    world.down.add('un').add('deux');
    world.time += 2 * 60_000;
    assert.equal((await world.service.list()).items.length, 2);
    assert.equal(world.calls, 4);
  });
});
