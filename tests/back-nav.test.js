import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createBackNav } from '../public/js/backNav.js';

/** Historique minimal : `go` est différé comme dans un navigateur (voir `flush`). */
function setup({ confirmExit = false, initialState = null } = {}) {
  const entries = [{ state: initialState }];
  let index = 0;
  let queued = [];
  const timers = [];
  const open = [];
  const closed = [];
  let exits = 0;
  let left = false;
  const history = {
    get state() { return entries[index].state; },
    pushState(state) { entries.splice(index + 1); entries.push({ state }); index += 1; },
    go(n) { queued.push(n); },
  };
  const nav = createBackNav({
    history,
    confirmExit,
    layers: () => open.map((name) => () => { closed.push(name); open.splice(open.indexOf(name), 1); }),
    onExitAttempt: () => { exits += 1; },
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length - 1; },
    clearTimer: (id) => { timers[id].fn = () => {}; },
  });
  const move = (n) => {
    if (index + n < 0) { left = true; return; }
    index += n;
    nav.onPopState();
  };
  return {
    nav, open, closed,
    flush() { while (queued.length) move(queued.shift()); },
    back() { move(-1); this.flush(); },
    forward() { if (index < entries.length - 1) move(1); this.flush(); },
    runTimers() { timers.splice(0).forEach(t => t.fn()); },
    get index() { return index; },
    get exits() { return exits; },
    get left() { return left; },
  };
}

describe('retour du téléphone', () => {
  it('ferme les niveaux un par un, du dessus vers le fond', () => {
    const t = setup();
    t.open.push('ligues'); t.nav.sync();
    t.open.push('match'); t.nav.sync();
    t.open.push('club'); t.nav.sync();
    t.back();
    assert.deepEqual(t.closed, ['club']);
    t.back(); t.back();
    assert.deepEqual(t.closed, ['club', 'match', 'ligues']);
    assert.equal(t.left, false);
    assert.equal(t.index, 0);
  });

  it("une fermeture à l'écran retire l'entrée sans rien fermer d'autre", () => {
    const t = setup();
    t.open.push('ligues', 'match'); t.nav.sync();
    t.open.pop(); t.nav.sync(); t.flush();
    assert.equal(t.index, 1);
    assert.deepEqual(t.closed, []);
    t.back();
    assert.deepEqual(t.closed, ['ligues']);
  });

  it('remplacer la vignette par la fiche garde un seul niveau', () => {
    const t = setup();
    t.open.push('vignette'); t.nav.sync();
    t.open.splice(0, 1, 'fiche'); t.nav.sync(); t.flush();
    assert.equal(t.index, 1);
    t.back();
    assert.deepEqual(t.closed, ['fiche']);
  });

  it("se réaligne si l'écran change pendant un retour programmé", () => {
    const t = setup();
    t.open.push('a', 'b'); t.nav.sync();
    t.open.length = 0; t.nav.sync();
    t.open.push('c'); t.nav.sync();
    t.flush();
    assert.equal(t.index, 1);
    assert.deepEqual(t.open, ['c']);
  });

  it('« suivant » ne rouvre pas un niveau fermé', () => {
    const t = setup();
    t.open.push('match'); t.nav.sync();
    t.back(); t.forward();
    assert.equal(t.index, 0);
    assert.deepEqual(t.open, []);
  });

  it("à l'accueil, il faut deux retours pour quitter", () => {
    const t = setup({ confirmExit: true });
    t.nav.sync();
    t.back();
    assert.equal(t.exits, 1);
    assert.equal(t.left, false);
    t.back();
    assert.equal(t.left, true);
  });

  it('la confirmation de sortie se réarme après le délai', () => {
    const t = setup({ confirmExit: true });
    t.nav.sync();
    t.back(); t.runTimers();
    t.back();
    assert.equal(t.exits, 2);
    assert.equal(t.left, false);
  });
});
