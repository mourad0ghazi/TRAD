import { tField } from '../i18n.ts';
import { Langue, ParametreMeta, ParametresAnalyse } from '../types.ts';
import { getParamValue, REGISTRE_PARAMETRES, setParamValue } from './registre.ts';

export interface FieldValidationError {
  parametreId: string;
  message: string;
}

export interface FullValidationResult {
  valide: boolean;
  erreursParChamp: Record<string, string>;
  erreursCroisees: string[];
  erreursGardeFous: string[];
  erreurs: string[];
}

export function estimerTempsCalculMs(p: ParametresAnalyse): number {
  const modelFactor =
    p.modeleSimulation === 'GARCH' ? 1.35 : p.modeleSimulation === 'GBM' ? 0.7 : 1.0;
  // Base calibrée : 100 000 scénarios * 24 barres en Block Bootstrap ≈ 280 ms en Float64Array,
  // et plafonné proportionnellement pour refléter l'ordre de grandeur CPU.
  const ops = p.nombreScenarios * p.horizonBarres * modelFactor;
  return Math.max(8, Math.round(ops * 0.00012));
}

export function validerChamp(
  meta: ParametreMeta,
  val: unknown,
  lang: Langue = 'fr'
): string | null {
  const label = tField(lang, meta.labelKey).label;

  if (meta.type === 'multiselect') {
    if (!Array.isArray(val) || val.length === 0) {
      return lang === 'fr'
        ? `${label} : au moins un élément doit être sélectionné.`
        : `${label}: at least one option must be selected.`;
    }
    return null;
  }

  if (meta.type === 'string') {
    if (typeof val !== 'string' || val.trim().length < (meta.plage.min ?? 1)) {
      return lang === 'fr'
        ? `${label} : une valeur texte non vide est requise.`
        : `${label}: a non-empty value is required.`;
    }
    return null;
  }

  if (meta.type === 'datetime') {
    if (typeof val !== 'string' || Number.isNaN(Date.parse(val))) {
      return lang === 'fr'
        ? `${label} : horodatage UTC invalide.`
        : `${label}: invalid UTC timestamp.`;
    }
    return null;
  }

  if (meta.type === 'number' || meta.type === 'integer') {
    const num = Number(val);
    if (!Number.isFinite(num)) {
      return lang === 'fr'
        ? `${label} : nombre invalide.`
        : `${label}: invalid number.`;
    }
    if (meta.type === 'integer' && !Number.isInteger(num)) {
      return lang === 'fr'
        ? `${label} : un entier exact est requis.`
        : `${label}: an integer is required.`;
    }
    if (meta.plage.min !== undefined && num < meta.plage.min) {
      return lang === 'fr'
        ? `${label} : la valeur (${num}) est inférieure au minimum autorisé (${meta.plage.min}).`
        : `${label}: value (${num}) is below minimum (${meta.plage.min}).`;
    }
    if (meta.plage.max !== undefined && num > meta.plage.max) {
      return lang === 'fr'
        ? `${label} : la valeur (${num}) dépasse le maximum autorisé (${meta.plage.max}).`
        : `${label}: value (${num}) exceeds maximum (${meta.plage.max}).`;
    }
  }

  return null;
}

export function validerControlesCroises(p: ParametresAnalyse, lang: Langue = 'fr'): string[] {
  const erreurs: string[] = [];

  // 1. Risque par trade <= perte journalière maximale
  if (p.risqueParTradePct > p.perteJournaliereMaxPct) {
    erreurs.push(
      lang === 'fr'
        ? `Contrôle croisé : le risque par trade (${p.risqueParTradePct} %) ne peut pas dépasser la perte journalière maximale (${p.perteJournaliereMaxPct} %).`
        : `Cross-check: risk per trade (${p.risqueParTradePct}%) cannot exceed max daily loss (${p.perteJournaliereMaxPct}%).`
    );
  }

  // 2. Cohérence Entrée / Stop / Objectif en mode manuel
  if (p.modeNiveaux === 'MANUEL') {
    const entree = Number(p.entreeManuelle ?? 0);
    const stop = Number(p.stopManuel ?? 0);
    const obj = Number(p.objectifManuel ?? 0);
    if (!Number.isFinite(entree) || entree <= 0 || !Number.isFinite(stop) || stop <= 0 || !Number.isFinite(obj) || obj <= 0) {
      erreurs.push(
        lang === 'fr'
          ? 'Contrôle croisé niveaux : en mode manuel, Entrée, Stop et Objectif doivent être strictement positifs.'
          : 'Level cross-check: in manual mode, Entry, Stop, and Target must all be strictly positive.'
      );
    } else {
      const validLong = stop < entree && entree < obj;
      const validShort = obj < entree && entree < stop;
      if (!validLong && !validShort) {
        erreurs.push(
          lang === 'fr'
            ? `Contrôle croisé niveaux : incohérence entre Stop (${stop}), Entrée (${entree}) et Objectif (${obj}). L'entrée doit être strictement encadrée entre Stop et Objectif.`
            : `Level cross-check: incoherent Stop (${stop}), Entry (${entree}), and Target (${obj}). Entry must lie strictly between Stop and Target.`
        );
      }
    }
  }

  // 3. Budget temps maximal de calcul
  const estMs = estimerTempsCalculMs(p);
  const estSec = estMs / 1000;
  const maxSec = p.dureeMaxCalculSec ?? 300;
  if (estSec > maxSec) {
    erreurs.push(
      lang === 'fr'
        ? `Contrôle croisé calcul : durée estimée (${estSec.toFixed(1)} s) supérieure au plafond configuré (${maxSec} s).`
        : `Compute budget cross-check: estimated runtime (${estSec.toFixed(1)}s) exceeds budget (${maxSec}s).`
    );
  }

  // 4. Somme des parts de validation Walk-Forward = 100 %
  const train = p.partTrainPct ?? 60;
  const val = p.partValidationPct ?? 20;
  const test = p.partTestPct ?? 20;
  if (Math.round(train + val + test) !== 100) {
    erreurs.push(
      lang === 'fr'
        ? `Contrôle croisé validation : la somme Train (${train}%) + Validation (${val}%) + Test (${test}%) vaut ${train + val + test} % au lieu de 100 %.`
        : `Walk-forward cross-check: Train (${train}%) + Validation (${val}%) + Test (${test}%) equals ${train + val + test}% instead of 100%.`
    );
  }

  // 5. Verrou du test final obligatoire
  if (p.verrouTestFinal === false) {
    erreurs.push(
      lang === 'fr'
        ? 'Contrôle croisé validation : le verrou d’isolation du test final ne doit pas être désactivé.'
        : 'Walk-forward cross-check: final test isolation lock must remain enabled.'
    );
  }

  return erreurs;
}

