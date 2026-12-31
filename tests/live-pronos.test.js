import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window ??= { matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} };
globalThis.document ??= { addEventListener() {}, documentElement: { dataset: {} } };
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };

const { livePronoRows, livePronoCount } = await import('../public/js/livePronos.js');

const SCORING = { exact: 3, diff: 2, winner: 1 };
const prono = (id, name, h, a) => ({ user_id: id, display_name: name, home_score: h, away_score: a });
const GROUP = [prono(1, 'Zoé', 2, 1), prono(2, 'Léa', 1, 1), prono(3, 'Hugo', 3, 1), prono(4, 'Karim', 1, 0)];
const order = (score, me = 1) => livePronoRows(GROUP, score, SCORING, me).map(r => `${r.name} ${r.points}`);

test('la liste se reclasse à chaque score, du plus de points au moins', () => {
  assert.deepEqual(order([1, 1]), ['Léa 3', 'Hugo 0', 'Karim 0', 'Toi 0']);
  assert.deepEqual(order([2, 1]), ['Toi 3', 'Karim 2', 'Hugo 1', 'Léa 0']);
});

test('le barème du groupe est respecté', () => {
  const rows = livePronoRows(GROUP, [2, 1], { exact: 10, diff: 5, winner: 0 }, 99);
  assert.deepEqual(rows.map(r => r.points), [10, 5, 0, 0]);
  assert.equal(rows.some(r => r.mine), false);
});

test('sans score connu, aucun point n’est annoncé', () => {
  assert.deepEqual(livePronoRows(GROUP, null, SCORING, 1).map(r => r.points), [null, null, null, null]);
  assert.equal(livePronoCount(livePronoRows(GROUP, null, SCORING, 1)), '');
});

test('un joueur sans prono n’est pas listé', () => {
  assert.equal(livePronoRows([prono(5, 'Tom', null, null)], [0, 0], SCORING, 1).length, 0);
});

test('le résumé compte les joueurs qui ont des points', () => {
  const count = (score) => livePronoCount(livePronoRows(GROUP, score, SCORING, 1));
  assert.equal(count([2, 1]), '3 avec des points');
  assert.equal(count([1, 1]), '1 avec des points');
  assert.equal(count([0, 3]), 'Aucun point');
});
