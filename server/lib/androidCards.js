/**
 * Contenu des notifications de l'app Android. L'app ne fait que les dessiner
 * (android/…/MatchNotification.kt) : textes et choix restent ici.
 */
import { displayTeamName } from '../../public/js/teamNames.js';
import { clubCode } from './clubCodes.js';

/** Passé ce délai (secondes), une notification non reçue n'a plus d'intérêt. */
const TTL = { live: 2 * 3600, reminder: 3600, morning: 12 * 3600, notice: 3600 };
const MAX_MORNING_ROWS = 4;
const MAX_SCORER_LINES = 3;

function team(match, side) {
  const name = match[`${side}_team_name`];
  const id = Number(match[`${side}_bsd_team_id`]);
  return { id: id > 0 ? id : null, code: clubCode(id, name), name: displayTeamName(name) };
}

/** « Haaland 43', 78' » par joueur ; le dernier but est marqué d'un ballon. */
function scorerLines(scorers, side, latest) {
  const byPlayer = new Map();
  for (const goal of scorers) {
    if (goal.side !== side) continue;
    const key = `${goal.player ?? 'But'}${goal.kind === 'own' ? ' (csc)' : ''}`;
    const entry = byPlayer.get(key) ?? { minutes: [], latest: false };
    entry.minutes.push(goal.kind === 'penalty' ? `${goal.label} (pen.)` : goal.label);
    if (goal === latest) entry.latest = true;
    byPlayer.set(key, entry);
  }
  const lines = [...byPlayer].map(([name, e]) => `${e.latest ? '⚽ ' : ''}${name} ${e.minutes.filter(Boolean).join(', ')}`.trim());
  return lines.join(lines.length > MAX_SCORER_LINES ? ' · ' : '\n');
}

function pronoStatus(prono, h, a) {
  if (Number(prono.home_score) === h && Number(prono.away_score) === a) return 'exact';
  return Number(prono.home_score) >= h && Number(prono.away_score) >= a ? 'possible' : 'lost';
}

export function liveCard(match, event, { prono = null, url }) {
  const h = Number(match.home_score) || 0;
  const a = Number(match.away_score) || 0;
  const pronoText = prono && `${prono.home_score}–${prono.away_score}`;
  const status = prono && pronoStatus(prono, h, a);
  const scorers = event.scorers?.length ? event.scorers : null;
  const card = {
    kind: 'match',
    id: match.id,
    home: team(match, 'home'),
    away: team(match, 'away'),
    score: [h, a],
    scoredBy: event.type === 'goal' ? event.side ?? null : null,
    scorers: scorers && ['home', 'away'].map(side => scorerLines(scorers, side, event.scorer)),
    prono: pronoText && `Ton prono ${pronoText}`,
    verdict: '',
    verdictHit: '',
    url,
    ttl: TTL.live,
  };
  const during = { exact: 'pile dessus 🎯', possible: 'jouable', lost: '' }[status] ?? '';
  const shortProno = prono ? ` · prono ${pronoText} ${during}`.trimEnd() : '';
  const verdict = { exact: 'Pile dessus 🎯', possible: 'Encore jouable', lost: 'Plus possible' }[status] ?? '';

  switch (event.type) {
    case 'kickoff':
      return { ...card, label: 'C’est parti', line: [`C’est parti !${prono ? ` · Ton prono ${pronoText}` : ''}`, '', ''] };
    case 'goal': {
      const minute = event.scorer?.label || (match.live_minute != null ? `${match.live_minute}'` : '');
      const who = event.scorer?.player ?? (event.side ? card[event.side].name : 'But');
      return {
        ...card,
        label: minute ? `But, ${minute}` : 'But',
        line: [`⚽ ${who} ${minute}`.trim() + shortProno, '', ''],
        verdict,
      };
    }
    case 'halftime':
      return { ...card, label: 'Mi-temps', line: [`Mi-temps${shortProno}`, '', ''], verdict };
    default: {
      const points = prono?.points == null ? null : Number(prono.points);
      const won = points > 0 ? `+${points} pt${points > 1 ? 's' : ''}` : '';
      const exact = status === 'exact' ? 'Score exact 🎯' : '';
      const outcome = won ? '' : points === 0 ? 'Pas de point' : exact;
      const after = won && exact ? ` · ${exact}` : '';
      return {
        ...card,
        label: 'Terminé',
        line: [won || outcome ? `Fin · ${outcome}` : 'Fin du match', won, after],
        verdict: outcome,
        verdictHit: won && [exact, won].filter(Boolean).join(' '),
      };
    }
  }
}

export function reminderCard(target, { lead, time, url }) {
  return {
    kind: 'match',
    id: target.match_id,
    reminder: true,
    home: team(target, 'home'),
    away: team(target, 'away'),
    kickoff: time,
    label: lead,
    line: [`${lead} · `, 'prono manquant', ''],
    prono: 'Tu n’as pas encore pronostiqué',
    url,
    ttl: TTL.reminder,
  };
}

export function morningCard(target, { title, body, formatTime, url }) {
  const matches = target.matches ?? [target];
  return {
    kind: 'morning',
    id: target.group_id,
    title,
    text: body,
    matches: matches.slice(0, MAX_MORNING_ROWS).map(m => ({
      home: team(m, 'home'), away: team(m, 'away'), time: formatTime(m.kickoff_at),
    })),
    url,
    ttl: TTL.morning,
  };
}

export function noticeCard({ title, body, url }) {
  return { kind: 'notice', title, text: body, url, ttl: TTL.notice };
}
