/**
 * Palmarès d'un joueur, lu dans la section « Honours » de sa page Wikipédia (en
 * anglais, la plus régulière). Fonctions pures : texte wiki → titres en français.
 */
import { countryNameFr } from '../../public/js/countries.js';

/** Trophées de la vitrine : nom anglais → [clé d'image, nom français]. */
const MAJOR = {
  'fifa world cup': ['cdm', 'Coupe du monde'],
  'uefa european championship': ['euro', 'Euro'],
  'uefa euro': ['euro', 'Euro'],
  'copa america': ['copa', 'Copa América'],
  'africa cup of nations': ['can', 'Coupe d’Afrique des nations'],
  'uefa champions league': ['ldc', 'Ligue des champions'],
  'copa libertadores': ['lib', 'Copa Libertadores'],
  'uefa europa league': ['europa', 'Ligue Europa'],
  // Championnats de première division
  'ligue 1': ['ligue', 'Ligue 1'],
  'premier league': ['ligue', 'Premier League'],
  'la liga': ['ligue', 'Liga'],
  'serie a': ['ligue', 'Serie A'],
  bundesliga: ['ligue', 'Bundesliga'],
  'primeira liga': ['ligue', 'Championnat du Portugal'],
  eredivisie: ['ligue', 'Championnat des Pays-Bas'],
  'belgian pro league': ['ligue', 'Championnat de Belgique'],
  'belgian first division a': ['ligue', 'Championnat de Belgique'],
  'scottish premiership': ['ligue', 'Championnat d’Écosse'],
  'super lig': ['ligue', 'Championnat de Turquie'],
  'swiss super league': ['ligue', 'Championnat de Suisse'],
  'austrian bundesliga': ['ligue', 'Championnat d’Autriche'],
  'danish superliga': ['ligue', 'Championnat du Danemark'],
  eliteserien: ['ligue', 'Championnat de Norvège'],
  allsvenskan: ['ligue', 'Championnat de Suède'],
  'super league greece': ['ligue', 'Championnat de Grèce'],
  ekstraklasa: ['ligue', 'Championnat de Pologne'],
  'czech first league': ['ligue', 'Championnat de Tchéquie'],
  'croatian football league': ['ligue', 'Championnat de Croatie'],
  'croatian first football league': ['ligue', 'Championnat de Croatie'],
  'serbian superliga': ['ligue', 'Championnat de Serbie'],
  'ukrainian premier league': ['ligue', 'Championnat d’Ukraine'],
  'russian premier league': ['ligue', 'Championnat de Russie'],
  'argentine primera division': ['ligue', 'Championnat d’Argentine'],
  'campeonato brasileiro serie a': ['ligue', 'Championnat du Brésil'],
  'uruguayan primera division': ['ligue', 'Championnat d’Uruguay'],
  'categoria primera a': ['ligue', 'Championnat de Colombie'],
  'mls cup': ['ligue', 'MLS'],
  'saudi pro league': ['ligue', 'Championnat d’Arabie saoudite'],
  'j1 league': ['ligue', 'Championnat du Japon'],
  // Coupes nationales
  'coupe de france': ['coupe', 'Coupe de France'],
  'coupe de la ligue': ['coupe', 'Coupe de la Ligue'],
  'fa cup': ['coupe', 'FA Cup'],
  'efl cup': ['coupe', 'Coupe de la Ligue anglaise'],
  'football league cup': ['coupe', 'Coupe de la Ligue anglaise'],
  'football league/efl cup': ['coupe', 'Coupe de la Ligue anglaise'],
  'copa del rey': ['coupe', 'Coupe du Roi'],
  'coppa italia': ['coupe', 'Coupe d’Italie'],
  'dfb-pokal': ['coupe', 'Coupe d’Allemagne'],
  'taca de portugal': ['coupe', 'Coupe du Portugal'],
  'taca da liga': ['coupe', 'Coupe de la Ligue portugaise'],
  'knvb cup': ['coupe', 'Coupe des Pays-Bas'],
  'belgian cup': ['coupe', 'Coupe de Belgique'],
  'scottish cup': ['coupe', 'Coupe d’Écosse'],
  'scottish league cup': ['coupe', 'Coupe de la Ligue écossaise'],
  'turkish cup': ['coupe', 'Coupe de Turquie'],
  'swiss cup': ['coupe', 'Coupe de Suisse'],
  'austrian cup': ['coupe', 'Coupe d’Autriche'],
  'danish cup': ['coupe', 'Coupe du Danemark'],
  'copa do brasil': ['coupe', 'Coupe du Brésil'],
  'copa argentina': ['coupe', 'Coupe d’Argentine'],
};

