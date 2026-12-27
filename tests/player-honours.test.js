import { describe, it, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, unlinkSync } from 'node:fs';

process.env.NODE_ENV = 'test';
process.env.TEST_DB_PATH = 'data/test-player-honours.db';
process.env.TURSO_DATABASE_URL = '';
process.env.TURSO_AUTH_TOKEN = '';
process.env.BSD_READ_TOKEN = 'test-token';
process.env.BSD_BASE_URL = 'http://bsd.test';
const removeDb = () => ['', '-wal', '-shm'].forEach((s) => { if (existsSync(process.env.TEST_DB_PATH + s)) unlinkSync(process.env.TEST_DB_PATH + s); });
removeDb();

const { birthDate, cleanWikitext, honoursSection, parseHonours, parseLine, parseYears } = await import('../server/lib/playerHonours.js');
const { migrate, run, get, closeDb } = await import('../server/db/connection.js');
const { getPlayerHonours, clearPlayerHonoursCache } = await import('../server/services/playerHonours.js');
const { shelfCups, shelfHtml, honoursHtml } = await import('../public/js/playerHonours.js');

const INTRO = '{{Infobox football biography\n| birth_date = {{birth date and age|1998|1|5|df=y}}\n}}';
const PAGE = `${INTRO}
== Career ==
* [[Ligue 1]]: 1999
== Honours ==
[[File:x.jpg|thumb|Avec [[la coupe]]]]
'''Monaco'''
* [[Ligue 1]]: [[2016–17 Ligue 1|2016–17]]<ref name="a">{{cite web|title=Ligue 1: 2001}}</ref>
'''Paris Saint-Germain'''
* Ligue 1: 2017–18, 2018−19
* [[Trophée des Champions]]: 2019
* [[UEFA Champions League]] runner-up: 2019–20
* Coupe de France: 2017–18; runner-up: 2018–19
'''France U19'''
* [[UEFA European Under-19 Championship]]: 2016
'''France'''
* [[FIFA World Cup]]: 2018; runner-up: 2022
* UEFA Nations League: 2020–21; third place: 2024–25
'''Individual'''
* [[Ballon d'Or]] runner-up: 2025, third place: 2026
* Kopa Trophy: 2018
* Ligue 1 Player of the Month: March 2018
'''Orders'''
* Knight of the Legion of Honour: 2018
== References ==
* Premier League: 2020`;

describe('lecture du palmarès', () => {
  it('classe les titres, distinctions et finales perdues', () => {
    const h = parseHonours(PAGE);
    assert.deepEqual(h.major, [
      { key: 'cdm', name: 'Coupe du monde', team: 'France', years: ['2018'] },
      { key: 'ligue', name: 'Ligue 1', team: 'Paris Saint-Germain', years: ['2017/18', '2018/19'] },
      { key: 'ligue', name: 'Ligue 1', team: 'Monaco', years: ['2016/17'] },
      { key: 'coupe', name: 'Coupe de France', team: 'Paris Saint-Germain', years: ['2017/18'] },
    ]);
    assert.deepEqual(h.other.map(x => [x.name, x.team]), [
      ['Trophée des champions', 'Paris Saint-Germain'], ['Euro U19', 'France U19'], ['Ligue des nations', 'France'],
    ]);
    assert.deepEqual(h.awards.map(x => x.name), ['Trophée Kopa']); // deuxième du Ballon d'Or : rien
    assert.deepEqual(h.finals.map(x => [x.name, ...x.years]), [
      ['Ligue des champions', '2019/20'], ['Coupe de France', '2018/19'], ['Coupe du monde', '2022'],
    ]);
    assert.equal(h.total, 8);
  });

  it('ne met pas un titre de jeunes parmi les grands', () => {
    const h = parseHonours("== Honours ==\n'''Spain U23'''\n* Copa América: 2021");
    assert.deepEqual([h.major.length, h.other[0].name], [0, 'Copa América']);
  });

  it('vaut null sans section ou sans titre', () => {
    assert.equal(parseHonours('== Career ==\n* Ligue 1: 2020'), null);
    assert.equal(parseHonours("== Honours ==\n'''Lens'''\nRien."), null);
    assert.equal(honoursSection(null), null);
  });

  it('lit les années, les puces et la date de naissance', () => {
    assert.deepEqual(parseYears('2021, 1999–2000, 2016–17 (12 goals in 2015)'), ['1999/00', '2016/17', '2021']);
    assert.deepEqual(parseLine('Copa del Rey: 2020–21; runners-up: 2021–22'), { name: 'Copa del Rey', win: ['2020/21'], final: ['2021/22'], none: [] });
    assert.equal(parseLine('Sans deux-points'), null);
    assert.equal(birthDate(INTRO), '1998-01-05');
    assert.equal(birthDate('aucune'), null);
    assert.equal(cleanWikitext('{{nowrap|[[A|B]]}}{{efn|x {{y}}}}'), 'B');
  });
});

