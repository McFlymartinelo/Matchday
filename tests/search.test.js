import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { foldText, matchScore, rankClubs, rankPlayers } from '../server/services/search.js';

const club = (team_id, team_name, comp_code = 'L1') => ({ team_id, team_name, short_name: team_name, comp_code });

describe('foldText', () => {
  it('retire accents, ponctuation et lettres nordiques', () => {
    assert.equal(foldText('Bodø/Glimt'), 'bodo glimt');
    assert.equal(foldText('  Saint-Étienne '), 'saint etienne');
  });
});

describe('matchScore', () => {
  it('cherche au début des mots, pas au milieu', () => {
    assert.ok(matchScore('Harry Kane', 'kane') > 0);
    assert.equal(matchScore('Aapo Nykänen', 'kane'), 0);
  });

  it("accepte les mots dans le désordre et classe l'égalité en tête", () => {
    assert.ok(matchScore('Kylian Mbappé', 'mbappe kyl') > 0);
    assert.ok(matchScore('Inter', 'inter') > matchScore('Inter Miami', 'inter'));
  });
});

describe('rankClubs', () => {
  const clubs = [club(114, 'Paris Saint-Germain'), club(108, 'Paris FC'), club(98, 'Olympique de Marseille'), club(94, '1. FC Köln', 'BL1')];

  it('connaît les surnoms et les noms français', () => {
    assert.deepEqual(rankClubs(clubs, 'psg').map(c => c.team_id), [114]);
    assert.deepEqual(rankClubs(clubs, 'om').map(c => c.team_id), [98]);
    assert.deepEqual(rankClubs(clubs, 'cologne').map(c => c.team_id), [94]);
  });

  it('renvoie tous les clubs qui correspondent', () => {
    assert.deepEqual(rankClubs(clubs, 'paris').map(c => c.team_id).sort(), [108, 114]);
  });
});

describe('rankPlayers', () => {
  const teamMap = new Map([[57, club(57, 'Real Madrid', 'PD')]]);
  const player = (id, name, teamId, teamName) => ({
    id, name, position: 'F', current_team_id: teamId, current_team: teamId ? { id: teamId, name: teamName } : null,
  });

  it('met les clubs suivis en tête et écarte les joueurs sans club', () => {
    const list = rankPlayers([
      player(1, 'Dylan Mbappé', 599, 'Colombe FC'),
      player(2, 'Muller Mbappe', null),
      player(3, 'Kylian Mbappé', 57, 'Real Madrid'),
    ], 'mbappe', teamMap);
    assert.deepEqual(list.map(p => p.id), [3, 1]);
    assert.deepEqual([list[0].compCode, list[1].club], ['PD', 'Colombe FC']);
  });
});
