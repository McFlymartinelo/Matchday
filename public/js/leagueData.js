/** Calculs de l'écran Ligues sur grand écran, sans affichage (voir desktopLeagues.js). */
import { parseKickoffDate } from './api.js';

/** Au-delà, les clubs à égalité se rangent en plusieurs piles. */
const STACK_SIZE = 4;

export const kickoffMs = m => parseKickoffDate(m.kickoff_at)?.getTime() ?? Infinity;
export const isOver = m => ['finished', 'FT', 'ended'].includes(m.status);
export const isOff = m => ['postponed', 'cancelled', 'canceled'].includes(m.status);

/** Clubs par total de points, du plus petit au plus grand : `x` de 0 à 1, puis pile et rang dans la pile. */
export function pointStacks(rows, stackSize = STACK_SIZE) {
  const byPoints = new Map();
  for (const r of rows) {
    const pts = Number(r.points ?? 0);
    if (!byPoints.has(pts)) byPoints.set(pts, []);
    byPoints.get(pts).push(r);
  }
  const totals = [...byPoints.keys()].sort((a, b) => a - b);
  const [low, high] = [totals[0], totals.at(-1)];
  return totals.map((pts) => {
    const clubs = byPoints.get(pts);
    const stacks = Math.ceil(clubs.length / stackSize);
    return {
      points: pts,
      x: high === low ? 0.5 : (pts - low) / (high - low),
      clubs: clubs.map((row, i) => ({ row, level: i % stackSize, shift: Math.floor(i / stackSize) - (stacks - 1) / 2 })),
    };
  });
}

/** Nombre d'écussons à faire tenir sur la largeur pour que deux piles voisines ne se touchent pas. */
export function slotCount(stacks) {
  const range = stacks.at(-1).points - stacks[0].points;
  const width = s => Math.max(...s.clubs.map(c => c.shift)) * 2 + 1;
  return Math.max(1, ...stacks.slice(1).map((s, i) =>
    range * (width(s) + width(stacks[i])) / 2 / (s.points - stacks[i].points)));
}

/** Matchs de la journée en cours, sinon de la prochaine ; un match reporté ne compte pas pour la choisir. */
export function currentRound(list, now = Date.now()) {
  const next = list
    .filter(m => !isOver(m) && !isOff(m) && (m.isLocked || kickoffMs(m) > now) && kickoffMs(m) !== Infinity)
    .sort((a, b) => kickoffMs(a) - kickoffMs(b))[0];
  if (!next) return { matchday: null, matches: [] };
  return {
    matchday: next.matchday ?? null,
    matches: list
      .filter(m => (next.matchday == null ? m === next : m.matchday === next.matchday))
      .sort((a, b) => kickoffMs(a) - kickoffMs(b) || a.id - b.id),
  };
}
