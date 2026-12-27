/**
 * Clubs cités dans un titre d'actu, pour mettre leurs couleurs à l'affiche (écran Actus sur grand écran).
 * Les flux ne donnent pas les clubs : on reconnaît leurs noms usuels, par identifiant BSD (voir clubColors.js).
 */
const NAMES = {
  114: 'Paris Saint-Germain|Paris SG|PSG|Paris', 108: 'Paris FC', 98: 'Olympique de Marseille|Marseille|OM', 100: 'Olympique Lyonnais|Lyon|OL',
  101: 'AS Monaco|Monaco|ASM', 106: 'LOSC|Losc|Lille', 99: 'RC Lens|Lens', 97: 'Stade Rennais|Rennes', 105: 'Stade Brestois|Brest', 103: 'OGC Nice|Nice',
  112: 'RC Strasbourg|Strasbourg', 104: 'Toulouse|TFC', 107: 'Angers', 109: 'AJ Auxerre|Auxerre', 110: 'Lorient', 102: 'Le Havre', 1303: 'Troyes|ESTAC', 1619: 'Le Mans',
  1: 'Liverpool', 2: 'Bournemouth', 3: 'Aston Villa|Villa', 4: 'Newcastle United|Newcastle', 5: 'Brighton', 6: 'Fulham', 7: 'Sunderland', 9: 'Tottenham|Spurs',
  12: 'Manchester City|Man City|Man. City', 13: 'Chelsea', 14: 'Crystal Palace|Palace', 15: 'Nottingham Forest|Nottingham|Forest', 16: 'Brentford',
  17: 'Manchester United|Man United|Man Utd|Man. Utd|Man. United|MU', 18: 'Arsenal', 19: 'Leeds United|Leeds', 20: 'Everton', 200: 'Ipswich', 203: 'Coventry', 204: 'Hull City|Hull',
  44: 'FC Barcelone|Barcelone|Barcelona|Barca', 57: 'Real Madrid|Real', 54: 'Atletico Madrid|Atletico|Atleti', 51: 'Athletic Bilbao|Athletic Club|Athletic|Bilbao',
  48: 'Real Sociedad|Sociedad', 56: 'Real Betis|Betis', 52: 'FC Seville|Seville|Sevilla', 47: 'Valence|Valencia', 41: 'Villarreal', 49: 'Celta Vigo|Celta', 53: 'Espanyol',
  40: 'Rayo Vallecano|Rayo', 58: 'Osasuna', 50: 'Getafe', 55: 'Elche', 45: 'Alaves', 46: 'Levante', 1259: 'Malaga', 1260: 'La Corogne|Deportivo La Coruna', 1400: 'Racing Santander',
  77: 'Inter Milan|Inter', 63: 'AC Milan|Milan AC|Milan', 73: 'Juventus|Juve', 62: 'Naples|Napoli', 65: 'AS Rome|AS Roma|Rome|Roma', 70: 'Lazio', 71: 'Atalanta', 68: 'Fiorentina',
  66: 'Bologne|Bologna', 78: 'Torino', 59: 'Genoa', 75: 'Udinese', 60: 'Lecce', 67: 'Cagliari', 74: 'Parme|Parma', 61: 'Sassuolo', 1286: 'Monza', 69: 'Como', 1277: 'Frosinone', 1285: 'Venise|Venezia',
  79: 'Bayern Munich|Bayern', 92: 'Borussia Dortmund|Dortmund|BVB', 85: 'Bayer Leverkusen|Leverkusen', 80: 'RB Leipzig|Leipzig', 84: 'Stuttgart', 87: 'Francfort|Frankfurt',
  95: "Borussia M'gladbach|Monchengladbach|M'gladbach|Gladbach", 89: 'Fribourg|Freiburg', 90: 'Augsbourg|Augsburg', 93: 'Mayence|Mainz', 83: 'Union Berlin', 94: 'Cologne|Koln',
  86: 'Hoffenheim', 88: 'Werder Breme|Werder|Breme|Bremen', 96: 'Hambourg|Hamburg', 1290: 'Schalke 04|Schalke', 1293: 'Paderborn', 1833: 'Elversberg',
  22: 'Sporting CP|Sporting Portugal', 35: 'FC Porto|Porto', 115: 'PSV Eindhoven|PSV', 138: 'Feyenoord', 134: 'Fenerbahce', 125: 'Galatasaray', 123: 'Club Bruges|Bruges|Club Brugge',
  120: 'Slavia Prague', 402: 'Shakhtar Donetsk|Shakhtar|Chakhtar', 329: 'AEK Athenes|AEK Athens', 121: 'Bodo/Glimt|Bodo', 374: 'Slovan Bratislava',
  412: 'Sabah FK', 1404: 'LASK', 2076: 'Viking FK',
};

/** Homonymes : d'autres clubs, ou des joueurs, qui commencent ou finissent comme un nom ci-dessus. */
const OTHERS = ['Inter Miami', 'Milan Skriniar', 'Charlton Athletic', 'Wigan Athletic', 'Oldham Athletic', 'Real Valladolid', 'Real Saragosse', 'Real Zaragoza', 'Real Oviedo', 'Real Salt Lake', 'Paris 2024', 'Sheffield Forest'];

/** Mots courants en anglais (« Nice goal ») : reconnus dans la presse française seulement. */
const FRENCH_ONLY = new Set(['Nice', 'Angers', 'Real', 'Palace', 'Paris', 'Rome', 'Cologne']);

const fold = text => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’‘]/g, "'");
const escapeRegExp = s => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

const byName = new Map();
for (const [id, names] of Object.entries(NAMES)) {
  for (const name of names.split('|')) {
    byName.set(name, Number(id));
    byName.set(name.toUpperCase(), Number(id)); // titres de vidéos en capitales
  }
}
const pattern = list => new RegExp(`(?<![A-Za-z0-9])(${list.sort((a, b) => b.length - a.length).map(escapeRegExp).join('|')})(?![A-Za-z0-9])`, 'g');
const FRENCH = pattern([...OTHERS, ...byName.keys()]);
const ENGLISH = pattern([...OTHERS, ...[...byName.keys()].filter(n => !FRENCH_ONLY.has(n))]);

/** Identifiants des clubs cités, dans l'ordre du titre, deux au plus. */
export function clubsInTitle(title, { french = true } = {}) {
  const ids = [...fold(title).matchAll(french ? FRENCH : ENGLISH)].map(([name]) => byName.get(name)).filter(Boolean);
  return [...new Set(ids)].slice(0, 2);
}

export const clubLabel = id => NAMES[id]?.split('|')[0] ?? '';