/** Autres titres dont on connaît le nom français ; les inconnus gardent leur nom d'origine. */
const OTHER = {
  'uefa nations league': 'Ligue des nations',
  'uefa conference league': 'Ligue Conférence',
  'uefa europa conference league': 'Ligue Conférence',
  'uefa super cup': 'Supercoupe d’Europe',
  'fifa club world cup': 'Coupe du monde des clubs',
  'fifa intercontinental cup': 'Coupe intercontinentale',
  'intercontinental cup': 'Coupe intercontinentale',
  'fifa confederations cup': 'Coupe des confédérations',
  'conmebol–uefa cup of champions': 'Finalissima',
  'concacaf gold cup': 'Gold Cup',
  'concacaf nations league': 'Ligue des nations CONCACAF',
  'afc asian cup': 'Coupe d’Asie',
  'african nations championship': 'Championnat d’Afrique des nations',
  'recopa sudamericana': 'Recopa Sudamericana',
  'trophee des champions': 'Trophée des champions',
  'fa community shield': 'Community Shield',
  'supercopa de espana': 'Supercoupe d’Espagne',
  'supercoppa italiana': 'Supercoupe d’Italie',
  'dfl-supercup': 'Supercoupe d’Allemagne',
  'dfl-super cup': 'Supercoupe d’Allemagne',
  'franz beckenbauer supercup': 'Supercoupe d’Allemagne',
  'supertaca candido de oliveira': 'Supercoupe du Portugal',
  'johan cruyff shield': 'Supercoupe des Pays-Bas',
  'belgian super cup': 'Supercoupe de Belgique',
  'turkish super cup': 'Supercoupe de Turquie',
  'supercopa argentina': 'Supercoupe d’Argentine',
  'trofeo de campeones': 'Trophée des champions argentin',
  'conmebol pre-olympic tournament': 'Tournoi préolympique',
  olympic: 'Jeux olympiques',
  olympics: 'Jeux olympiques',
  'summer olympics': 'Jeux olympiques',
  'olympic games': 'Jeux olympiques',
  'uefa european under-21 championship': 'Euro Espoirs',
  'uefa european under-19 championship': 'Euro U19',
  'uefa european under-17 championship': 'Euro U17',
  'fifa world youth championship': 'Coupe du monde U20',
  'fifa u-20 world cup': 'Coupe du monde U20',
  'fifa u-17 world cup': 'Coupe du monde U17',
  'uefa youth league': 'Youth League',
  'ligue 2': 'Ligue 2',
  'efl championship': 'Championship',
  'football league championship': 'Championship',
  'segunda division': 'Deuxième division espagnole',
  'serie b': 'Serie B',
  '2. bundesliga': '2. Bundesliga',
};

