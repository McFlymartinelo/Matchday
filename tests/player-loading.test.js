import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.BSD_READ_TOKEN = 'test-token';
process.env.BSD_BASE_URL = 'http://bsd.test';
const { getPlayerProfile, getPlayerCareer, getPlayerRecent } = await import('../server/services/playerInfo.js');

const event = (id, status = 'finished') => ({
  id, status, event_date: '2026-10-01T19:00:00Z', league_id: 1,
  home_team_id: 10, home_team: 'PSG', home_score: 2, away_team_id: 11, away_team: 'Lens', away_score: 0,
});
const stat = event_id => ({ event_id, team_id: 10, minutes_played: 90, goals: 1 });

const ROUTES = {
  '/api/v2/players/5/': { id: 5, name: 'Joueur', position: 'M' },
  '/api/v2/players/5/career/': { seasons: [
    { season_id: 100, league_id: 1, team_id: 10, matches: 3, goals: 1 },
    { season_id: 200, league_id: 2, team_id: 10, matches: 2, goals: 0 },
  ] },
  '/api/v2/players/5/stats/': { results: [stat(1), stat(2), stat(3), stat(4)] },
  '/api/v2/leagues/': { results: [{ id: 1, name: 'Ligue 1' }] },
  '/api/v2/leagues/2/': { id: 2, name: 'Hors liste' },
  '/api/v2/leagues/1/seasons/': { seasons: [{ id: 100, year: 2026, start_date: '2026-07-01' }] },
  '/api/v2/leagues/2/seasons/': { seasons: [{ id: 200, year: 2026, start_date: '2026-07-01' }] },
  '/api/v2/teams/10/': { id: 10, name: 'PSG', country: 'France' },
  // Le match 3 est encore en cours dans le calendrier, le 4 n'y figure pas.
  '/api/v2/events/': { results: [event(1), event(2), event(3, 'inprogress')] },
  '/api/v2/events/3/': event(3),
  '/api/v2/events/4/': event(4),
};

describe('chargement de la fiche joueur', () => {
  const realFetch = globalThis.fetch;
  let calls = [];
  before(() => {
    globalThis.fetch = async (url) => {
      const path = new URL(url).pathname;
      calls.push(path);
      return path in ROUTES ? Response.json(ROUTES[path]) : new Response('', { status: 500 });
    };
  });
  after(() => { globalThis.fetch = realFetch; });

  it('affiche l’identité en deux appels, même si les transferts échouent', async () => {
    calls = [];
    const data = await getPlayerProfile(5);
    assert.equal(data.player.name, 'Joueur');
    assert.equal(data.transfers, null);
    assert.equal(calls.length, 2);
  });

  it('nomme les compétitions avec la liste groupée, et à défaut une par une', async () => {
    calls = [];
    const career = await getPlayerCareer(5);
    assert.deepEqual(career.seasons[0].rows.map(r => r.name), ['Ligue 1', 'Hors liste']);
    assert.ok(!calls.includes('/api/v2/leagues/1/'));
    assert.ok(calls.includes('/api/v2/leagues/2/'));
  });

  it('ne lit un par un que les matchs absents ou pas finis dans le calendrier du club', async () => {
    calls = [];
    const recent = await getPlayerRecent(5);
    assert.equal(recent.length, 4);
    assert.equal(recent[0].competition, 'Ligue 1');
    assert.deepEqual(calls.filter(p => p.startsWith('/api/v2/events/')).sort(),
      ['/api/v2/events/', '/api/v2/events/3/', '/api/v2/events/4/']);
  });

  it('renvoie null pour un joueur inconnu de BSD', async () => {
    const answer = globalThis.fetch;
    globalThis.fetch = async () => new Response('', { status: 404 });
    try {
      assert.equal(await getPlayerProfile(999), null);
    } finally {
      globalThis.fetch = answer;
    }
  });
});
