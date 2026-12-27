/**
 * Couleur principale des clubs, par identifiant BSD : fond des affiches de l'écran Matchs
 * sur grand écran. Choisies à la main ; un club absent prend une teinte neutre.
 */
const CLUB_COLORS = {
  3: '#670E36', 19: '#FFCD00', 9: '#132257', 2: '#DA291C', 200: '#2B5DA8', 16: '#D50A17', 6: '#1B1B1B', 5: '#0B62C4',
  20: '#0A3A9E', 7: '#E0142A', 204: '#F5A12D', 1: '#C8102E', 4: '#1F1B1C', 12: '#6CABDD', 203: '#59CBE8', 13: '#0A4A9C',
  17: '#C8171E', 15: '#F1EEE9', 18: '#E30613', 14: '#1B458F', 105: '#E2001A', 98: '#2FAEE0', 1303: '#1B4C9B', 97: '#1B1B1B',
  104: '#5B2A86', 107: '#1B1B1B', 110: '#F58113', 109: '#F1EEE9', 101: '#E1172B', 103: '#1B1B1B', 1619: '#C8102E', 100: '#F1EEE9',
  108: '#0E2A52', 102: '#7DB9E8', 106: '#D7142A', 112: '#0A8FD6', 99: '#FFD100', 114: '#0A2A5E', 44: '#A50044', 57: '#F1EEE9',
  54: '#CB3524', 56: '#0BB363', 52: '#F1EEE9', 51: '#EE2523', 41: '#FFE667', 48: '#0067B1', 45: '#0761AF', 53: '#007FC8',
  40: '#F1EEE9', 1400: '#0B8A4B', 1260: '#2B62B5', 58: '#D91A21', 47: '#F1EEE9', 50: '#005999', 49: '#8AC3EE', 46: '#8E1F3F',
  55: '#05642C', 1259: '#4F9FDB', 70: '#87D8F7', 77: '#0B1FA8', 63: '#D6111C', 65: '#8E1F2F', 69: '#1C4F9C', 73: '#F1EEE9',
  1277: '#FFDD00', 66: '#1A2F48', 71: '#1E71B8', 62: '#12A0D7', 78: '#8A1E03', 1286: '#E2001A', 67: '#B01028', 59: '#AD1919',
  61: '#00A752', 60: '#FFE000', 68: '#582C83', 75: '#1B1B1B', 1285: '#F1762B', 74: '#FFD200', 85: '#E32221', 89: '#1B1B1B',
  92: '#FDE100', 79: '#DC052D', 80: '#F1EEE9', 90: '#BA3733', 1833: '#1B1B1B', 87: '#1B1B1B', 86: '#1961B5', 88: '#1D9053',
  94: '#ED1C24', 93: '#C3141E', 84: '#F1EEE9', 96: '#0A3F86', 1293: '#005CA8', 1290: '#004D9D', 83: '#EB1923', 95: '#1B1B1B',
  22: '#008057', 125: '#A90432', 35: '#00428C', 123: '#0078BF', 134: '#FFED00', 402: '#F58220', 1404: '#1B1B1B', 2076: '#0B3C8C',
  121: '#FFE500', 115: '#ED1C24', 120: '#D7141A', 329: '#F6E500', 138: '#E30613', 412: '#1D4E9E', 374: '#5AB4E5',
};

/** Écussons d'une seule couleur, invisibles sur la teinte de leur club : affichés en blanc. */
const WHITE_CRESTS = new Set([1, 9]);

const NEUTRAL = { home: '#2A3850', away: '#3D4C66' };

function luminance(hex) {
  const [r, g, b] = [1, 3, 5]
    .map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Couleur de texte lisible sur `hex` (au moins 4:1 dans les deux cas). */
export function inkOn(hex) {
  return luminance(hex) > 0.2 ? '#0B1524' : '#FFFFFF';
}

export function clubColor(teamId, side = 'home') {
  return CLUB_COLORS[Number(teamId)] ?? NEUTRAL[side];
}

export function hasWhiteCrest(teamId) {
  return WHITE_CRESTS.has(Number(teamId));
}
