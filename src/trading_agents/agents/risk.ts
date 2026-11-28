import { ParametresAnalyse, RapportRisque } from '../types.ts';

/**
 * Agent A6 — Gestionnaire de Risque :
 * - Calcule la taille de position pour que la perte au stop <= risqueParTradePct du capital
 * - Vérifie le ratio R:R >= minRiskReward (défaut 1.5)
 * - Vérifie la perte journalière maximale déjà atteinte (lue dans le journal A10)
 * - Vérifie les contraintes interditLevier et interditVenteDecouvert
 * - Peut émettre un VETO non contournable
 */
export function executerGestionnaireRisque(
  parametres: ParametresAnalyse,
  directionCandidate: 'ACHETER' | 'VENDRE',
  prixEntree: number,
  stopLoss: number,
  objectif: number,
  perteJournaliereActuellePct: number
): RapportRisque {
  const motifsVeto: string[] = [];
  const avertissements: string[] = [];

  const distanceStop = Math.abs(prixEntree - stopLoss);
  const distanceObjectif = Math.abs(objectif - prixEntree);
  const ratioRR = distanceStop > 1e-9 ? distanceObjectif / distanceStop : 0;

  // Taille de position théorique basée sur le risque maximal autorisé
  const risqueMaxMontant = parametres.capital * (parametres.risqueParTradePct / 100);
  let taillePositionUnites = distanceStop > 1e-9 ? risqueMaxMontant / distanceStop : 0;
  let valeurPosition = taillePositionUnites * prixEntree;
  let levierUtilise = parametres.capital > 0 ? valeurPosition / parametres.capital : 0;

  // Contrainte pas de levier : plafonner à 1x capital
  let pasDeLevier = true;
  if (parametres.interditLevier && levierUtilise > 1.0) {
    taillePositionUnites = parametres.capital / prixEntree;
    valeurPosition = parametres.capital;
    levierUtilise = 1.0;
    avertissements.push(
      `Taille de position plafonnée au capital disponible (${parametres.capital.toFixed(0)}) car l'effet de levier est interdit.`
    );
  } else if (!parametres.interditLevier && levierUtilise > 5.0) {
    pasDeLevier = false;
    motifsVeto.push(`Levier requis excessif (${levierUtilise.toFixed(2)}x > 5x).`);
  }

  const risqueMontant = taillePositionUnites * distanceStop;
  const risqueEffectifPct = parametres.capital > 0 ? (risqueMontant / parametres.capital) * 100 : 0;

  // Contrainte vente à découvert
  const pasDeVenteDecouvert = !(directionCandidate === 'VENDRE' && parametres.interditVenteDecouvert);
  if (!pasDeVenteDecouvert) {
    motifsVeto.push(
      `VETO : La direction suggérée est VENDRE, mais la vente à découvert est interdite par les paramètres.`
    );
  }

  // Contrainte ratio R:R minimum
  const ratioRRMin = ratioRR >= parametres.minRiskReward;
  if (!ratioRRMin) {
    motifsVeto.push(
      `VETO : Ratio Risque/Rendement insuffisant (${ratioRR.toFixed(2)} < ${parametres.minRiskReward.toFixed(2)} requis).`
    );
  }

  // Contrainte perte journalière maximale (lue dans le journal A10)
  const plafondPerteJournaliere = perteJournaliereActuellePct < parametres.perteJournaliereMaxPct;
  if (!plafondPerteJournaliere) {
    motifsVeto.push(
      `VETO : Perte journalière cumulée (${perteJournaliereActuellePct.toFixed(2)} %) >= plafond maximal autorisé (${parametres.perteJournaliereMaxPct.toFixed(2)} %).`
    );
  }

  if (distanceStop <= 1e-9) {
    motifsVeto.push(`VETO : Distance entre le prix d'entrée et le stop-loss nulle ou invalide.`);
  }

  return {
    veto: motifsVeto.length > 0,
    motifsVeto,
    avertissements,
    taillePositionUnites: Number(taillePositionUnites.toFixed(4)),
    valeurPosition: Number(valeurPosition.toFixed(2)),
    levierUtilise: Number(levierUtilise.toFixed(2)),
    risqueMontant: Number(risqueMontant.toFixed(2)),
    risqueEffectifPct: Number(risqueEffectifPct.toFixed(2)),
    ratioRR: Number(ratioRR.toFixed(2)),
    perteJournaliereActuellePct: Number(perteJournaliereActuellePct.toFixed(2)),
    contraintesRespectees: {
      pasDeLevier,
      pasDeVenteDecouvert,
      ratioRRMin,
      plafondPerteJournaliere,
    },
  };
}
