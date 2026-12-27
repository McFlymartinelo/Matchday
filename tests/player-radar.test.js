import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, unlinkSync } from 'node:fs';

process.env.NODE_ENV = 'test';
process.env.TEST_DB_PATH = 'data/test-player-radar.db';
process.env.TURSO_DATABASE_URL = '';
process.env.TURSO_AUTH_TOKEN = '';
process.env.BSD_READ_TOKEN = 'test-token';
process.env.BSD_BASE_URL = 'http://bsd.test';
const removeDb = () => ['', '-wal', '-shm'].forEach((s) => { if (existsSync(process.env.TEST_DB_PATH + s)) unlinkSync(process.env.TEST_DB_PATH + s); });
removeDb();

const { compactMatchStats, sumPlayers, requiredMinutes, buildRadar, AXES } = await import('../server/lib/playerRadar.js');
const { migrate, run, get, closeDb } = await import('../server/db/connection.js');
const { getPlayerRadar, syncPlayerStats, clearPlayerRadarCache } = await import('../server/services/playerRadar.js');

const striker = (id, goals, extra = {}) => ({ id, team: 1, minutes_played: 900, goals, ...extra });

describe('calcul du radar', () => {
  it('ne garde que les joueurs entrés en jeu et les stats non nulles', () => {
    assert.deepEqual(compactMatchStats([
      { player_id: 1, team_id: 9, minutes_played: 90, goals: 2, saves: 0, expected_goals: 0.12345, rating: 8 },
      { player_id: 2, team_id: 9, minutes_played: 0 },
    ]), [{ id: 1, team: 9, minutes_played: 90, goals: 2, expected_goals: 0.123 }]);
  });

  it('additionne les matchs et retient le dernier club', () => {
    const total = sumPlayers([[{ id: 1, team: 9, minutes_played: 90, goals: 2 }], [{ id: 1, team: 8, minutes_played: 45, goals: 1 }]]).get(1);
    assert.deepEqual(total, { id: 1, team: 8, minutes_played: 135, goals: 3 });
  });

  it('demande 450 minutes, moins en début de saison', () => {
    assert.equal(requiredMinutes([{ minutes_played: 1500 }]), 450);
    assert.equal(requiredMinutes([{ minutes_played: 270 }]), 108);
    assert.equal(requiredMinutes([]), 0);
  });

  it('note chaque joueur par la part des autres qu’il dépasse', () => {
    const { players } = buildRadar([0, 5, 10, 15, 20].map((g, i) => striker(i + 1, g)), 'F');
    assert.deepEqual(players.map(p => p.scores[0]), [0, 25, 50, 75, 99]);
    assert.equal(players[4].values[0], 2); // 20 buts en 900 minutes
  });

  it('inverse la note des buts encaissés', () => {
    const keepers = [5, 10, 15, 20, 25].map((n, i) => ({ id: i, minutes_played: 900, goals_conceded: n }));
    const { axes, players } = buildRadar(keepers, 'G');
    const i = axes.findIndex(a => a.name === 'Buts encaissés');
    assert.equal(players[0].scores[i], 99);
    assert.equal(players[4].scores[i], 0);
  });

  it('laisse vide un pourcentage sans tentative et refuse un groupe trop petit', () => {
    const list = [1, 2, 3, 4, 5].map(i => striker(i, i, i === 1 ? {} : { duel_won: i, duel_lost: 5 }));
    const { axes, players } = buildRadar(list, 'F');
    const i = axes.findIndex(a => a.name === 'Duels gagnés');
    assert.equal(players[0].values[i], null);
    assert.equal(players[0].scores[i], null);
    assert.equal(buildRadar(list.slice(1), 'F'), null);
  });

  it('a huit stats par poste', () => {
    for (const position of ['G', 'D', 'M', 'F']) assert.equal(AXES[position].length, 8);
  });
});

describe('radar depuis BSD', () => {
  const realFetch = globalThis.fetch;
  let calls = [];
  let sheet = 24;
  // Joueurs 1 à 24 : les douze premiers au club 10, tous attaquants, buts croissants.
  const people = Array.from({ length: 24 }, (_, i) => i + 1);
  const team = id => (id <= 12 ? 10 : 11);
  const answer = (path) => {
    if (/events\/\d+\/player-stats/.test(path)) return { player_stats: people.slice(0, sheet).map(id => ({ player_id: id, team_id: team(id), minutes_played: 90, goals: id })) };
    const squad = path.match(/teams\/(\d+)\/squad/);
    if (squad) return { players: people.filter(id => team(id) === Number(squad[1])).map(id => ({ id, name: `Joueur ${id}`, position: 'F' })) };
    const player = path.match(/players\/(\d+)\/$/);
    if (player) return { id: Number(player[1]), name: `Joueur ${player[1]}`, position: 'F', current_team: { id: Number(player[1]) === 99 ? 77 : team(Number(player[1])), name: 'Club' } };
    return {};
  };

  before(async () => {
    globalThis.fetch = async (url) => {
      const path = new URL(url).pathname;
      calls.push(path);
      return Response.json(answer(path));
    };
    await migrate();
    await run("INSERT INTO competitions (id, code, bsd_league_id, nom, pays, couleur, couleur_bg, saison_active) VALUES (1, 'L1', 6, 'Ligue 1', 'France', '#000', '#fff', '2026-2027')");
    for (const [event, home, away, status] of [[501, 10, 11, 'finished'], [502, 11, 10, 'finished'], [503, 10, 11, 'scheduled']]) {
      await run(
        `INSERT INTO matches (competition_id, bsd_event_id, season, matchday, home_team_name, away_team_name, home_bsd_team_id, away_bsd_team_id, kickoff_at, status)
         VALUES (1, ?, '2026-2027', ?, ?, ?, ?, ?, '2026-10-01T19:00:00Z', ?)`,
        [event, event, `Club ${home}`, `Club ${away}`, home, away, status]
      );
    }
  });
  after(async () => {
    globalThis.fetch = realFetch;
    await closeDb();
    try { removeDb(); } catch { /* Windows garde parfois le fichier verrouillé */ }
  });

  it('n’enregistre pas une feuille de match incomplète', async () => {
    sheet = 5;
    assert.equal(await syncPlayerStats(), 0);
    sheet = 24;
  });

  it('lit chaque match terminé une seule fois et note le joueur', async () => {
    calls = [];
    const radar = await getPlayerRadar(24);
    assert.equal(radar.status, 'ready');
    assert.equal(radar.league, 'Ligue 1');
    assert.equal(radar.players.length, 24);
    const me = radar.players.find(p => p.id === 24);
    assert.deepEqual([me.name, me.club, me.minutes, me.values[0], me.scores[0]], ['Joueur 24', 'Club 11', 180, 24, 99]);
    assert.equal(calls.filter(p => p.includes('player-stats')).length, 2);

    clearPlayerRadarCache();
    calls = [];
    await getPlayerRadar(1);
    assert.equal(calls.filter(p => p.includes('player-stats')).length, 0);
    assert.equal(Number((await get('SELECT COUNT(*) AS n FROM match_player_stats')).n), 2);
  });

  it('signale un championnat non suivi', async () => {
    assert.deepEqual(await getPlayerRadar(99), { status: 'none' });
  });
});
