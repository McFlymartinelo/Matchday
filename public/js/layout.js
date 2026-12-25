/** Mêmes seuils que la section « Tablette » de styles.css (un téléphone couché reste un téléphone). */
const tabletQuery = window.matchMedia('(min-width: 700px) and (min-height: 500px)');

export function isTablet() {
  return tabletQuery.matches;
}
