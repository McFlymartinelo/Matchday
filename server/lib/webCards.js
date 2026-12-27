/**
 * Notification de la PWA, tirée de la même carte que celle de l'app Android
 * (androidCards.js). Android y dessine titre, texte et boutons ; l'image est à nous.
 */
import { cardUrl } from './cardLink.js';
import { clubCrestUrl } from './clubCodes.js';

const imageTeam = ({ id, code, name }) => ({ id, code, name });

/** Écusson de l'équipe qui marque, sinon de celle qui mène, sinon les deux. */
function matchIcon({ home, away, score, scoredBy, reminder }) {
  const [h, a] = reminder ? [0, 0] : score;
  const side = scoredBy ?? (h > a ? 'home' : a > h ? 'away' : null);
  if (side) return clubCrestUrl({ home, away }[side].id);
  return home.id && away.id ? cardUrl({ kind: 'duo', home: imageTeam(home), away: imageTeam(away) }) : null;
}

function standingsUrl({ groupId, competitionId }) {
  const params = new URLSearchParams({ screen: 'standings' });
  if (groupId) params.set('group', groupId);
  if (competitionId) params.set('comp', competitionId);
  return `/?${params}`;
}

function withImages(notification, { icon, image }) {
  return { ...notification, ...(icon ? { icon } : {}), ...(image ? { image } : {}) };
}

export function matchNotification(card, { type, groupId = null, competitionId = null, suffix = '' } = {}) {
  const { home, away, reminder } = card;
  const middle = reminder || type === 'kickoff' ? '–' : card.score.join('–');
  const right = card.verdictHit || card.verdict || (type === 'kickoff' && card.prono ? 'Bonne chance' : '');
  const actions = [{ action: 'match', title: reminder ? 'Pronostiquer' : 'Voir le match' }];
  if (type === 'end') actions.push({ action: 'standings', title: 'Classement', url: standingsUrl({ groupId, competitionId }) });
  return withImages({
    title: `${home.code} ${middle} ${away.code}`,
    body: card.line.join('') + suffix,
    actions,
  }, {
    icon: matchIcon(card),
    image: cardUrl({
      kind: 'match',
      home: imageTeam(home),
      away: imageTeam(away),
      middle: reminder ? card.kickoff : card.score,
      hot: card.scoredBy ?? null,
      label: card.label,
      scorers: card.scorers ?? null,
      prono: card.prono || null,
      right,
      hit: Boolean(card.verdictHit),
    }),
  });
}

export function morningNotification(card) {
  return withImages({
    title: card.title,
    body: card.text,
    actions: [{ action: 'match', title: 'Pronostiquer' }],
  }, {
    image: cardUrl({
      kind: 'morning',
      matches: card.matches.map(m => ({ home: imageTeam(m.home), away: imageTeam(m.away), time: m.time })),
    }),
  });
}
