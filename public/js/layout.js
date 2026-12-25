/** Mêmes seuils que la section « Tablette » de styles.css (un téléphone couché reste un téléphone). */
const tabletQuery = window.matchMedia('(min-width: 600px) and (min-device-width: 580px) and (min-device-height: 580px)');

export function isTablet() {
  return tabletQuery.matches;
}