/** Distinctions affichées ; toutes les autres sont ignorées (il y en a parfois quarante). */
const AWARDS = {
  'ballon d\'or': 'Ballon d’Or',
  'fifa ballon d\'or': 'Ballon d’Or',
  'ballon d\'or/fifa ballon d\'or': 'Ballon d’Or',
  'the best fifa men\'s player': 'The Best FIFA',
  'the best fifa men\'s goalkeeper': 'Gardien The Best FIFA',
  'the best fifa goalkeeper': 'Gardien The Best FIFA',
  'yashin trophy': 'Trophée Yachine',
  'kopa trophy': 'Trophée Kopa',
  'golden boy': 'Golden Boy',
  'european golden shoe': 'Soulier d’or européen',
  'gerd muller trophy': 'Trophée Gerd Müller',
  'fifa world cup golden ball': 'Meilleur joueur de la Coupe du monde',
  'fifa world cup golden boot': 'Meilleur buteur de la Coupe du monde',
  'fifa world cup golden glove': 'Meilleur gardien de la Coupe du monde',
  'fifa world cup young player award': 'Meilleur jeune de la Coupe du monde',
  'fifa young player award': 'Meilleur jeune de la Coupe du monde',
  'uefa european championship player of the tournament': 'Meilleur joueur de l’Euro',
  'uefa european championship young player of the tournament': 'Meilleur jeune de l’Euro',
  'uefa european championship golden boot': 'Meilleur buteur de l’Euro',
  'copa america best player': 'Meilleur joueur de la Copa América',
  'copa america golden boot': 'Meilleur buteur de la Copa América',
  'uefa men\'s player of the year award': 'Joueur UEFA de l’année',
  'uefa men\'s player of the year': 'Joueur UEFA de l’année',
  'uefa champions league player of the season': 'Joueur de la saison en Ligue des champions',
  'uefa champions league young player of the season': 'Jeune de la saison en Ligue des champions',
  'uefa champions league top scorer': 'Meilleur buteur de la Ligue des champions',
  'uefa champions league top goalscorer': 'Meilleur buteur de la Ligue des champions',
  'south american footballer of the year': 'Footballeur sud-américain de l’année',
  'african footballer of the year': 'Footballeur africain de l’année',
  'caf african footballer of the year': 'Footballeur africain de l’année',
  'ligue 1 player of the year': 'Meilleur joueur de Ligue 1',
  'unfp ligue 1 player of the year': 'Meilleur joueur de Ligue 1',
  'ligue 1 young player of the year': 'Meilleur espoir de Ligue 1',
  'unfp ligue 1 young player of the year': 'Meilleur espoir de Ligue 1',
  'ligue 1 goalkeeper of the year': 'Meilleur gardien de Ligue 1',
  'unfp ligue 1 goalkeeper of the year': 'Meilleur gardien de Ligue 1',
  'ligue 1 top goalscorer': 'Meilleur buteur de Ligue 1',
  'ligue 1 top scorer': 'Meilleur buteur de Ligue 1',
  'premier league golden boot': 'Meilleur buteur de Premier League',
  'premier league golden glove': 'Meilleur gardien de Premier League',
  'premier league player of the season': 'Meilleur joueur de Premier League',
  'premier league young player of the season': 'Meilleur jeune de Premier League',
  'pfa players\' player of the year': 'Joueur PFA de l’année',
  'pichichi trophy': 'Meilleur buteur de Liga',
  'zamora trophy': 'Meilleur gardien de Liga',
  'ricardo zamora trophy': 'Meilleur gardien de Liga',
  'la liga player of the season': 'Meilleur joueur de Liga',
  'capocannoniere': 'Meilleur buteur de Serie A',
  'serie a top scorer': 'Meilleur buteur de Serie A',
  'serie a most valuable player': 'Meilleur joueur de Serie A',
  'serie a best goalkeeper': 'Meilleur gardien de Serie A',
  'bundesliga top scorer': 'Meilleur buteur de Bundesliga',
  'bundesliga top goalscorer': 'Meilleur buteur de Bundesliga',
  'bundesliga player of the season': 'Meilleur joueur de Bundesliga',
};
const AWARD_ORDER = [...new Set(Object.values(AWARDS))];

/** Ordre de la vitrine, du plus prestigieux au plus courant. */
export const TROPHY_ORDER = ['cdm', 'euro', 'copa', 'can', 'ldc', 'lib', 'ballon', 'europa', 'ligue', 'coupe'];

