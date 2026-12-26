/** Ce qui vient de se passer entre deux relevés du direct. Fonctions pures, sans page. */

const SIDES = ['home', 'away'];
/** Un événement plus vieux que ça (en minutes de jeu) n'est plus annoncé. */
const FRESH_MINUTES = 6;
/** Score qui baisse et décision VAR arrivent parfois l'un après l'autre : une seule annonce. */
const SAME_CANCEL_MS = 5 * 60_000;

const PRIORITY = ['goal', 'missed', 'cancelled', 'penalty'];

function scorerOf(match, side) {
  const list = match.scorers.filter(s => s.side === side);
  // Le buteur peut arriver après le score : ne pas nommer celui du but précédent.
  return list.length === match[side].score ? list.at(-1) ?? null : null;
}

/** L'événement le plus marquant du match depuis le relevé précédent, ou null. */
export function matchMoment(prev, match, { now = Date.now(), cancelledAt = 0 } = {}) {
  if (!prev) return null;
  const found = [];
  const recentCancel = now - cancelledAt < SAME_CANCEL_MS;
  const seen = new Set(prev.events.map(e => e.key));
  const fresh = match.events.filter(e => !seen.has(e.key)
    && (match.minute == null || e.minute == null || match.minute - e.minute <= FRESH_MINUTES));

  for (const side of SIDES) {
    const delta = match[side].score - prev[side].score;
    if (delta > 0) {
      const scorer = scorerOf(match, side);
      found.push({ type: 'goal', side, player: scorer?.player ?? null, kind: scorer?.kind ?? null, label: scorer?.label || null });
    } else if (delta < 0 && !recentCancel) {
      const decision = match.events.findLast(e => e.type === 'goal_cancelled' && e.side === side);
      // Le score baisse parfois avant l'arrivée de la décision : le relevé précédent donne le buteur.
      const removed = decision ?? scorerOf(prev, side);
      found.push({ type: 'cancelled', side, player: removed?.player ?? null, label: removed?.label || null, byVar: Boolean(decision) });
    }
  }
  for (const e of fresh) {
    const base = { side: e.side, player: e.player, label: e.label || null };
    if (e.type === 'penalty') found.push({ type: 'penalty', ...base });
    else if (e.type === 'penalty_missed') found.push({ type: 'missed', saved: e.saved, ...base });
    else if (e.type === 'goal_cancelled' && !recentCancel && !found.some(f => f.type === 'cancelled')) {
      found.push({ type: 'cancelled', byVar: true, ...base });
    }
  }
  found.sort((a, b) => PRIORITY.indexOf(a.type) - PRIORITY.indexOf(b.type));
  return found[0] ?? null;
}

/** Textes de l'animation, de l'étiquette et du bandeau. */
export function momentTexts(moment, match, teamName = name => name) {
  const team = teamName(match[moment.side].name);
  const minute = moment.label || (match.minute != null ? `${match.minute}'` : '');
  const score = `${match.home.score}:${match.away.score}`;
  const join = (...parts) => parts.filter(Boolean).join(' · ');
  if (moment.type === 'goal') {
    const who = moment.player && `${{ penalty: 'Penalty de ', own: 'CSC de ' }[moment.kind] ?? ''}${moment.player}`;
    return {
      head: 'BUT', pill: 'But', sub: join(who || team, minute),
      title: `${moment.kind === 'penalty' ? 'Penalty marqué' : 'But'} pour ${team}`,
      detail: join(moment.kind === 'own' ? who : moment.player, minute),
    };
  }
  if (moment.type === 'cancelled') {
    return {
      head: 'BUT', style: 'cancel', dim: true, pill: 'But annulé',
      sub: `${moment.byVar ? 'Annulé par la VAR' : 'Annulé'}, on revient à ${score}`,
      title: `But annulé pour ${team}`, detail: join(moment.byVar && 'Décision de la VAR', minute),
    };
  }
  if (moment.type === 'missed') {
    return {
      head: moment.saved ? 'ARRÊTÉ !' : 'RATÉ !', style: 'long', dim: true,
      pill: moment.saved ? 'Penalty arrêté' : 'Penalty raté',
      sub: join(`Penalty de ${moment.player || team}`, minute),
      title: `Penalty ${moment.saved ? 'arrêté' : 'raté'}`, detail: join(moment.player ? `${moment.player} (${team})` : team, minute),
    };
  }
  return {
    head: 'PENALTY', style: 'long', pill: 'Penalty', sub: join(`Pour ${team}, après la VAR`, minute),
    title: `Penalty pour ${team}`, detail: join('Accordé par la VAR', minute),
  };
}

const PRONO_LABELS = { exact: 'Score exact', diff: 'Bon écart', winner: 'Bon vainqueur' };

/** Effet du score actuel sur le prono : { text, good }. */
export function pronoNow(prono) {
  if (!prono) return null;
  const label = PRONO_LABELS[prono.detail];
  return label
    ? { text: `${label} pour l'instant : +${prono.points}`, good: true }
    : { text: "Pas de point pour l'instant", good: false };
}
