import { ImpactPreviewResult, Langue, ParametresAnalyse } from '../types.ts';
import { estimerTempsCalculMs, validerParametresComplets } from './validation.ts';

/**
 * Calcule l'aperçu d'impact en O(1) (< 5 ms, largement sous le budget de 300 ms)
 * sans jamais lancer la simulation Monte Carlo complète.
 */
export function calculerApercuImpact(
  p: ParametresAnalyse,
  lang: Langue = 'fr'
): ImpactPreviewResult {
  const t0 = performance.now();

  const tempsCalculEstimeMs = estimerTempsCalculMs(p);
  const tempsCalculEstimeSec = Number((tempsCalculEstimeMs / 1000).toFixed(2));
  const risqueMaxTradePct = Number(p.risqueParTradePct || 0);
  const risqueMaxJourPct = Number(p.perteJournaliereMaxPct || 0);
  const risqueMaxTradeMontant = Number(((p.capital * risqueMaxTradePct) / 100).toFixed(2));
  const risqueMaxJourMontant = Number(((p.capital * risqueMaxJourPct) / 100).toFixed(2));
  const pertesAvantPause =
    risqueMaxTradePct > 0 ? Math.max(0, Math.floor(risqueMaxJourPct / risqueMaxTradePct)) : 0;

  const coutAllerRetourEstimePct = Number(
    (
      2 * p.couts.commissionPct +
      (p.couts.spreadBps + p.couts.slippageMaxBps) / 100 +
      p.horizonBarres * 0.25 * p.couts.financementJournalierPct
    ).toFixed(3)
  );

  const validation = validerParametresComplets(p, lang);
  const avertissementsRouge = [...validation.erreurs];

  const avertissementsOrange: string[] = [];
  if (p.nombreScenarios < 20000) {
    avertissementsOrange.push(
      lang === 'fr'
        ? `Nombre de scénarios faible (${p.nombreScenarios.toLocaleString('fr-FR')}) : variance élevée sur les queues P5/P95.`
        : `Low scenario count (${p.nombreScenarios.toLocaleString('en-US')}): higher P5/P95 tail variance.`
    );
  }
  if (p.risqueParTradePct > 2.5) {
    avertissementsOrange.push(
      lang === 'fr'
        ? `Risque par trade élevé (${p.risqueParTradePct} %) : exposition importante en cas de série perdante.`
        : `High risk per trade (${p.risqueParTradePct}%): elevated drawdown risk during losing streaks.`
    );
  }
  if (p.seuilConfiancePct < 60 && p.seuilConfiancePct >= 40) {
    avertissementsOrange.push(
      lang === 'fr'
        ? `Seuil de confiance inférieur au standard de 60 % (${p.seuilConfiancePct} %) : tolérance accrue aux signaux mitigés.`
        : `Confidence threshold below 60% standard (${p.seuilConfiancePct}%): more tolerant of mixed signals.`
    );
  }
  if (p.utiliserDonneesSynthetiques) {
    avertissementsOrange.push(
      lang === 'fr'
        ? 'Jeu synthétique hors-ligne actif : les prix ne reflètent pas le marché réel.'
        : 'Offline synthetic dataset enabled: prices do not reflect live market quotes.'
    );
  }
  if (p.sourcesActives.length === 1) {
    avertissementsOrange.push(
      lang === 'fr'
        ? `Une seule source active (${p.sourcesActives[0]}) : aucune confirmation croisée multi-sources.`
        : `Only one active source (${p.sourcesActives[0]}): no cross-agent confirmation.`
    );
  }
  if (tempsCalculEstimeSec > 10) {
    avertissementsOrange.push(
      lang === 'fr'
        ? `Temps de calcul estimé supérieur à 10 s (${tempsCalculEstimeSec} s).`
        : `Estimated compute time exceeds 10s (${tempsCalculEstimeSec}s).`
    );
  }

  const calculDureeMs = Number((performance.now() - t0).toFixed(3));

  return {
    calculDureeMs,
    tempsCalculEstimeMs,
    tempsCalculEstimeSec,
    risqueMaxTradeMontant,
    risqueMaxTradePct,
    risqueMaxJourMontant,
    risqueMaxJourPct,
    pertesAvantPause,
    coutAllerRetourEstimePct,
    avertissementsOrange,
    avertissementsRouge,
    blocageAnalyse: avertissementsRouge.length > 0,
  };
}
