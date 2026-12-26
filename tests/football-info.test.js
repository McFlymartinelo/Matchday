import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createTtlCache } from '../server/lib/ttlCache.js';
import {
  ageFromBirth,
  normalizeSquad,
  homeAwayRecord,
  normalizeClubEvent,
  lineupRows,
  normalizeLineups,
  normalizeStats,
  summarizePlayerStats,
  mergeLineupStats,
  goalsFromIncidents,
  normalizeH2h,
  normalizeCoach,
  absentPlayers,
  seasonStart,
} from '../server/services/footballInfo.js';

describe('createTtlCache', () => {
  it('dédoublonne les chargements simultanés et garde la valeur', async () => {
    let t = 0;
    const cache = createTtlCache({ now: () => t });
    let calls = 0;
    const load = async () => { calls += 1; return 'v'; };
    const [a, b] = await Promise.all([cache.get('k', 1000, load), cache.get('k', 1000, load)]);
    assert.equal(a, 'v');
    assert.equal(b, 'v');
    assert.equal(calls, 1);
    t = 999;
    await cache.get('k', 1000, load);
    assert.equal(calls, 1);
    t = 1001;
    await cache.get('k', 1000, load);
    assert.equal(calls, 2);
  });

  it('ne garde pas les erreurs', async () => {
    const cache = createTtlCache();
    await assert.rejects(cache.get('k', 1000, async () => { throw new Error('x'); }));
    assert.equal(await cache.get('k', 1000, async () => 'ok'), 'ok');
  });

  it('accepte une durée calculée depuis la valeur', async () => {
    let t = 0;
    const cache = createTtlCache({ now: () => t });
    let calls = 0;
    await cache.get('k', v => (v === 'court' ? 10 : 1000), async () => { calls += 1; return 'court'; });
    t = 11;
    await cache.get('k', 1000, async () => { calls += 1; return 'x'; });
    assert.equal(calls, 2);
  });
});

describe('fiche club', () => {
  it('calcule l\'âge à la date donnée', () => {
    const today = new Date('2026-12-19T00:00:00Z');
    assert.equal(ageFromBirth('1997-03-24', today), 29);
    assert.equal(ageFromBirth('1997-12-20', today), 28);
    assert.equal(ageFromBirth(null, today), null);
  });

  it('trie l\'effectif par poste puis numéro', () => {
    const squad = normalizeSquad({ players: [
      { id: 1, name: 'Att', position: 'F', jersey_number: 9 },
      { id: 2, name: 'Gar', position: 'G', jersey_number: 16 },
      { id: 3, name: 'Gar2', position: 'G', jersey_number: 1 },
      { id: 4, name: 'Déf', position: 'D', jersey_number: 4, availability: 'injured', injury_type: 'Genou' },
    ] });
    assert.deepEqual(squad.map(p => p.id), [3, 2, 4, 1]);
    assert.equal(squad[2].injury, 'Genou');
  });

  it('fait le bilan domicile / extérieur', () => {
    const events = [
      { id: 1, event_date: '2026-09-01', status: 'finished', home_team_id: 7, away_team_id: 8, home_score: 2, away_score: 0 },
      { id: 2, event_date: '2026-09-08', status: 'finished', home_team_id: 9, away_team_id: 7, home_score: 1, away_score: 1 },
      { id: 3, event_date: '2026-09-15', status: 'notstarted', home_team_id: 7, away_team_id: 9 },
    ].map(normalizeClubEvent);
    const rec = homeAwayRecord(events, 7);
    assert.deepEqual(rec.home, { w: 1, d: 0, l: 0, gf: 2, ga: 0 });
    assert.deepEqual(rec.away, { w: 0, d: 1, l: 0, gf: 1, ga: 1 });
  });

  it('démarre la saison au 1er juillet', () => {
    assert.equal(seasonStart(new Date('2026-12-19T00:00:00Z')), '2026-07-01');
    assert.equal(seasonStart(new Date('2027-03-01T00:00:00Z')), '2026-07-01');
  });

  it('liste les absents avec un libellé', () => {
    const absents = absentPlayers([
      { name: 'A', shortName: 'A.', availability: 'available' },
      { name: 'B', shortName: 'B.', availability: 'suspended' },
    ]);
    assert.deepEqual(absents.map(a => [a.name, a.reason]), [['B.', 'Suspendu']]);
  });
});

