/** Notifications d'exemple pour la préprod : construites comme les vraies, sur un match inventé. */
import { buildLiveAlertPayload } from './liveAlerts.js';
import { buildReminderPayload, buildMorningReminderPayload } from './notifications.js';

const TEAMS = { home_team_name: 'Newcastle United', home_bsd_team_id: 4, away_team_name: 'Manchester City', away_bsd_team_id: 12 };
const GORDON = { side: 'home', player: 'Gordon', label: "12'", kind: 'regular' };
const FODEN = { side: 'away', player: 'Foden', label: "28'", kind: 'regular' };
const HAALAND = { side: 'away', player: 'Haaland', label: "43'", kind: 'regular' };
const SECOND = { ...HAALAND, label: "78'" };

function live(type, [home, away], event = {}, points = null) {
  return buildLiveAlertPayload(
    { ...TEAMS, id: null, home_score: home, away_score: away, live_minute: 43 },
    { type, ...event },
    { prono: { home_score: 1, away_score: 3, points } }
  );
}

const BUILDERS = {
  kickoff: () => live('kickoff', [0, 0]),
  goal: () => live('goal', [1, 2], { side: 'away', scorer: HAALAND, scorers: [GORDON, FODEN, HAALAND] }),
  halftime: () => live('halftime', [1, 2], { scorers: [GORDON, FODEN, HAALAND] }),
  end: () => live('end', [1, 3], { scorers: [GORDON, FODEN, HAALAND, SECOND] }, 3),
  before: () => buildReminderPayload({
    ...TEAMS, group_name: 'Les Potes', kickoff_at: new Date(Date.now() + 60 * 60000).toISOString(),
  }),
  morning: () => {
    const at = hours => new Date(Date.now() + hours * 3600000).toISOString();
    const matches = [
      { home_team_name: 'RC Lens', home_bsd_team_id: 99, away_team_name: 'LOSC Lille', away_bsd_team_id: 106, kickoff_at: at(2) },
      { ...TEAMS, kickoff_at: at(4) },
      { home_team_name: 'Paris Saint-Germain', home_bsd_team_id: 114, away_team_name: 'Olympique de Marseille', away_bsd_team_id: 98, kickoff_at: at(5) },
    ];
    return buildMorningReminderPayload({ ...matches[0], matches, pendingCount: 3, group_name: 'Les Potes' });
  },
};

export function buildPreview(type) {
  if (!Object.hasOwn(BUILDERS, type)) return null;
  const { android, ...payload } = BUILDERS[type]();
  // Pas de match réel derrière : le clic ouvre simplement l'écran des matchs.
  return { ...payload, url: '/?screen=matches', matchId: null, tag: 'apercu', renotify: true };
}
