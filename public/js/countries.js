/**
 * Noms de pays BSD (en anglais) → français, via Intl.DisplayNames.
 * Un libellé inconnu est rendu tel quel.
 */

const key = name => String(name)
  .normalize('NFD')
  .replace(/\p{M}/gu, '')
  .toLowerCase()
  .replace(/&/g, 'and')
  .replace(/\bst\.? /g, 'saint ')
  .replace(/[^a-z]/g, '');

// Nations du football sans code ISO, et écritures que Intl ne connaît pas.
const OVERRIDES = {
  England: 'Angleterre',
  Scotland: 'Écosse',
  Wales: 'Pays de Galles',
  'Northern Ireland': 'Irlande du Nord',
  Kosovo: 'Kosovo',
};

// Autre écriture → code ISO.
const ALIASES = {
  USA: 'US',
  'United States of America': 'US',
  'Republic of Ireland': 'IE',
  'Ivory Coast': 'CI',
  'Czech Republic': 'CZ',
  Turkey: 'TR',
  'Korea Republic': 'KR',
  'Korea DPR': 'KP',
  'DR Congo': 'CD',
  'Congo DR': 'CD',
  'Democratic Republic of the Congo': 'CD',
  Congo: 'CG',
  'Republic of the Congo': 'CG',
  'Cabo Verde': 'CV',
  'Cape Verde Islands': 'CV',
  'The Gambia': 'GM',
  'China PR': 'CN',
  'IR Iran': 'IR',
  'FYR Macedonia': 'MK',
  Macedonia: 'MK',
  'Bosnia-Herzegovina': 'BA',
  Curacao: 'CW',
};

let dictionary = null;

function buildDictionary() {
  const en = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
  const fr = new Intl.DisplayNames(['fr'], { type: 'region', fallback: 'none' });
  const map = new Map();
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const a of letters) {
    for (const b of letters) {
      const english = en.of(a + b);
      const french = fr.of(a + b);
      if (english && french) map.set(key(english), french);
    }
  }
  for (const [name, code] of Object.entries(ALIASES)) map.set(key(name), fr.of(code));
  for (const [name, french] of Object.entries(OVERRIDES)) map.set(key(name), french);
  return map;
}

export function countryNameFr(name) {
  if (!name) return name;
  dictionary ??= buildDictionary();
  return dictionary.get(key(name)) ?? name;
}
