/**
 * Buteurs, penaltys et buts annulés tirés des incidents BSD d'un match en cours.
 *
 * Attention au sens des décisions VAR : `confirmed: false` veut dire que la VAR a
 * renversé la décision nommée. « penaltyNotAwarded » non confirmé est donc un penalty
 * accordé (suivi d'un tir 27 fois sur 27), « goalAwarded » non confirmé un but annulé.
 */

/** « A. J. Bah » → « Bah » : les cartes n'ont pas la place pour les initiales. */
export function shortPlayerName(name) {
  const full = String(name ?? '').trim();
  return full.replace(/^(?:\p{L}{1,2}\.[\s-]*)+/u, '') || full || null;
}

function minuteLabel(incident) {
  if (incident.minute == null) return '';
  return incident.added_time ? `${incident.minute}+${incident.added_time}'` : `${incident.minute}'`;
}

function varEventType(incident) {
  if (incident.confirmed !== false) return null;
  if (incident.decision === 'penaltyNotAwarded') return 'penalty';
  if (incident.decision === 'goalAwarded') return 'goal_cancelled';
  return null;
}

/** @param {{ swapped?: boolean }} options swapped : domicile et extérieur inversés par rapport à BSD */
export function normalizeLiveEvents(data, { swapped = false } = {}) {
  const incidents = (data?.incidents ?? [])
    .filter(i => i && typeof i.is_home === 'boolean')
    .map((i, index) => ({ i, index, at: Number(i.minute ?? 0) + Number(i.added_time ?? 0) / 100 }))
    // BSD liste du plus récent au plus ancien.
    .sort((a, b) => a.at - b.at || b.index - a.index);

  const scorers = [];
  const events = [];
  for (const { i } of incidents) {
    const side = i.is_home !== swapped ? 'home' : 'away';
    const common = { side, player: shortPlayerName(i.player), minute: i.minute ?? null, label: minuteLabel(i) };
    if (i.type === 'goal') {
      // Pour un but contre son camp, BSD donne le camp qui en profite.
      const kind = /own/i.test(i.goal_type ?? '') ? 'own' : /pen/i.test(i.goal_type ?? '') ? 'penalty' : 'regular';
      scorers.push({ ...common, kind });
      continue;
    }
    const type = i.type === 'penalty_missed' ? 'penalty_missed' : i.type === 'varDecision' ? varEventType(i) : null;
    if (!type) continue;
    events.push({
      ...common,
      type,
      saved: type === 'penalty_missed' && i.reason === 'saved',
      key: `${type}|${side}|${i.minute}|${i.added_time ?? 0}`,
    });
  }
  return { scorers, events };
}
