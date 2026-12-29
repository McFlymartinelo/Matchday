/**
 * Lignes dans l'ordre d'affichage du terrain. BSD liste chaque ligne de la droite
 * vers la gauche de l'équipe : c'est le bon sens en haut (extérieur, qui attaque
 * vers le bas), mais l'équipe du bas doit être retournée dans les deux sens.
 */
export function pitchRows(rows, side) {
  return side === 'home' ? rows.map(row => [...row].reverse()).reverse() : rows;
}
