/** Calculs de l'écran Classement sur grand écran, sans affichage (voir desktopRanking.js). */

/** Adversaire à l'affiche : celui choisi, sinon le joueur juste devant, ou le deuxième pour le premier. */
export function pickRival(rows, left, chosenId = null) {
  const chosen = rows.find(r => r !== left && Number(r.userId) === Number(chosenId));
  if (chosen) return chosen;
  const i = rows.indexOf(left);
  return rows[i > 0 ? i - 1 : 1];
}

/** Places d'un joueur après les dernières journées ; vide s'il manque à l'une d'elles. */
export function placeSteps(history, userId, size = 8) {
  const steps = (history?.rounds ?? []).slice(-size).map(r => ({
    label: r.label,
    rank: r.rankings.find(x => Number(x.userId) === Number(userId))?.rank ?? null,
  }));
  return steps.some(s => s.rank == null) ? [] : steps;
}