describe('compositions', () => {
  const p = (id, position) => ({ id, position });

  it('suit la formation quand elle correspond', () => {
    const starters = [p(1, 'G'), p(2, 'D'), p(3, 'D'), p(4, 'D'), p(5, 'D'), p(6, 'M'), p(7, 'M'), p(8, 'M'), p(9, 'F'), p(10, 'F'), p(11, 'F')];
    const rows = lineupRows(starters, '4-3-3');
    assert.deepEqual(rows.map(r => r.length), [1, 4, 3, 3]);
  });

  it('regroupe par poste si la formation est incohérente', () => {
    const starters = [p(1, 'G'), p(2, 'D'), p(3, 'M'), p(4, 'F')];
    const rows = lineupRows(starters, '4-4-2');
    assert.deepEqual(rows.map(r => r.map(x => x.id)), [[1], [2], [3], [4]]);
  });

  it('signale des compos indisponibles', () => {
    assert.equal(normalizeLineups({ lineup_status: 'unavailable', lineups: null }).status, 'unavailable');
    const ok = normalizeLineups({
      lineup_status: 'confirmed',
      lineups: { home: { formation: '1', players: [{ id: 1, position: 'G' }, { id: 2, position: 'F' }], substitutes: [] }, away: null },
    });
    assert.equal(ok.status, 'confirmed');
    assert.equal(ok.home.rows.length, 2);
  });
});

