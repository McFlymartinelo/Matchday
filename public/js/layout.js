/** Mêmes seuils que la section « Tablette » de styles.css (un téléphone couché reste un téléphone). */
const tabletQuery = window.matchMedia('(min-width: 600px) and (min-device-width: 580px) and (min-device-height: 580px)');
/** Ordinateur : fenêtre large et souris ou pavé tactile (une tablette couchée garde sa mise en page). */
const desktopQuery = window.matchMedia('(min-width: 1200px) and (hover: hover) and (pointer: fine)');
/** Même seuil que le chat latéral dans styles.css. */
const ultrawideQuery = window.matchMedia('(min-width: 2200px)');

export function isTablet() {
  return tabletQuery.matches;
}

export function isDesktop() {
  return desktopQuery.matches;
}

export function isUltrawide() {
  return ultrawideQuery.matches;
}

export function onDesktopChange(listener) {
  desktopQuery.addEventListener('change', listener);
}
