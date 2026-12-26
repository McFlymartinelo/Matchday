import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeLiveEvents, shortPlayerName } from '../server/lib/liveEvents.js';
import { buildLiveTable } from '../server/lib/liveTable.js';
import { matchMoment, momentTexts, pronoNow } from '../public/js/liveMoments.js';

const varDecision = (decision, extra = {}) => ({
  type: 'varDecision', decision, confirmed: false, minute: 60, is_home: true, player: 'F. Thauvin', ...extra,
});

describe('incidents du direct', () => {
  it('range les buteurs dans l’ordre du match et raccourcit les noms', () => {
    const { scorers } = normalizeLiveEvents({ incidents: [
      { type: 'goal', goal_type: 'penalty', minute: 45, added_time: 2, is_home: false, player: 'O. Dembélé' },
      { type: 'goal', goal_type: 'ownGoal', minute: 45, is_home: true, player: 'A. J. Bah' },
      { type: 'goal', goal_type: 'regular', minute: 9, is_home: true, player: 'Vitinha' },
      { type: 'card', minute: 10, is_home: true, player: 'X' },
    ] });
    assert.deepEqual(scorers.map(s => [s.player, s.side, s.kind, s.label]), [
      ['Vitinha', 'home', 'regular', "9'"], ['Bah', 'home', 'own', "45'"], ['Dembélé', 'away', 'penalty', "45+2'"],
    ]);
    assert.equal(shortPlayerName('Éderson'), 'Éderson');
  });

  it('lit la décision renversée par la VAR, pas son nom', () => {
    const types = d => normalizeLiveEvents({ incidents: [d] }).events.map(e => e.type);
    assert.deepEqual(types(varDecision('penaltyNotAwarded')), ['penalty']);
    assert.deepEqual(types(varDecision('goalAwarded')), ['goal_cancelled']);
    assert.deepEqual(types(varDecision('penaltyAwarded')), []);
    assert.deepEqual(types(varDecision('goalNotAwarded')), []);
    assert.deepEqual(types(varDecision('penaltyNotAwarded', { confirmed: true })), []);
  });

  it('inverse les camps d’un match délocalisé et accepte une réponse vide', () => {
    const data = { incidents: [{ type: 'penalty_missed', reason: 'saved', minute: 30, is_home: true, player: 'A' }] };
    assert.equal(normalizeLiveEvents(data, { swapped: true }).events[0].side, 'away');
    assert.equal(normalizeLiveEvents(data).events[0].saved, true);
    assert.deepEqual(normalizeLiveEvents(null), { scorers: [], events: [] });
  });
});

describe('ce qui vient de se passer', () => {
  const match = (h, a, extra = {}) => ({
    id: 1, minute: 62, home: { name: 'Lens', score: h }, away: { name: 'Paris SG', score: a }, scorers: [], events: [], ...extra,
  });
  const goal = (side, player, kind = 'regular') => ({ side, player, kind, label: "61'" });
  const event = (type, side, extra = {}) => ({ type, side, key: `${type}|${side}`, minute: 61, label: "61'", player: 'Dembélé', ...extra });

  it('ne dit rien au premier relevé ni sans changement', () => {
    assert.equal(matchMoment(undefined, match(2, 1)), null);
    assert.equal(matchMoment(match(1, 1), match(1, 1)), null);
  });

  it('annonce le but avec son buteur, ou sans s’il n’est pas encore connu', () => {
    const known = match(1, 1, { scorers: [goal('home', 'Thauvin'), goal('away', 'Dembélé', 'penalty')] });
    assert.equal(momentTexts(matchMoment(match(1, 0), known), known).sub, "Penalty de Dembélé · 61'");
    // Un seul buteur connu pour deux buts : ce n'est pas lui qui vient de marquer.
    const late = match(2, 0, { scorers: [goal('home', 'Thauvin')] });
    assert.equal(matchMoment(match(1, 0), late).player, null);
    assert.equal(momentTexts(matchMoment(match(1, 0), late), late).sub, "Lens · 62'");
  });

  it('annonce une seule fois un but annulé', () => {
    const cancelled = match(1, 1, { events: [event('goal_cancelled', 'home')] });
    const moment = matchMoment(match(2, 1), cancelled);
    assert.equal(moment.type, 'cancelled');
    assert.equal(momentTexts(moment, cancelled).sub, 'Annulé par la VAR, on revient à 1:1');
    assert.equal(matchMoment(match(1, 1), cancelled, { now: 1e6, cancelledAt: 1e6 - 30_000 }), null);
    const before = match(2, 1, { scorers: [goal('home', 'Thauvin'), goal('home', 'Sotoca')] });
    assert.equal(matchMoment(before, match(1, 1)).player, 'Sotoca');
    // Sans décision VAR connue, on n'invente pas la raison.
    assert.equal(momentTexts(matchMoment(match(2, 1), match(1, 1)), match(1, 1)).sub, 'Annulé, on revient à 1:1');
  });

  it('annonce les penaltys récents, le but passant avant', () => {
    const awarded = match(1, 1, { events: [event('penalty', 'away')] });
    assert.equal(matchMoment(match(1, 1), awarded).type, 'penalty');
    assert.equal(matchMoment(match(1, 0), awarded).type, 'goal');
    assert.equal(matchMoment(match(1, 1), { ...awarded, minute: 80 }), null);
    const missed = match(1, 1, { events: [event('penalty', 'away'), event('penalty_missed', 'away', { saved: true })] });
    assert.equal(momentTexts(matchMoment(awarded, missed), missed).head, 'ARRÊTÉ !');
  });

  it('résume l’effet sur le prono', () => {
    assert.deepEqual(pronoNow({ detail: 'exact', points: 5 }), { text: "Score exact pour l'instant : +5", good: true });
    assert.equal(pronoNow({ detail: 'miss', points: 0 }).good, false);
    assert.equal(pronoNow(null), null);
  });
});

