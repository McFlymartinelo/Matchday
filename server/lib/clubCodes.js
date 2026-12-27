import { shortTeamCode } from './teamForm.js';

/**
 * Codes à trois lettres, par identifiant BSD : le titre d'une notification repliée
 * n'affiche qu'une douzaine de caractères sur Android, « NEW 1–2 MCI » y tient.
 */
const CLUB_CODES = {
  // Premier League
  18: 'ARS', 3: 'AVL', 2: 'BOU', 16: 'BRE', 5: 'BHA', 13: 'CHE', 203: 'COV', 14: 'CRY', 20: 'EVE', 6: 'FUL',
  204: 'HUL', 200: 'IPS', 19: 'LEE', 1: 'LIV', 12: 'MCI', 17: 'MUN', 4: 'NEW', 15: 'NFO', 7: 'SUN', 9: 'TOT',
  // Ligue 1
  109: 'AJA', 101: 'ASM', 107: 'SCO', 106: 'LIL', 102: 'HAC', 1619: 'MFC', 110: 'FCL', 103: 'NIC', 100: 'OL', 98: 'OM',
  108: 'PFC', 114: 'PSG', 99: 'RCL', 112: 'STR', 105: 'SB', 97: 'REN', 104: 'TFC', 1303: 'TRO',
  // Liga
  51: 'ATH', 54: 'ATM', 49: 'CEL', 45: 'ALA', 1260: 'DEP', 55: 'ELC', 53: 'ESP', 44: 'BAR', 50: 'GET', 46: 'LEV',
  1259: 'MAL', 58: 'OSA', 40: 'RAY', 56: 'BET', 57: 'RMA', 1400: 'RAC', 48: 'RSO', 52: 'SEV', 47: 'VAL', 41: 'VIL',
  39: 'GIR', 43: 'MLL', 42: 'OVI',
  // Serie A
  63: 'MIL', 65: 'ROM', 71: 'ATA', 66: 'BOL', 67: 'CAG', 69: 'COM', 68: 'FIO', 1277: 'FRO', 59: 'GEN', 77: 'INT',
  73: 'JUV', 70: 'LAZ', 60: 'LEC', 1286: 'MON', 74: 'PAR', 62: 'NAP', 61: 'SAS', 78: 'TOR', 75: 'UDI', 1285: 'VEN',
  // Bundesliga
  94: 'KOE', 83: 'FCU', 93: 'M05', 85: 'B04', 92: 'BVB', 95: 'BMG', 87: 'SGE', 90: 'FCA', 79: 'BAY', 1290: 'S04',
  96: 'HSV', 80: 'RBL', 89: 'SCF', 1293: 'SCP', 1833: 'SVE', 88: 'SVW', 86: 'TSG', 84: 'VFB', 81: 'FCH', 91: 'STP', 82: 'WOB',
  // Ligue des champions
  329: 'AEK', 121: 'BOD', 123: 'BRU', 35: 'POR', 134: 'FEN', 138: 'FEY', 125: 'GAL', 1404: 'LASK', 115: 'PSV',
  120: 'SLA', 412: 'SAB', 402: 'SHK', 22: 'SCP', 2076: 'VIK', 374: 'SLO',
};

export function clubCode(teamId, name) {
  return CLUB_CODES[Number(teamId)] ?? shortTeamCode(name);
}

export function clubCrestUrl(teamId) {
  const id = Number(teamId);
  return Number.isInteger(id) && id > 0 ? `https://sports.bzzoiro.com/img/team/${id}/?bg=transparent` : null;
}
