import {
  DecisionFinale,
  EtapeTrace,
  JeuDonnees,
  ParametresAnalyse,
  RapportAgent,
  RapportAudit,
  RapportFinal,
  RapportQuestionsPro,
  RapportRisque,
  ResultatSimulation,
  StatutAudit,
} from '../types.ts';

export const MENTION_NON_CONSEIL = 'Ceci n’est pas un conseil financier.';

export interface DecisionRuleInput {
  auditStatut: StatutAudit;
  risqueVeto: boolean;
  motifsVeto: string[];
  confianceGlobalePct: number;
  seuilConfiancePct: number;
  esperanceNettePct: number;
  probabilitePertePct: number;
  accordAgents: boolean;
  a2Neutre: boolean;
  directionCandidate: 'ACHETER' | 'VENDRE';
  scoreAgrege: number;
}

export interface DecisionRuleOutput {
  decision: DecisionFinale;
  regleDeclenchee: RapportFinal['regleDeclenchee'];
  motifDecision: string;
}

/**
 * Fonction pure appliquant strictement l'ordre de priorité des règles de décision A8 :
 * 1. Audit BLOQUE -> ATTENDRE
 * 2. Veto Risque A6 -> ATTENDRE (non contournable)
 * 3. Confiance globale < seuilConfiancePct -> ATTENDRE
 * 4. Espérance > 0 ET P(perte) < 50 % ET accord agents -> ACHETER / VENDRE
 * 5. Sinon -> ATTENDRE
 */
export function evaluerRegleDecision(input: DecisionRuleInput): DecisionRuleOutput {
  if (input.auditStatut === 'BLOQUE') {
    return {
      decision: 'ATTENDRE',
      regleDeclenchee: 'AUDIT_BLOQUE',
      motifDecision: 'Décision bloquée par l’Auditeur (A9) : une ou plusieurs règles critiques de conformité ont échoué.',
    };
  }
  if (input.risqueVeto) {
    return {
      decision: 'ATTENDRE',
      regleDeclenchee: 'VETO_RISQUE',
      motifDecision: `VETO du Gestionnaire de Risque (A6) — non contournable : ${input.motifsVeto.join(' ')}`,
    };
  }
  if (input.confianceGlobalePct < input.seuilConfiancePct) {
    return {
      decision: 'ATTENDRE',
      regleDeclenchee: 'CONFIANCE_INSUFFISANTE',
      motifDecision: `Confiance globale insuffisante (${input.confianceGlobalePct} % < seuil requis de ${input.seuilConfiancePct} %).`,
    };
  }
  if (
    input.esperanceNettePct > 0 &&
    input.probabilitePertePct < 50 &&
    input.accordAgents &&
    !input.a2Neutre
  ) {
    return {
      decision: input.directionCandidate,
      regleDeclenchee: 'CONDITIONS_FAVORABLES',
      motifDecision: `Accord des agents (score agrégé ${input.scoreAgrege >= 0 ? '+' : ''}${input.scoreAgrege.toFixed(
        2
      )}), espérance nette positive (+${input.esperanceNettePct} % après coûts) et probabilité de perte maîtrisée (${
        input.probabilitePertePct
      } % < 50 %).`,
    };
  }

  const raisons: string[] = [];
  if (input.esperanceNettePct <= 0) {
    raisons.push(`espérance nette négative ou nulle (${input.esperanceNettePct} %)`);
  }
  if (input.probabilitePertePct >= 50) {
    raisons.push(`probabilité de perte >= 50 % (${input.probabilitePertePct} %)`);
  }
  if (!input.accordAgents || input.a2Neutre) {
    raisons.push(`absence d'accord directionnel suffisant entre les agents`);
  }
  return {
    decision: 'ATTENDRE',
    regleDeclenchee: 'DEFAUT_ATTENDRE',
    motifDecision: `Conditions d'entrée non réunies : ${raisons.join(', ')}.`,
  };
}

/**
 * Agent A8 — Décideur final.
 */