describe('chargement du palmarès', () => {
  const realFetch = globalThis.fetch;
  let wikiCalls = 0;
  let wikiDown = false;
  const page = (pageid, title, content, index) => ({ pageid, title, index, revisions: [{ slots: { main: { content } } }] });
  before(async () => {
    await migrate();
    globalThis.fetch = async (input) => {
      const url = new URL(input);
      if (url.hostname === 'bsd.test') {
        const id = Number(/players\/(\d+)\/$/.exec(url.pathname)?.[1]);
        return id ? Response.json({ id, name: id === 7 ? 'Direct' : 'Joueur', date_of_birth: id === 9 ? '1990-01-01' : '1998-01-05' }) : Response.json({ transfers: [] });
      }
      wikiCalls += 1;
      if (wikiDown) return new Response('', { status: 429 });
      const title = url.searchParams.get('titles');
      if (title) return Response.json({ query: { pages: [title === 'Direct' ? page(3, title, PAGE) : page(1, title, INTRO.replace('1998', '1970'))] } });
      const pages = url.searchParams.get('pageids') === '2'
        ? [page(2, 'Joueur (footballer)', PAGE)]
        : [page(2, 'Joueur (footballer)', INTRO, 2), page(1, 'Joueur', INTRO.replace('1998', '1970'), 1)];
      return Response.json({ query: { pages } });
    };
  });
  beforeEach(() => { clearPlayerHonoursCache(); wikiCalls = 0; wikiDown = false; });
  after(async () => { globalThis.fetch = realFetch; await closeDb(); try { removeDb(); } catch { /* Windows garde parfois le fichier verrouillé */ } });

  it('choisit la page par la date de naissance, puis la garde en base', async () => {
    const h = await getPlayerHonours(5);
    assert.equal(h.page, 'Joueur (footballer)');
    assert.equal(h.total, 8);
    assert.equal(wikiCalls, 3);
    clearPlayerHonoursCache();
    assert.deepEqual(await getPlayerHonours(5), h);
    assert.equal(wikiCalls, 3);
  });

  it('lit en une requête la page qui porte le nom du joueur', async () => {
    assert.equal((await getPlayerHonours(7)).page, 'Direct');
    assert.equal(wikiCalls, 1);
  });

  it('n’insiste pas après un refus de Wikipédia', async () => {
    wikiDown = true;
    await assert.rejects(getPlayerHonours(8), /429/);
    await assert.rejects(getPlayerHonours(8), /pause/);
    assert.equal(wikiCalls, 1);
  });

  it('garde l’ancien palmarès quand Wikipédia ne répond pas', async () => {
    await run('UPDATE player_honours SET fetched_at = 0 WHERE bsd_player_id = 5');
    wikiDown = true;
    assert.equal((await getPlayerHonours(5)).total, 8);
  });

  it('retient qu’un joueur n’a pas de page, mais pas une panne', async () => {
    assert.equal(await getPlayerHonours(9), null);
    assert.equal(JSON.parse((await get('SELECT honours FROM player_honours WHERE bsd_player_id = 9')).honours).data, null);
    wikiDown = true;
    await assert.rejects(getPlayerHonours(6), /429/);
    assert.equal(await get('SELECT 1 FROM player_honours WHERE bsd_player_id = 6') ?? null, null);
  });
});

describe('affichage du palmarès', () => {
  const honours = { ...parseHonours(PAGE), page: 'Joueur' };
  it('compte les trophées par famille', () => {
    assert.deepEqual(shelfCups(honours).map(([key, rows]) => [key, rows.length]), [['cdm', 1], ['ligue', 2], ['coupe', 1]]);
    assert.match(shelfHtml(honours, 'ligue'), /Champion[^]*2017\/18, 2018\/19 · Paris SG/);
    assert.match(honoursHtml(honours), /wiki\/Joueur"/);
  });
  it('n’affiche rien sans palmarès', () => {
    assert.equal(shelfHtml(null), '');
    assert.equal(shelfHtml({ major: [], awards: [], total: 2 }), '');
    assert.equal(honoursHtml(undefined), '');
  });
  it('a une image pour chaque trophée', async () => {
    const { TROPHY_ORDER } = await import('../server/lib/playerHonours.js');
    for (const key of TROPHY_ORDER) assert.ok(existsSync(`public/img/trophies/${key}.webp`), key);
  });
  it('échappe les textes venus de Wikipédia', () => {
    const evil = { key: 'cdm', name: '<img>', team: '<b>', years: ['<i>'] };
    const html = shelfHtml({ major: [evil], awards: [], total: 1 }) + honoursHtml({ major: [evil], other: [], awards: [], finals: [evil], total: 1, page: '"><b>' });
    assert.doesNotMatch(html, /<img>|<b>|<i>/);
  });
});