const normalize = s => String(s).normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘`]/g, '\'')
  .replace(/\s+/g, ' ').trim().toLowerCase();

/** Remplace des paires imbriquées, de l'intérieur vers l'extérieur. */
function unwrap(text, innermost, replace) {
  let out = text;
  for (let depth = 0; depth < 12; depth += 1) {
    const next = out.replace(innermost, (_, inner) => replace(inner));
    if (next === out) break;
    out = next;
  }
  return out;
}

const KEEP_TEMPLATES = /^(nowrap|nobr|small|lang|lang-\w+|abbr|ill|interlanguage link)\s*\|/i;

/** Texte wiki → texte simple, en gardant puces, gras et titres de section. */
export function cleanWikitext(source) {
  let text = String(source ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ref\b[^>]*\/>/gi, '')
    .replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, '')
    .replace(/<br\s*\/?>/gi, ' ');
  // Les liens d'abord : leur « | » couperait les arguments des modèles.
  text = unwrap(text, /\[\[([^[\]]*)\]\]/g, inner => (/^(file|image|category):/i.test(inner) ? '' : inner.split('|').at(-1)));
  text = unwrap(text, /\{\{([^{}]*)\}\}/g, (inner) => {
    if (!KEEP_TEMPLATES.test(inner)) return '';
    const args = inner.split('|').slice(1).filter(a => !/^\w+\s*=/.test(a));
    if (/^lang\s*\|/i.test(inner)) return args[1] ?? '';
    return args[0] ?? '';
  });
  return text
    .replace(/\[https?:\S+\s?([^\]]*)\]/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;|&#160;|\u00a0/g, ' ')
    .replace(/&ndash;/g, '–')
    .replace(/&amp;/g, '&');
}

/** Section « Honours » d'une page, jusqu'au titre suivant de même niveau. */
export function honoursSection(wikitext) {
  const text = String(wikitext ?? '');
  const head = /^(={2,3})\s*(?:career\s+)?(?:honou?rs|achievements)\b[^=\n]*\1[ \t]*$/im.exec(text);
  if (!head) return null;
  const rest = text.slice(head.index + head[0].length);
  const next = new RegExp(`^={2,${head[1].length}}[^=]`, 'm').exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

/** Date de naissance de l'encadré, au format AAAA-MM-JJ. */
export function birthDate(wikitext) {
  const field = /birth[_ ]date\s*=\s*\{\{\s*(?:birth[ -]?date[^|]*|bda|dob)\s*\|([^}]*)\}\}/i.exec(String(wikitext ?? ''));
  const [y, m, d] = (field?.[1] ?? '').split('|').map(s => s.trim()).filter(s => /^\d+$/.test(s));
  return y && m && d ? `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : null;
}

/** « 2016–17, 2018 » → ['2016/17', '2018'], dans l'ordre chronologique. */
export function parseYears(text) {
  const found = String(text).replace(/\([^)]*\)/g, '').matchAll(/\b((?:19|20)\d{2})(?:\s*[–—−-]\s*(\d{4}|\d{2})(?!\d))?/g);
  return [...new Set([...found].map(([, y, end]) => (end ? `${y}/${end.slice(-2)}` : y)))].sort();
}

const PLACE = /\b(runners?-?\s?up|second[- ]place|third[- ]place|fourth[- ]place|bronze medal(?:ist)?|silver medal(?:ist)?|gold medal(?:ist)?|semi-?finalists?|finalists?)\b\s*:?\s*$/i;

function placeOf(word) {
  if (/^(winner|champion|gold)/i.test(word)) return 'win';
  return /^(runner|second|silver|finalist)/i.test(word) ? 'final' : 'none';
}