describe('statistiques', () => {
  it('garde les lignes renseignées et lit xG et les valeurs imbriquées', () => {
    const rows = normalizeStats({ stats: {
      home: { ball_possession: 61, xg: { actual: 1.837 }, total_shots: 10, red_cards: 0, passes: null },
      away: { ball_possession: 39, xg: { actual: 0.5 }, total_shots: 4, red_cards: 0, passes: null },
    } });
    assert.deepEqual(rows.map(r => r.key), ['ball_possession', 'xg', 'total_shots']);
    assert.equal(rows[1].home, 1.84);
  });

  it('relie notes et buteurs aux noms des compos', () => {
    const lineups = normalizeLineups({ lineup_status: 'confirmed', lineups: {
      home: { formation: null, players: [{ id: 10, name: 'Jean Dupont', short_name: 'J. Dupont', position: 'F' }], substitutes: [] },
      away: { formation: null, players: [{ id: 20, name: 'Paul Roux', position: 'G' }], substitutes: [] },
    } });
    const data = { player_stats: [
      { player_id: 10, team_id: 1, minutes_played: 90, rating: 8.1, goals: 2 },
      { player_id: 20, team_id: 2, minutes_played: 90, rating: 6.4, goals: 0, saves: 3 },
      { player_id: 99, team_id: 2, minutes_played: 0, rating: null },
    ] };
    const { top, scorers } = summarizePlayerStats(data, lineups, { homeTeamId: 1, awayTeamId: 2 });
    assert.deepEqual(top.map(t => t.name), ['Jean Dupont', 'Paul Roux']);
    assert.deepEqual(scorers.home, [{ name: 'Jean Dupont', goals: 2 }]);
    assert.deepEqual(scorers.away, []);
  });

  it('ajoute buts, passes et notes aux compos et désigne le meilleur joueur', () => {
    const lineups = normalizeLineups({ lineup_status: 'confirmed', lineups: {
      home: { formation: null, players: [{ id: 10, name: 'Jean Dupont', short_name: 'J. Dupont', position: 'F' }],
        substitutes: [{ id: 11, name: 'Marc Petit', position: 'M' }] },
      away: { formation: null, players: [{ id: 20, name: 'Paul Roux', position: 'G' }], substitutes: [] },
    } });
    const merged = mergeLineupStats(lineups, { player_stats: [
      { player_id: 10, minutes_played: 90, rating: 8.1, goals: 2, goal_assist: 0 },
      { player_id: 11, minutes_played: 20, rating: 8.4, goals: 0, goal_assist: 1 },
      { player_id: 20, minutes_played: 90, rating: null, goals: 0 },
    ] });
    const jean = merged.home.rows.flat()[0];
    assert.equal(jean.goals, 2);
    assert.equal(jean.rating, 8.1);
    assert.equal(merged.home.subs[0].assists, 1);
    assert.equal(merged.away.rows[0][0].rating, null);
    assert.deepEqual(merged.mvp, { id: 11, name: 'Marc Petit', side: 'home', rating: 8.4, goals: 0, assists: 1 });
  });

  it('lit buts et passes dans les incidents en direct (player-stats encore vide)', () => {
    const lineups = normalizeLineups({ lineup_status: 'confirmed', lineups: {
      home: null,
      away: { formation: null, players: [
        { id: 594, name: 'Kylian Mbappé', short_name: 'K. Mbappé', position: 'F' },
        { id: 597, name: 'Arda Güler', short_name: 'A. Güler', position: 'M' },
        { id: 592, name: 'Jude Bellingham', short_name: 'J. Bellingham', position: 'M' },
      ], substitutes: [] },
    } });
    const incidents = { incidents: [
      { type: 'goal', player_id: 594, goal_type: 'penalty' },
      { type: 'goal', player_id: 594, goal_type: 'regular', assist: 'A. Güler',
        sequence: [{ event: 'pass', pid: 597, assist: true }, { event: 'goal', pid: 594 }] },
      { type: 'goal', player_id: 597, goal_type: 'regular', assist: 'J. Bellingham' },
      { type: 'goal', player_id: 592, goal_type: 'own_goal' },
      { type: 'card', player_id: 597 },
    ] };
    const merged = mergeLineupStats(lineups, { count: 0, player_stats: [] }, incidents);
    const [mbappe, guler, bellingham] = merged.away.rows.flat();
    assert.equal(mbappe.goals, 2);
    assert.equal(guler.goals, 1);
    assert.equal(guler.assists, 1);
    assert.equal(bellingham.assists, 1);
    assert.equal(bellingham.goals, 0);
    assert.equal(bellingham.ownGoals, 1);
    assert.equal(mbappe.ownGoals, undefined);
    assert.equal(merged.mvp, null);
    assert.equal(goalsFromIncidents({ incidents: [{ type: 'card' }] }), null);
  });

  it('range un CSC parmi les buteurs de l’équipe qui en profite', () => {
    const lineups = { home: { rows: [[{ id: 1, name: 'A. Bah' }]], subs: [] }, away: { rows: [[{ id: 2, name: 'S. Guirassy' }]], subs: [] } };
    const stats = { player_stats: [
      { player_id: 1, team_id: 10, minutes_played: 90, goals: 0 }, { player_id: 2, team_id: 20, minutes_played: 90, goals: 1 },
    ] };
    const incidents = { incidents: [{ type: 'goal', goal_type: 'ownGoal', player_id: 1, is_home: false }] };
    const { scorers } = summarizePlayerStats(stats, lineups, { homeTeamId: 10, awayTeamId: 20, incidents });
    assert.deepEqual(scorers, { home: [], away: [{ name: 'S. Guirassy', goals: 1 }, { name: 'A. Bah', goals: 1, own: true }] });
  });

  it('garde les buts sans note (petits championnats) et ne désigne alors personne', () => {
    const lineups = normalizeLineups({ lineup_status: 'confirmed', lineups: {
      home: { formation: null, players: [{ id: 10, name: 'Jean Dupont', position: 'F' }], substitutes: [] },
      away: null,
    } });
    const merged = mergeLineupStats(lineups, { player_stats: [{ player_id: 10, minutes_played: 0, rating: null, goals: 1 }] });
    assert.equal(merged.home.rows[0][0].goals, 1);
    assert.equal(merged.mvp, null);
    assert.equal(mergeLineupStats(lineups, null).mvp, null);
  });
});

describe('tête-à-tête', () => {
  it('normalise le bilan et les rencontres', () => {
    const h = normalizeH2h({ total_matches: 2, home_wins: 1, draws: 1, away_wins: 0, recent_matches: [
      { event_id: 5, date: '2026-01-01', home: 'A', away: 'B', home_team_id: 1, away_team_id: 2, home_score: 2, away_score: 1 },
    ] });
    assert.equal(h.total, 2);
    assert.equal(h.recent[0].home.name, 'A');
    assert.equal(normalizeH2h(null), null);
  });

  it('décrit le style de l\'entraîneur', () => {
    const c = normalizeCoach({ short_name: 'O. B.', preferred_formation: '4-2-3-1', tactical_profile: 'balanced', defensive_line: 'low' });
    assert.deepEqual(c, { name: 'O. B.', formation: '4-2-3-1', style: 'Équilibré · bloc bas' });
  });
});
