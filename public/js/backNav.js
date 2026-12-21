/**
 * Geste / bouton retour du téléphone : ferme ce qui est ouvert au lieu de quitter l'app.
 *
 * L'historique du navigateur contient autant d'entrées qu'il y a de niveaux ouverts
 * (onglet autre que l'accueil, page, fenêtre, menu). On ne suit pas chaque ouverture :
 * `layers()` décrit l'état réel de l'écran, et `sync()` aligne l'historique dessus.
 * Fermer avec une croix ou revenir avec le geste aboutit donc au même endroit.
 */
const KEY = 'matchdayDepth';
const EXIT_DELAY_MS = 2800;
const TRAVERSAL_TIMEOUT_MS = 1000;

/**
 * @param {object} opts
 * @param {History} opts.history
 * @param {() => Array<() => void>} opts.layers fermetures possibles, du fond vers le dessus
 * @param {boolean} [opts.confirmExit] demander un deuxième retour avant de quitter l'app
 * @param {() => void} [opts.onExitAttempt] prévient qu'un deuxième retour quittera l'app
 */
export function createBackNav({ history, layers, confirmExit = false, onExitAttempt = () => {}, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let traversing = false;
  let traversalTimer = null;
  let exitArmed = false;

  const actual = () => Number(history.state?.[KEY]) || 0;
  const wanted = () => layers().length + (confirmExit && !exitArmed ? 1 : 0);

  function sync() {
    if (traversing) return;
    const diff = wanted() - actual();
    if (diff < 0) {
      // Fermé depuis l'écran : on retire les entrées devenues inutiles.
      traversing = true;
      traversalTimer = setTimer(() => { traversing = false; }, TRAVERSAL_TIMEOUT_MS);
      history.go(diff);
      return;
    }
    for (let i = 0; i < diff; i += 1) {
      history.pushState({ ...history.state, [KEY]: actual() + 1 }, '');
    }
  }

  function onPopState() {
    if (traversing) {
      traversing = false;
      clearTimer(traversalTimer);
      sync();
      return;
    }
    for (let excess = wanted() - actual(); excess > 0; excess -= 1) {
      const top = layers().at(-1);
      if (top) {
        top();
        continue;
      }
      exitArmed = true;
      onExitAttempt();
      setTimer(() => { exitArmed = false; sync(); }, EXIT_DELAY_MS);
      break;
    }
    sync();
  }

  return { sync, onPopState };
}

/** Branche le retour sur la page : tout changement d'écran réaligne l'historique. */
export function startBackNav(opts) {
  const nav = createBackNav({ history: window.history, ...opts });
  // Le contenu est rendu à la main : le navigateur ne doit pas restaurer le défilement.
  window.history.scrollRestoration = 'manual';
  window.addEventListener('popstate', nav.onPopState);
  new MutationObserver(nav.sync).observe(document.body, {
    childList: true, subtree: true, attributes: true, attributeFilter: ['class'],
  });
  nav.sync();
}
