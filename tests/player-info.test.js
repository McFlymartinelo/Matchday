import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildCareer, normalizeTransfers, recentMatch, isNationalTeam } from '../server/services/playerInfo.js';

const seasons = new Map([
  [1, { year: 2026, start_date: '2026-07-01' }],
  [2, { year: 2026, start_date: '2026-01-01' }],
]);
const teams = new Map([
  [10, { name: 'Real Madrid', country: 'Spain' }],
  [20, { name: 'France', country: 'France' }],
]);
const leagues = new Map([[3, 'La Liga'], [79, 'Amicaux']]);

describe('buildCareer', () => {
  it('range les amicaux dans la saison de club et écarte la sélection', () => {
    const career = buildCareer([
      { season_id: 1, league_id: 3, team_id: 10, matches: 17, goals: 15, assists: 3, avg_rating: 7.9 },
      { season_id: 2, league_id: 79, team_id: 10, matches: 1, goals: 1, assists: 0 },
      { season_id: 2, league_id: 79, team_id: 20, matches: 4, goals: 4, assists: 0 },
    ], seasons, leagues, teams);
    assert.equal(career.length, 1);
    assert.equal(career[0].label, '2026/27');
    assert.equal(career[0].club, 'Real Madrid');
    assert.deepEqual([career[0].matches, career[0].goals, career[0].assists], [18, 16, 3]);
  });

  it('garde une saison en année civile pour un championnat qui suit ce calendrier', () => {
    const career = buildCareer([{ season_id: 2, league_id: 3, team_id: 10, matches: 2 }], seasons, leagues, teams);
    assert.equal(career[0].label, '2026');
  });

  it('reconnaît les sélections de jeunes', () => {
    assert.equal(isNationalTeam({ name: 'France U19', country: 'France' }), true);
    assert.equal(isNationalTeam({ name: 'Real Madrid', country: 'Spain' }), false);
  });
});

describe('normalizeTransfers', () => {
  const move = (transfer_date, from, to, fee_eur = 0) => ({
    transfer_date, from_team_id: from[0], from_team_name: from[1], to_team_id: to[0], to_team_name: to[1], fee_eur,
  });
  const monaco = [1, 'AS Monaco'];
  const psg = [2, 'Paris Saint-Germain'];
  const u19 = [3, 'AS Monaco U19'];

  it('reconnaît un prêt et masque son retour', () => {
    const list = normalizeTransfers([
      move('2018-07-01', monaco, psg, 180000000),
      move('2018-06-30', psg, monaco),
      move('2017-08-31', monaco, psg),
      move('2016-01-01', u19, monaco),
    ]);
    assert.deepEqual(list.map(t => t.kind), ['fee', 'loan', 'youth']);
  });

  it("n'invente pas un transfert libre quand le montant est inconnu", () => {
    assert.equal(normalizeTransfers([move('2024-07-01', psg, [4, 'Real Madrid'])])[0].kind, 'unknown');
  });
});

describe('recentMatch', () => {
  it('garde le score domicile-extérieur et juge le résultat côté joueur', () => {
    const m = recentMatch(
      { team_id: 10, minutes_played: 90, goals: 2 },
      { date: '2026-12-09', home: { id: 5, name: 'Arsenal', score: 2 }, away: { id: 10, name: 'Real Madrid', score: 4 } },
    );
    assert.deepEqual([m.homeScore, m.awayScore, m.result, m.isHome, m.opponent], [2, 4, 'V', false, 'Arsenal']);
  });
});
