import { ParametresAnalyse } from '../types.ts';
import {
  DEFAULT_MACRO_CSV,
  DEFAULT_SENTIMENT_CSV,
  REGISTRE_PARAMETRES,
  setParamValue,
} from './registre.ts';
import { validerParametresComplets } from './validation.ts';

export { DEFAULT_MACRO_CSV, DEFAULT_SENTIMENT_CSV };

export const PRESET_ASSETS = [
  { symbol: 'EURUSD=X', label: 'EUR / USD (Forex)', benchmark: 'DX-Y.NYB' },
  { symbol: 'BTC-USD', label: 'Bitcoin / USD (Crypto)', benchmark: '^GSPC' },
  { symbol: '^GSPC', label: 'S&P 500 (Indice US)', benchmark: '^IXIC' },
  { symbol: 'AAPL', label: 'Apple Inc. (Actions US)', benchmark: '^GSPC' },
  { symbol: 'NVDA', label: 'NVIDIA Corp. (Actions US)', benchmark: '^GSPC' },
  { symbol: 'GC=F', label: 'Or / Gold Futures (Matières)', benchmark: 'DX-Y.NYB' },
  { symbol: 'IAM.MA', label: 'Maroc Telecom (Bourse Casa)', benchmark: '^GSPC' },
];

export const TECHNICAL_WEIGHTS = {
  tendanceMA: 0.35,
  momentumRSI: 0.25,
  momentumMACD: 0.25,
  momentumROC: 0.15,
};

export function createDefaultParametres(): ParametresAnalyse {
  const now = new Date();
  now.setSeconds(0, 0);

  let base: ParametresAnalyse = {
    actif: 'EURUSD=X',
    intervalle: '1h',
    horizon: 'SWING',
    horizonBarres: 24,
    capital: 10000,
    risqueParTradePct: 1.0,
    perteJournaliereMaxPct: 3.0,
    style: 'MIXTE',
    interditLevier: true,
    interditVenteDecouvert: true,
    nombreScenarios: 100000,
    seed: 42,
    seuilConfiancePct: 60.0,
    sourcesActives: ['TECHNIQUE', 'MACRO', 'SENTIMENT'],
    fuseauHoraire: 'Africa/Casablanca',
    decisionTimestamp: now.toISOString(),
    modeleSimulation: 'BLOCK_BOOTSTRAP',
    couts: {
      commissionPct: 0.05,
      spreadBps: 1.5,
      slippageMaxBps: 2.0,
      financementJournalierPct: 0.01,
    },
    minRiskReward: 1.5,
    benchmarkActif: '^GSPC',
    utiliserDonneesSynthetiques: false,
    macroCsvCustom: DEFAULT_MACRO_CSV,
    sentimentCsvCustom: DEFAULT_SENTIMENT_CSV,
    profilId: 'profil-standard',
    profilNom: 'Profil Standard',
    profilVersion: 1,
  };

  for (const meta of REGISTRE_PARAMETRES) {
    if (meta.id === 'decisionTimestamp') continue;
    base = setParamValue(
      base,
      meta.id,
      Array.isArray(meta.defaut) ? [...meta.defaut] : meta.defaut
    );
  }

  return base;
}

export interface ValidationResult {
  valide: boolean;
  erreurs: string[];
}

export function validerParametres(p: ParametresAnalyse): ValidationResult {
  const full = validerParametresComplets(p, 'fr');
  return {
    valide: full.valide,
    erreurs: full.erreurs,
  };
}
