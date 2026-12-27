/**
 * Radar des joueurs : notes de 0 à 99 qui situent un joueur parmi ceux de son
 * poste dans son championnat (90 = mieux que 90 % d'entre eux). Fonctions pures.
 */

/** Champs BSD gardés pour chaque joueur d'un match (les zéros ne sont pas stockés). */
export const STAT_FIELDS = [
  'minutes_played', 'goals', 'expected_goals', 'expected_assists', 'total_shots', 'key_pass',
  'total_pass', 'accurate_pass', 'total_long_balls', 'accurate_long_balls', 'won_contest',
  'duel_won', 'duel_lost', 'aerial_won', 'aerial_lost', 'total_tackle', 'interception',
  'total_clearance', 'ball_recovery', 'progressive_ball_carries_count', 'saves', 'goals_conceded',
  'goals_prevented', 'good_high_claim', 'accurate_keeper_sweeper',
];

const MIN_MINUTES = 450;
/** En début de saison personne n'a 450 minutes : on demande alors 40 % du temps de jeu possible. */
const MIN_SHARE = 0.4;
const MIN_PEERS = 5;

const per90 = (...keys) => p => keys.reduce((sum, k) => sum + (p[k] ?? 0), 0) / p.minutes_played * 90;
const ratio = (won, total) => p => (p[total] ? (p[won] ?? 0) / p[total] * 100 : null);
const share = (won, lost) => (p) => {
  const total = (p[won] ?? 0) + (p[lost] ?? 0);
  return total ? (p[won] ?? 0) / total * 100 : null;
};
/** short : libellé autour du graphique, une entrée par ligne. */
const axis = (name, short, value, opts = {}) => ({ name, short, value, percent: false, lowerIsBetter: false, ...opts });
const percent = { percent: true };

const DUELS = axis('Duels gagnés', ['Duels', 'gagnés'], share('duel_won', 'duel_lost'), percent);
const CARRIES = axis('Courses vers l’avant', ['Courses', 'vers l’avant'], per90('progressive_ball_carries_count'));
const KEY_PASSES = axis('Passes clés', ['Passes', 'clés'], per90('key_pass'));
const XA = axis('Passes déc. attendues (xA)', ['xA'], per90('expected_assists'));
const DRIBBLES = axis('Dribbles réussis', ['Dribbles', 'réussis'], per90('won_contest'));
const RECOVERIES = axis('Ballons récupérés', ['Ballons', 'récupérés'], per90('ball_recovery'));
const PASSES = axis('Passes réussies', ['Passes', 'réussies'], ratio('accurate_pass', 'total_pass'), percent);

export const AXES = {
  F: [
    axis('Buts', ['Buts'], per90('goals')),
    axis('Buts attendus (xG)', ['xG'], per90('expected_goals')),
    axis('Tirs', ['Tirs'], per90('total_shots')),
    DRIBBLES, DUELS, CARRIES, KEY_PASSES, XA,
  ],
  M: [
    KEY_PASSES, XA, DRIBBLES, CARRIES, DUELS, RECOVERIES,
    axis('Tacles et interceptions', ['Tacles +', 'intercept.'], per90('total_tackle', 'interception')),
    PASSES,
  ],
  D: [
    DUELS,
    axis('Duels aériens gagnés', ['Duels', 'aériens'], share('aerial_won', 'aerial_lost'), percent),
    axis('Tacles', ['Tacles'], per90('total_tackle')),
    axis('Interceptions', ['Intercep-', 'tions'], per90('interception')),
    axis('Dégagements', ['Dégagements'], per90('total_clearance')),
    RECOVERIES, CARRIES, PASSES,
  ],
  G: [
    axis('Tirs arrêtés', ['Tirs arrêtés'], share('saves', 'goals_conceded'), percent),
    axis('Buts évités', ['Buts', 'évités'], per90('goals_prevented')),
    axis('Arrêts', ['Arrêts'], per90('saves')),
    axis('Ballons captés en l’air', ['Ballons', 'captés'], per90('good_high_claim')),
    axis('Sorties réussies', ['Sorties réussies'], per90('accurate_keeper_sweeper')),
    axis('Longs ballons réussis', ['Longs', 'ballons'], ratio('accurate_long_balls', 'total_long_balls'), percent),
    PASSES,
    axis('Buts encaissés', ['Buts', 'encaissés'], per90('goals_conceded'), { lowerIsBetter: true }),
  ],
};

/** Lignes BSD d'un match, réduites aux joueurs entrés en jeu et aux champs utiles. */
export function compactMatchStats(rows) {
  return (rows ?? []).filter(r => r.player_id && r.minutes_played > 0).map((r) => {
    const out = { id: r.player_id, team: r.team_id };
    for (const k of STAT_FIELDS) {
      const n = Number(r[k]);
      if (n) out[k] = Math.round(n * 1000) / 1000;
    }
    return out;
  });
}

/** Totaux de la saison par joueur ; `team` est celle de son dernier match (liste triée par date). */
export function sumPlayers(matchStats) {
  const players = new Map();
  for (const row of matchStats.flat()) {
    const total = players.get(row.id) ?? { id: row.id };
    total.team = row.team;
    for (const k of STAT_FIELDS) if (row[k]) total[k] = (total[k] ?? 0) + row[k];
    players.set(row.id, total);
  }
  return players;
}

/** Temps de jeu demandé, d'après le joueur le plus utilisé du championnat. */
export function requiredMinutes(players) {
  const most = Math.max(0, ...[...players].map(p => p.minutes_played));
  return Math.min(MIN_MINUTES, Math.round(most * MIN_SHARE));
}

/** Part des autres joueurs que celui-ci dépasse, de 0 à 99 ; null sans valeur. */
function score(value, values, lowerIsBetter) {
  if (value == null || values.length < 2) return null;
  const beaten = values.filter(v => (lowerIsBetter ? v > value : v < value)).length;
  return Math.min(99, Math.round(beaten / (values.length - 1) * 100));
}

/**
 * @param {Array} players totaux des joueurs d'un même poste, déjà filtrés sur le temps de jeu
 * @returns {{axes: Array, players: Array}|null} null si le groupe est trop petit pour comparer
 */
export function buildRadar(players, position) {
  if (players.length < MIN_PEERS) return null;
  const axes = AXES[position];
  const table = axes.map(a => players.map(a.value));
  const known = table.map(column => column.filter(v => v != null));
  return {
    axes: axes.map(({ name, short, percent: isPercent }) => ({ name, short, percent: isPercent })),
    players: players.map((p, i) => ({
      id: p.id,
      team: p.team,
      minutes: p.minutes_played,
      values: table.map(column => (column[i] == null ? null : Math.round(column[i] * 100) / 100)),
      scores: axes.map((a, k) => score(table[k][i], known[k], a.lowerIsBetter)),
    })),
  };
}
