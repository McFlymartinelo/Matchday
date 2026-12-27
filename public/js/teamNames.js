/** Noms d'équipes pour l'affichage, partagés entre le site et les notifications du serveur. */
export function normTeamName(name) {
  return (name ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Noms d'usage pour les cartes de match (la fiche club garde le nom complet).
const TEAM_DISPLAY_NAMES = new Map(Object.entries({
  'paris fc': 'Paris FC',
  'paris saint germain': 'Paris SG',
  'olympique de marseille': 'Marseille',
  'olympique lyonnais': 'Lyon',
  'stade rennais': 'Rennes',
  'stade rennais fc': 'Rennes',
  'stade brestois': 'Brest',
  'stade brestois 29': 'Brest',
  'losc lille': 'Lille',
  'manchester united': 'Man United',
  'manchester city': 'Man City',
  'tottenham hotspur': 'Tottenham',
  'newcastle united': 'Newcastle',
  'nottingham forest': "Nott'm Forest",
  'brighton hove albion': 'Brighton',
  'wolverhampton wanderers': 'Wolves',
  'west ham united': 'West Ham',
  'fc bayern munchen': 'Bayern',
  'bayern munchen': 'Bayern',
  'bayer 04 leverkusen': 'Leverkusen',
  'borussia dortmund': 'Dortmund',
  'borussia m gladbach': 'Gladbach',
  'borussia monchengladbach': 'Gladbach',
  'eintracht frankfurt': 'Francfort',
  'hamburger sv': 'Hambourg',
  'sv werder bremen': 'Brême',
  'werder bremen': 'Brême',
  '1 fc koln': 'Cologne',
  '1 fc union berlin': 'Union Berlin',
  '1 fsv mainz 05': 'Mayence',
  'tsg hoffenheim': 'Hoffenheim',
  'atletico madrid': 'Atlético',
  'atletico de madrid': 'Atlético',
  'deportivo alaves': 'Alavés',
  'deportivo de a coruna': 'La Corogne',
  'rayo vallecano': 'Rayo',
  'real racing club': 'Racing',
  'athletic club': 'Athletic',
  'sk slavia praha': 'Slavia Prague',
  'sk slovan bratislava': 'Slovan',
  'shakhtar donetsk': 'Shakhtar',
  'club brugge kv': 'Bruges',
  'psv eindhoven': 'PSV',
  'sporting cp': 'Sporting',
  'fc internazionale milano': 'Inter',
  'internazionale': 'Inter',
  'hellas verona': 'Vérone',
}));
const TEAM_PREFIXES = new Set(['1.', 'fc', 'afc', 'sc', 'sv', 'as', 'ac', 'ogc', 'rc', 'aj', 'ssc', 'sk', 'šk', 'tsg', 'vfb', 'vfl', 'fsv', 'cf', 'cd', 'ud', 'rcd', 'us', 'ss', 'acf', 'losc', 'rb']);
const TEAM_SUFFIXES = new Set(['fc', 'cf', 'fk', 'kv', 'cp', 'sv', 'afc', 'sc', 'calcio']);

export function displayTeamName(name) {
  const raw = String(name ?? '').trim();
  if (!raw) return raw;
  const mapped = TEAM_DISPLAY_NAMES.get(normTeamName(raw));
  if (mapped) return mapped;
  const words = raw.split(/\s+/);
  while (words.length > 1 && TEAM_PREFIXES.has(words[0].toLowerCase())) words.shift();
  while (words.length > 1 && (TEAM_SUFFIXES.has(words.at(-1).toLowerCase()) || /^\d{1,4}$/.test(words.at(-1)))) words.pop();
  while (words.length > 1 && /^\d{1,4}$/.test(words[0])) words.shift();
  return words.join(' ');
}
