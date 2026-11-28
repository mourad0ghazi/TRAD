import { validerParametres } from '../config/settings.ts';
import { executerDataSteward } from '../data/agent_a1.ts';
import { executerSimulateurMonteCarlo } from '../engine/simulation.ts';
import {
  EtapeTrace,
  OHLCVBar,
  ParametresAnalyse,
  RapportAgent,
  RapportFinal,
} from '../types.ts';
import { executerAuditeur } from './auditor.ts';
import { executerDecideur } from './decider.ts';
import { executerAnalysteMacro } from './macro.ts';
import { executerQuestionneurPro } from './questioner.ts';
import { executerGestionnaireRisque } from './risk.ts';
import { executerAnalysteSentiment } from './sentiment.ts';
import { executerAnalysteTechnique } from './technical.ts';

export type ProgressCallback = (step: EtapeTrace) => void;

export interface OrchestratorInput {
  parametres: ParametresAnalyse;
  rawBars: OHLCVBar[];
  rawBenchmarkBars: OHLCVBar[];
  sourceLabel: string;
  nombreEssaisTotal: number;
  perteJournaliereActuellePct: number;
  onProgress?: ProgressCallback;
}

function yieldTick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 12));
}

/**
 * Agent A0 — Orchestrateur :
 * Point d'entrée unique exécutant le pipeline complet :
 * Validation -> A1 -> A2/A3/A4 -> A5 -> A6 -> A7 -> A9 -> A8 -> Trace.
 */