/** Une puce : « Coupe de France: 2017–18; runner-up: 2018–19 » → nom et années par résultat. */
export function parseLine(line) {
  const colon = line.indexOf(':');
  if (colon < 0) return null;
  let name = line.slice(0, colon).trim();
  const label = PLACE.exec(name);
  let place = 'win';
  if (label && label.index > 0) {
    place = placeOf(label[1]);
    name = name.slice(0, label.index);
  }
  name = name.replace(/\([^)]*\)/g, '').replace(/[\s,–-]+$/, '').trim();
  const result = { name, win: [], final: [], none: [] };
  // Chaque « runner-up: » change le résultat des années qui suivent.
  const parts = line.slice(colon + 1).split(/((?:winners?|champions?|runners?-?\s?up|second[- ]place|third[- ]place|fourth[- ]place|semi-?finalists?|finalists?)\s*:)/i);
  parts.forEach((part, i) => {
    if (i % 2) place = placeOf(part);
    else result[place].push(...parseYears(part));
  });
  return result;
}

const YOUTH = /\b(U-?\d{2}|under-\d{2}|youth|olympic|olympics|B|II|reserves?|academy)$/i;

/** « France U19 » → « France U19 », « Spain » → « Espagne » ; un club reste tel quel. */
function teamName(raw) {
  const [, base, suffix = ''] = /^(.*?)(\s+(?:U-?\d{2}|Olympic|Youth))?$/i.exec(raw.trim());
  return `${countryNameFr(base)}${suffix.replace(/U-/, 'U')}`;
}

/**
 * Palmarès lu dans une page Wikipédia.
 * @returns {null | { major: Array, other: Array, awards: Array, finals: Array, total: number }}
 *   null quand la page n'a pas de section lisible.
 */
export function parseHonours(wikitext) {
  const section = honoursSection(wikitext);
  if (!section) return null;
  const major = [];
  const other = [];
  const awards = [];
  const finals = [];
  const add = (list, item) => {
    const same = list.find(x => x.name === item.name && x.team === item.team);
    if (same) same.years = [...new Set([...same.years, ...item.years])].sort();
    else list.push(item);
  };

  let team = '';
  for (const raw of cleanWikitext(section).split('\n')) {
    const line = raw.trim();
    const bullet = /^\*+\s*(.*)$/.exec(line);
    if (!bullet) {
      const head = /^(?:'''(.+?)'''|={3,}\s*(.+?)\s*={3,}|;\s*(.+?))\s*:?$/.exec(line);
      if (head) team = (head[1] ?? head[2] ?? head[3]).replace(/'{2,}/g, '').replace(/:$/, '').trim();
      continue;
    }
    if (!team || /^(orders?|decorations?|records?|state|civil)\b/i.test(team)) continue;
    const parsed = parseLine(bullet[1].replace(/'{2,}/g, ''));
    if (!parsed?.name) continue;
    const key = normalize(parsed.name);

    if (/^individual\b|^personal\b/i.test(team)) {
      const name = Object.hasOwn(AWARDS, key) ? AWARDS[key] : null;
      if (name && parsed.win.length) add(awards, { key: name === 'Ballon d’Or' ? 'ballon' : null, name, team: null, years: parsed.win });
      continue;
    }
    const known = Object.hasOwn(MAJOR, key) && !YOUTH.test(team) ? MAJOR[key] : null;
    const name = known?.[1] ?? (Object.hasOwn(OTHER, key) ? OTHER[key] : Object.hasOwn(MAJOR, key) ? MAJOR[key][1] : parsed.name);
    const owner = teamName(team);
    if (parsed.win.length) add(known ? major : other, { key: known?.[0] ?? null, name, team: owner, years: parsed.win });
    if (parsed.final.length) add(finals, { name, team: owner, years: parsed.final });
  }

  // Dans une même famille, le titre le plus récent d'abord.
  major.sort((a, b) => TROPHY_ORDER.indexOf(a.key) - TROPHY_ORDER.indexOf(b.key) || b.years.at(-1).localeCompare(a.years.at(-1)));
  awards.sort((a, b) => AWARD_ORDER.indexOf(a.name) - AWARD_ORDER.indexOf(b.name));
  if (!major.length && !other.length && !awards.length && !finals.length) return null;
  const count = list => list.reduce((n, x) => n + x.years.length, 0);
  return { major, other, awards, finals, total: count(major) + count(other) };
}
