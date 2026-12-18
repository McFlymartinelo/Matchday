// Chargé de façon bloquante dans <head> pour appliquer le thème avant le
// premier rendu (évite le flash clair → sombre). Fichier séparé plutôt que
// script inline : la CSP n'autorise plus 'unsafe-inline' pour les scripts.
(function () {
  var t = localStorage.getItem('matchday_theme') === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = t === 'dark' ? '#0a0c14' : '#0B1524';
})();