export async function executerPipelineOrchestrateur(
  input: OrchestratorInput
): Promise<RapportFinal> {
  const { parametres, rawBars, rawBenchmarkBars, sourceLabel, nombreEssaisTotal, perteJournaliereActuellePct, onProgress } = input;
  const trace: EtapeTrace[] = [];

  const pushTrace = (step: EtapeTrace) => {
    trace.push(step);
    onProgress?.(step);
  };

  // Étape 0 : Validation stricte des paramètres
  const tVal = performance.now();
  const validation = validerParametres(parametres);
  if (!validation.valide) {
    const errStep: EtapeTrace = {
      agent: 'A0',
      libelle: 'Validation des paramètres',
      statut: 'BLOQUE',
      dureeMs: Number((performance.now() - tVal).toFixed(2)),
      detail: validation.erreurs.join(' | '),
    };
    pushTrace(errStep);
    throw new Error(validation.erreurs.join('\n'));
  }
  pushTrace({
    agent: 'A0',
    libelle: 'Validation des paramètres',
    statut: 'OK',
    dureeMs: Number((performance.now() - tVal).toFixed(2)),
    detail: `${parametres.actif} · ${parametres.horizon} · ${parametres.nombreScenarios.toLocaleString('fr-FR')} scénarios · Seed ${parametres.seed}`,
  });
  await yieldTick();

  // Étape 1 : A1 Data Steward (arrêt propre si BLOQUE)
  const tA1 = performance.now();
  const donnees = await executerDataSteward(rawBars, rawBenchmarkBars, parametres, sourceLabel);
  const a1Step: EtapeTrace = {
    agent: 'A1',
    libelle: 'Data Steward (qualité & anti look-ahead)',
    statut: donnees.qualite.statut === 'BLOQUE' ? 'BLOQUE' : donnees.qualite.statut === 'AVERTISSEMENT' ? 'AVERTISSEMENT' : 'OK',
    dureeMs: Number((performance.now() - tA1).toFixed(2)),
    detail: donnees.qualite.resume,
  };
  pushTrace(a1Step);
  if (donnees.qualite.statut === 'BLOQUE') {
    throw new Error(`Arrêt du pipeline par A1 (Data Steward) : ${donnees.qualite.resume}`);
  }
  await yieldTick();

  // Étape 2 : A2, A3, A4 (dégradation gracieuse si A3/A4 échoue)
  const rapportsAgents: RapportAgent[] = [];

  if (parametres.sourcesActives.includes('TECHNIQUE')) {
    const a2 = executerAnalysteTechnique(donnees, parametres);
    rapportsAgents.push(a2);
    pushTrace({
      agent: 'A2',
      libelle: 'Analyste Technique',
      statut: a2.statut === 'OK' ? 'OK' : 'AVERTISSEMENT',
      dureeMs: a2.dureeMs,
      detail: `${a2.verdict} (score ${a2.score}, confiance ${(a2.confiance * 100).toFixed(0)} %)`,
    });
  }

  if (parametres.sourcesActives.includes('MACRO')) {
    try {
      const a3 = executerAnalysteMacro(donnees, parametres);
      rapportsAgents.push(a3);
      pushTrace({
        agent: 'A3',
        libelle: 'Analyste Macro',
        statut: a3.statut === 'OK' ? 'OK' : 'AVERTISSEMENT',
        dureeMs: a3.dureeMs,
        detail: `${a3.verdict} (score ${a3.score}, confiance ${(a3.confiance * 100).toFixed(0)} %)`,
      });
    } catch (e) {
      pushTrace({
        agent: 'A3',
        libelle: 'Analyste Macro (mode dégradé)',
        statut: 'AVERTISSEMENT',
        dureeMs: 0,
        detail: e instanceof Error ? e.message : 'Erreur macro ignorée en mode dégradé.',
      });
    }
  }

  if (parametres.sourcesActives.includes('SENTIMENT')) {
    try {
      const a4 = executerAnalysteSentiment(donnees, parametres);
      rapportsAgents.push(a4);
      pushTrace({
        agent: 'A4',
        libelle: 'Analyste Sentiment',
        statut: a4.statut === 'OK' ? 'OK' : 'AVERTISSEMENT',
        dureeMs: a4.dureeMs,
        detail: `${a4.verdict} (score ${a4.score}, confiance ${(a4.confiance * 100).toFixed(0)} %)`,
      });
    } catch (e) {
      pushTrace({
        agent: 'A4',
        libelle: 'Analyste Sentiment (mode dégradé)',
        statut: 'AVERTISSEMENT',
        dureeMs: 0,
        detail: e instanceof Error ? e.message : 'Erreur sentiment ignorée en mode dégradé.',
      });
    }
  }
  await yieldTick();

  // Calcul des niveaux candidats Entrée / Stop / Objectif via dernier prix et ATR(14), ou niveaux manuels validés
  const lastBar = donnees.bars[donnees.bars.length - 1];
  const a2Report = rapportsAgents.find((r) => r.id === 'A2');
  const atr = a2Report && typeof a2Report.metriques.atr14 === 'number' && a2Report.metriques.atr14 > 0
    ? a2Report.metriques.atr14
    : lastBar.close * 0.012;

  const avgScore =
    rapportsAgents.length > 0
      ? rapportsAgents.reduce((s, a) => s + a.score * a.confiance, 0) /
        Math.max(0.01, rapportsAgents.reduce((s, a) => s + a.confiance, 0))
      : 0;

  let prixEntree = lastBar.close;
  let directionCandidate: 'ACHETER' | 'VENDRE' = avgScore >= 0 ? 'ACHETER' : 'VENDRE';
  let stopLoss: number;
  let objectif: number;

  if (
    parametres.modeNiveaux === 'MANUEL' &&
    parametres.entreeManuelle &&
    parametres.stopManuel &&
    parametres.objectifManuel
  ) {
    prixEntree = parametres.entreeManuelle;
    stopLoss = parametres.stopManuel;
    objectif = parametres.objectifManuel;
    directionCandidate = objectif >= prixEntree ? 'ACHETER' : 'VENDRE';
  } else {
    const stopDist = atr * 1.5;
    const targetDist = stopDist * Math.max(parametres.minRiskReward, 1.8);
    stopLoss =
      directionCandidate === 'ACHETER'
        ? Math.max(0.0001, prixEntree - stopDist)
        : prixEntree + stopDist;
    objectif =
      directionCandidate === 'ACHETER'
        ? prixEntree + targetDist
        : Math.max(0.0001, prixEntree - targetDist);
  }

  // Étape 3 : A5 Simulateur Monte Carlo
  const simulation = executerSimulateurMonteCarlo(
    donnees,
    parametres,
    directionCandidate,
    prixEntree,
    stopLoss,
    objectif,
    nombreEssaisTotal
  );
  pushTrace({
    agent: 'A5',
    libelle: `Simulateur Monte Carlo (${parametres.modeleSimulation})`,
    statut: 'OK',
    dureeMs: simulation.computeTimeMs,
    detail: `${simulation.scenariosCount.toLocaleString('fr-FR')} scénarios en ${simulation.computeTimeMs} ms · Espérance ${simulation.esperanceNettePct >= 0 ? '+' : ''}${simulation.esperanceNettePct} % · DSR ${simulation.deflatedSharpe}`,
  });
  await yieldTick();

  // Étape 4 : A6 Gestionnaire de Risque
  const tA6 = performance.now();
  const risque = executerGestionnaireRisque(
    parametres,
    directionCandidate,
    prixEntree,
    stopLoss,
    objectif,
    perteJournaliereActuellePct
  );
  pushTrace({
    agent: 'A6',
    libelle: 'Gestionnaire de Risque',
    statut: risque.veto ? 'BLOQUE' : risque.avertissements.length > 0 ? 'AVERTISSEMENT' : 'OK',
    dureeMs: Number((performance.now() - tA6).toFixed(2)),
    detail: risque.veto
      ? `VETO émis : ${risque.motifsVeto[0]}`
      : `Taille ${risque.taillePositionUnites} · Risque ${risque.risqueEffectifPct} % · R:R ${risque.ratioRR}`,
  });
  await yieldTick();

  // Étape 5 : A7 Questionneur Pro
  const tA7 = performance.now();
  const questionsPro = executerQuestionneurPro(parametres, donnees, rapportsAgents, simulation, risque);
  pushTrace({
    agent: 'A7',
    libelle: 'Questionneur Pro (36 questions)',
    statut: 'OK',
    dureeMs: Number((performance.now() - tA7).toFixed(2)),
    detail: `Complétude : ${questionsPro.questionsFondees}/${questionsPro.totalQuestions} (${questionsPro.tauxCompletudePct} %)`,
  });
  await yieldTick();

  // Étape 6 : A9 Auditeur
  const tA9 = performance.now();
  const audit = executerAuditeur(parametres, donnees, rapportsAgents, simulation);
  pushTrace({
    agent: 'A9',
    libelle: 'Auditeur de Conformité',
    statut: audit.statut,
    dureeMs: Number((performance.now() - tA9).toFixed(2)),
    detail: `Statut ${audit.statut} · Anti look-ahead ${audit.antiLookAheadValide ? 'validé' : 'échoué'}`,
  });
  await yieldTick();

  // Étape 7 : A8 Décideur
  const tA8 = performance.now();
  const id = `ANA-${Date.now().toString(36).toUpperCase()}-${parametres.seed}`;
  const rapportFinal = executerDecideur(
    id,
    parametres,
    donnees,
    rapportsAgents,
    simulation,
    risque,
    questionsPro,
    audit,
    trace
  );
  pushTrace({
    agent: 'A8',
    libelle: 'Décideur Final',
    statut: rapportFinal.decision === 'ATTENDRE' && (risque.veto || audit.statut === 'BLOQUE') ? 'AVERTISSEMENT' : 'OK',
    dureeMs: Number((performance.now() - tA8).toFixed(2)),
    detail: `Décision : ${rapportFinal.decision} · Confiance ${rapportFinal.confianceGlobalePct} %`,
  });

  return rapportFinal;
}