export function verifierGardeFous(p: ParametresAnalyse, lang: Langue = 'fr'): string[] {
  const erreurs: string[] = [];
  if ((p.modeExecution ?? 'PAPER') !== 'PAPER') {
    erreurs.push(tField(lang, 'modeExecution').gardeFou);
  }
  if (p.vetoRisqueActif === false) {
    erreurs.push(tField(lang, 'vetoRisqueActif').gardeFou);
  }
  if (p.auditObligatoire === false) {
    erreurs.push(tField(lang, 'auditObligatoire').gardeFou);
  }
  if (p.coutsInclusObligatoire === false) {
    erreurs.push(tField(lang, 'coutsInclusObligatoire').gardeFou);
  }
  if (!p.interditLevier) {
    erreurs.push(tField(lang, 'interditLevier').gardeFou);
  }
  if (!p.interditVenteDecouvert) {
    erreurs.push(tField(lang, 'interditVenteDecouvert').gardeFou);
  }
  if (p.seuilConfiancePct < 40) {
    erreurs.push(tField(lang, 'seuilConfiancePct').gardeFou);
  }
  return erreurs;
}

export function validerParametresComplets(
  p: ParametresAnalyse,
  lang: Langue = 'fr'
): FullValidationResult {
  const erreursParChamp: Record<string, string> = {};
  for (const meta of REGISTRE_PARAMETRES) {
    const val = getParamValue(p, meta.id);
    const err = validerChamp(meta, val, lang);
    if (err) {
      erreursParChamp[meta.id] = err;
    }
  }
  const erreursCroisees = validerControlesCroises(p, lang);
  const erreursGardeFous = verifierGardeFous(p, lang);
  const erreurs = [
    ...Object.values(erreursParChamp),
    ...erreursCroisees,
    ...erreursGardeFous,
  ];
  return {
    valide: erreurs.length === 0,
    erreursParChamp,
    erreursCroisees,
    erreursGardeFous,
    erreurs,
  };
}

/**
 * Tente une modification sur un paramètre en appliquant les garde-fous non désactivables.
 * Si le garde-fou refuse, la valeur précédente reste strictement inchangée.
 */
export function tenterModificationParametre(
  current: ParametresAnalyse,
  id: string,
  nextValue: unknown,
  lang: Langue = 'fr'
): {
  parametres: ParametresAnalyse;
  gardeFouBloque: boolean;
  message: string | null;
} {
  if (id === 'modeExecution' && nextValue !== 'PAPER') {
    return {
      parametres: current,
      gardeFouBloque: true,
      message: tField(lang, 'modeExecution').gardeFou,
    };
  }
  if (
    (id === 'vetoRisqueActif' ||
      id === 'auditObligatoire' ||
      id === 'coutsInclusObligatoire' ||
      id === 'interditLevier' ||
      id === 'interditVenteDecouvert') &&
    nextValue === false
  ) {
    return {
      parametres: current,
      gardeFouBloque: true,
      message: tField(lang, id).gardeFou,
    };
  }
  if (id === 'seuilConfiancePct' && Number(nextValue) < 40) {
    return {
      parametres: current,
      gardeFouBloque: true,
      message: tField(lang, 'seuilConfiancePct').gardeFou,
    };
  }

  return {
    parametres: setParamValue(current, id, nextValue),
    gardeFouBloque: false,
    message: null,
  };
}

export function normaliserAvecGardeFous(p: ParametresAnalyse): ParametresAnalyse {
  return {
    ...p,
    modeExecution: 'PAPER',
    vetoRisqueActif: true,
    auditObligatoire: true,
    coutsInclusObligatoire: true,
    interditLevier: true,
    interditVenteDecouvert: true,
    seuilConfiancePct: Math.max(40, Math.min(95, Number(p.seuilConfiancePct) || 60)),
  };
}