export function executerDecideur(
  id: string,
  parametres: ParametresAnalyse,
  donnees: JeuDonnees,
  rapportsAgents: RapportAgent[],
  simulation: ResultatSimulation,
  risque: RapportRisque,
  questionsPro: RapportQuestionsPro,
  audit: RapportAudit,
  trace: EtapeTrace[]
): RapportFinal {
  let weightedScoreSum = 0;
  let weightSum = 0;
  for (const r of rapportsAgents) {
    const w = r.id === 'A2' ? 0.5 : r.id === 'A3' ? 0.25 : 0.25;
    weightedScoreSum += r.score * r.confiance * w;
    weightSum += r.confiance * w;
  }
  const scoreAgrege = weightSum > 0 ? weightedScoreSum / weightSum : 0;

  const avgConfAgents =
    rapportsAgents.length > 0
      ? rapportsAgents.reduce((s, a) => s + a.confiance, 0) / rapportsAgents.length
      : 0;
  const edgeBoost =
    simulation.esperanceNettePct > 0 && simulation.probabilitePertePct < 50
      ? Math.min(0.25, (50 - simulation.probabilitePertePct) / 100)
      : -0.15;
  const penaltyContradiction = audit.contradictionsDetectees.length > 0 ? 0.12 : 0;
  const confianceGlobalePct = Number(
    Math.max(5, Math.min(95, (avgConfAgents + edgeBoost - penaltyContradiction) * 100)).toFixed(1)
  );
  const calculConfianceDetail = `Moy. agents ${(avgConfAgents * 100).toFixed(1)}% ${
    edgeBoost >= 0 ? '+' : ''
  }${(edgeBoost * 100).toFixed(1)}% (biais A5) - ${(penaltyContradiction * 100).toFixed(
    1
  )}% (contradictions A9) = ${confianceGlobalePct}%`;

  const a2 = rapportsAgents.find((a) => a.id === 'A2');
  const directionCandidate = simulation.directionSimulee;
  const accordAgents =
    rapportsAgents.filter((a) => a.verdict !== 'NEUTRE').length === 0
      ? false
      : (directionCandidate === 'ACHETER' && scoreAgrege > 0.1) ||
        (directionCandidate === 'VENDRE' && scoreAgrege < -0.1);

  const ruleRes = evaluerRegleDecision({
    auditStatut: audit.statut,
    risqueVeto: risque.veto,
    motifsVeto: risque.motifsVeto,
    confianceGlobalePct,
    seuilConfiancePct: parametres.seuilConfiancePct,
    esperanceNettePct: simulation.esperanceNettePct,
    probabilitePertePct: simulation.probabilitePertePct,
    accordAgents,
    a2Neutre: a2?.verdict === 'NEUTRE',
    directionCandidate,
    scoreAgrege,
  });

  const scenarioCentral = [...simulation.arbreScenarios].sort(
    (a, b) => b.probabilitePct - a.probabilitePct
  )[0];
  const pireScenarioP5 = {
    rendementPct: simulation.percentilesPct.p5,
    perteMontant: Number(((simulation.percentilesPct.p5 / 100) * parametres.capital).toFixed(2)),
  };
  const versionDonnees = `${donnees.qualite.hashDonnees.slice(0, 12)}@${donnees.qualite.dateFinUTC}`;

  const argumentsPour: string[] = [];
  const argumentsContre: string[] = [];

  for (const r of rapportsAgents) {
    if ((directionCandidate === 'ACHETER' && r.score > 0.1) || (directionCandidate === 'VENDRE' && r.score < -0.1)) {
      argumentsPour.push(`${r.nom} (${r.verdict}, score ${r.score}, confiance ${(r.confiance * 100).toFixed(0)} %) : ${r.explications[0]}`);
    } else if (r.verdict !== 'NEUTRE') {
      argumentsContre.push(`${r.nom} (${r.verdict}, score ${r.score}) diverge du biais simulé.`);
    } else {
      argumentsContre.push(`${r.nom} reste neutre (${r.explications[0]}).`);
    }
  }

  if (simulation.esperanceNettePct > 0) {
    argumentsPour.push(
      `Simulation ${simulation.modele} (${simulation.scenariosCount.toLocaleString('fr-FR')} scénarios) : espérance nette +${simulation.esperanceNettePct} %, objectif atteint avant stop dans ${simulation.probabiliteObjectifAvantStopPct} % des cas.`
    );
  } else {
    argumentsContre.push(
      `Simulation ${simulation.modele} : espérance nette après coûts défavorable (${simulation.esperanceNettePct} %) et P(perte) = ${simulation.probabilitePertePct} %.`
    );
  }

  if (risque.veto) {
    argumentsContre.push(...risque.motifsVeto);
  }

  const conditionsInvalidation = [
    `Cassure du niveau de stop-loss fixé à ${simulation.stopLoss}.`,
    `Retournement du score technique (A2) ou apparition d'un événement macro FORT imprévu dans les 24 h.`,
    `Dégradation de la perte journalière cumulée au-delà de ${parametres.perteJournaliereMaxPct} %.`,
  ];

  const limites = [
    `Les ${simulation.scenariosCount.toLocaleString('fr-FR')} trajectoires explorent des probabilités statistiques (${simulation.modele}) et ne constituent pas une liste exhaustive ni une certitude.`,
    `Deflated Sharpe Ratio = ${simulation.deflatedSharpe} (ajusté sur ${simulation.nombreEssaisTotal} essai(s) total).`,
    ...rapportsAgents.flatMap((a) => a.limites).slice(0, 3),
  ];

  const dateGenerationUTC = new Date().toISOString();

  const markdown = [
    `# Rapport de Décision QuantAgents — ${parametres.actif}`,
    ``,
    `> **${MENTION_NON_CONSEIL}** | **Mode : PAPER (aucun ordre réel envoyé)**`,
    ``,
    `- **ID Analyse** : \`${id}\``,
    `- **Version des données** : \`${versionDonnees}\``,
    `- **Décision finale** : **${ruleRes.decision}** (Règle : \`${ruleRes.regleDeclenchee}\`)`,
    `- **Motif** : ${ruleRes.motifDecision}`,
    `- **Confiance globale** : ${confianceGlobalePct} % (${calculConfianceDetail})`,
    `- **Scénario central** : ${scenarioCentral.branche} (${scenarioCentral.probabilitePct} %, cible ${scenarioCentral.ciblePrix})`,
    `- **Pire scénario (P5)** : ${pireScenarioP5.rendementPct} % (${pireScenarioP5.perteMontant})`,
    ``,
    `## Niveaux & Gestion du Risque (A6)`,
    `- **Entrée** : ${simulation.prixEntree} | **Stop-Loss** : ${simulation.stopLoss} | **Objectif** : ${simulation.objectif}`,
    `- **Taille** : ${risque.taillePositionUnites} unités | **R:R** : ${risque.ratioRR}`,
    ``,
    `## Arbre de scénarios A5 (${simulation.scenariosCount.toLocaleString('fr-FR')} scénarios, seed ${simulation.seed})`,
    ...simulation.arbreScenarios.map(
      (b) => `- **${b.branche}** : ${b.probabilitePct} % · cible ${b.ciblePrix} · rend. médian ${b.rendementMedianPct} % · ${b.conditionInvalidation}`
    ),
    ``,
    `---`,
    `*${MENTION_NON_CONSEIL}*`,
  ].join('\n');

  return {
    id,
    dateGenerationUTC,
    parametres,
    profilId: parametres.profilId,
    profilNom: parametres.profilNom,
    profilVersion: parametres.profilVersion,
    decision: ruleRes.decision,
    motifDecision: ruleRes.motifDecision,
    regleDeclenchee: ruleRes.regleDeclenchee,
    prixEntree: simulation.prixEntree,
    stopLoss: simulation.stopLoss,
    objectif: simulation.objectif,
    taillePositionUnites: risque.taillePositionUnites,
    valeurPosition: risque.valeurPosition,
    ratioRR: risque.ratioRR,
    confianceGlobalePct,
    calculConfianceDetail,
    scenarioCentral,
    pireScenarioP5,
    versionDonnees,
    argumentsPour,
    argumentsContre,
    conditionsInvalidation,
    limites,
    avertissementNonConseil: MENTION_NON_CONSEIL,
    modeTrading: 'PAPER',
    donnees,
    rapportsAgents,
    simulation,
    risque,
    questionsPro,
    audit,
    trace,
    markdown,
  };
}
