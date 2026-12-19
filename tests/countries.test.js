import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { countryNameFr } from '../public/js/countries.js';

describe('countryNameFr', () => {
  it('traduit les pays courants', () => {
    assert.equal(countryNameFr('Egypt'), 'Égypte');
    assert.equal(countryNameFr('Sweden'), 'Suède');
    assert.equal(countryNameFr('Italy'), 'Italie');
    assert.equal(countryNameFr('Brazil'), 'Brésil');
  });

  it('gère les nations britanniques et les variantes d’écriture', () => {
    assert.equal(countryNameFr('England'), 'Angleterre');
    assert.equal(countryNameFr('Scotland'), 'Écosse');
    assert.equal(countryNameFr('Ivory Coast'), 'Côte d’Ivoire');
    assert.equal(countryNameFr("Cote d'Ivoire"), 'Côte d’Ivoire');
    assert.equal(countryNameFr('Bosnia and Herzegovina'), 'Bosnie-Herzégovine');
    assert.equal(countryNameFr('USA'), 'États-Unis');
  });

  it('laisse tel quel un libellé inconnu ou absent', () => {
    assert.equal(countryNameFr('Atlantis'), 'Atlantis');
    assert.equal(countryNameFr(null), null);
  });
});