describe('classement live', () => {
  const row = (position, team_id, points, gf, ga, played = 2) => ({
    position, team_id, team_name: `Club ${team_id}`, points, goals_for: gf, goals_against: ga, played,
    zone_key: position === 1 ? 'cl' : null,
  });
  const game = (id, h, a, hs, as, status, day) => ({
    id, home_bsd_team_id: h, away_bsd_team_id: a, home_team_name: `Club ${h}`, away_team_name: `Club ${a}`,
    home_score: hs, away_score: as, status, kickoff_at: `2026-12-${day}T20:00:00Z`,
  });
  const table = [row(1, 10, 6, 4, 1), row(2, 20, 4, 3, 2), row(3, 30, 1, 1, 3), row(4, 40, 0, 1, 3)];
  const past = [
    game(1, 10, 20, 2, 1, 'finished', '01'), game(2, 30, 40, 1, 1, 'finished', '01'),
    game(3, 10, 30, 2, 0, 'finished', '08'), game(4, 20, 40, 2, 0, 'finished', '08'),
  ];

  it('ajoute les matchs en cours, déplace les clubs mais pas les zones', () => {
    const live = buildLiveTable(table, [...past, game(5, 40, 10, 0, 1, 'live', '15'), game(6, 20, 30, 4, 0, 'live', '15')]);
    assert.equal(live.matches, 2);
    assert.deepEqual(live.rows.map(r => [r.team_id, r.position, r.official_position, r.points]),
      [[10, 1, 1, 9], [20, 2, 2, 7], [30, 3, 3, 1], [40, 4, 4, 0]]);
    const upset = buildLiveTable(table, [...past, game(5, 20, 10, 3, 0, 'live', '15')]);
    assert.deepEqual(upset.rows.slice(0, 2).map(r => [r.team_id, r.official_position, r.zone_key]), [[20, 2, 'cl'], [10, 1, null]]);
    assert.deepEqual(upset.rows[0].live, { matchId: 5, home: 3, away: 0, result: 'win' });
    assert.equal(upset.rows[2].live, null);
  });

  it('ne compte pas deux fois un match déjà dans l’officiel', () => {
    const counted = table.map(r => ({ ...r, played: 3 }));
    assert.equal(buildLiveTable(counted, [...past, game(5, 20, 10, 3, 0, 'live', '15'), game(6, 30, 40, 0, 0, 'live', '15')]), null);
  });

  it('garde le match qui vient de finir tant que l’officiel ne l’a pas', () => {
    const live = buildLiveTable(table, [...past, game(5, 20, 10, 3, 0, 'finished', '15'), game(6, 30, 40, 0, 0, 'live', '15')]);
    assert.equal(live.rows[0].team_id, 20);
    assert.equal(live.rows[0].live, null);
  });

  it('respecte l’ordre officiel entre clubs à égalité qui ne jouent pas', () => {
    const tied = [row(1, 10, 3, 1, 1), row(2, 20, 3, 5, 1), row(3, 30, 1, 1, 3), row(4, 40, 0, 1, 3)];
    const live = buildLiveTable(tied, [...past, game(6, 30, 40, 0, 0, 'live', '15')]);
    assert.deepEqual(live.rows.map(r => r.team_id), [10, 20, 30, 40]);
  });

  it('ignore les matchs hors championnat et l’absence de direct', () => {
    assert.equal(buildLiveTable(table, past), null);
    assert.equal(buildLiveTable(table, [...past, game(9, 10, 99, 1, 0, 'live', '15')]), null);
    const full = table.map(r => ({ ...r, played: 8 }));
    const eight = Array.from({ length: 8 }, (_, i) => game(100 + i, 10, 20, 1, 0, 'finished', `0${i + 1}`));
    assert.equal(buildLiveTable(full, [...eight, game(9, 10, 20, 1, 0, 'live', '15')], { code: 'LDC' }), null);
  });
});
