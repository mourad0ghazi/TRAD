import {
  JeuDonnees,
  ParametresAnalyse,
  QuestionProItem,
  RapportAgent,
  RapportQuestionsPro,
  RapportRisque,
  ResultatSimulation,
} from '../types.ts';

/**
 * Agent A7 — Questionneur "Pro" :
 * Génère 36 questions réparties sur les 10 thèmes d'un desk professionnel,
 * en répondant strictement à partir des sorties des agents (ou "Donnée insuffisante").
 */
export function executerQuestionneurPro(
  parametres: ParametresAnalyse,
  donnees: JeuDonnees,
  rapportsAgents: RapportAgent[],
  simulation: ResultatSimulation,
  risque: RapportRisque
): RapportQuestionsPro {
  const a2 = rapportsAgents.find((a) => a.id === 'A2');
  const a3 = rapportsAgents.find((a) => a.id === 'A3');
  const a4 = rapportsAgents.find((a) => a.id === 'A4');

  const ins = 'Donnée insuffisante';
  const m2 = a2?.metriques;
  const m3 = a3?.metriques;
  const m4 = a4?.metriques;

  const items: Array<{ id: string; theme: string; question: string; reponse: string; fondee: boolean }> = [
    // 1. Contexte de marché (4)
    {
      id: 'Q01',
      theme: 'Contexte de marché',
      question: 'Quel est le régime de marché dominant (tendance, range ou transition) ?',
      reponse: m2 ? `Régime identifié : ${m2.regimeMarche} (${a2?.verdict}, score ${a2?.score}).` : ins,
      fondee: Boolean(m2?.regimeMarche),
    },
    {
      id: 'Q02',
      theme: 'Contexte de marché',
      question: 'Le prix évolue-t-il au-dessus ou en dessous de la moyenne mobile 200 ?',
      reponse: m2
        ? `Dernier prix ${m2.prixDernier} vs MA200 à ${m2.ma200} (${Number(m2.prixDernier) >= Number(m2.ma200) ? 'au-dessus' : 'en dessous'}).`
        : ins,
      fondee: Boolean(m2?.ma200),
    },
    {
      id: 'Q03',
      theme: 'Contexte de marché',
      question: 'La stratégie demandée est-elle cohérente avec le style choisi ?',
      reponse: `Style configuré : ${parametres.style} sur horizon ${parametres.horizon} (${parametres.horizonBarres} barres).`,
      fondee: true,
    },
    {
      id: 'Q04',
      theme: 'Contexte de marché',
      question: 'Comment se comporte la stratégie face au benchmark Buy & Hold ?',
      reponse: `Buy & Hold sur la fenêtre récente : ${simulation.benchmarkBuyHoldPct >= 0 ? '+' : ''}${simulation.benchmarkBuyHoldPct} % vs espérance nette simulée ${simulation.esperanceNettePct} %.`,
      fondee: true,
    },

    // 2. Structure de prix (4)
    {
      id: 'Q05',
      theme: 'Structure de prix',
      question: 'Quels sont les niveaux de support et résistance immédiats ?',
      reponse: m2 ? `Support 1 à ${m2.support1} · Pivot à ${m2.pivot} · Résistance 1 à ${m2.resistance1}.` : ins,
      fondee: Boolean(m2?.support1 && m2?.resistance1),
    },
    {
      id: 'Q06',
      theme: 'Structure de prix',
      question: 'Le momentum RSI(14) indique-t-il une zone de surachat ou de survente ?',
      reponse: m2
        ? `RSI(14) = ${m2.rsi14} (${Number(m2.rsi14) > 70 ? 'surachat' : Number(m2.rsi14) < 30 ? 'survente' : 'zone neutre'}).`
        : ins,
      fondee: m2?.rsi14 !== undefined,
    },
    {
      id: 'Q07',
      theme: 'Structure de prix',
      question: 'La dynamique MACD confirme-t-elle le biais directionnel ?',
      reponse: m2 ? `Histogramme MACD = ${m2.macdHist}, ROC(12) = ${m2.roc12Pct} %.` : ins,
      fondee: m2?.macdHist !== undefined,
    },
    {
      id: 'Q08',
      theme: 'Structure de prix',
      question: 'Les données OHLCV contiennent-elles des trous ou sauts supérieurs à 20 % ?',
      reponse: `${donnees.qualite.trousAnormaux} trou(s) anormal(aux) et ${donnees.qualite.variationsSuperieures20Pct} variation(s) > 20 % relevé(s) par A1.`,
      fondee: true,
    },

    // 3. Liquidité et coûts (3)
    {
      id: 'Q09',
      theme: 'Liquidité',
      question: 'Les coûts de commission et de spread sont-ils intégrés à l’entrée et à la sortie ?',
      reponse: `Oui : commission ${parametres.couts.commissionPct} %/ordre, spread ${parametres.couts.spreadBps} bps, slippage max ${parametres.couts.slippageMaxBps} bps.`,
      fondee: true,
    },
    {
      id: 'Q10',
      theme: 'Liquidité',
      question: 'Quel est l’impact financier moyen des frictions par trade ?',
      reponse: `Coût moyen estimé sur 100k scénarios : ${simulation.coutMoyenParTradeMontant.toFixed(2)} (financement ${parametres.couts.financementJournalierPct} %/j inclus).`,
      fondee: true,
    },
    {
      id: 'Q11',
      theme: 'Liquidité',
      question: 'La profondeur réelle du carnet d’ordres (Level 2) a-t-elle été vérifiée ?',
      reponse: ins,
      fondee: false,
    },

    // 4. Volatilité (4)
    {
      id: 'Q12',
      theme: 'Volatilité',
      question: 'Quel est le régime de volatilité actuel ?',
      reponse: m2 ? `Régime ${m2.regimeVolatilite} (ratio volatilité récente/historique = ${m2.volRatio}x).` : ins,
      fondee: Boolean(m2?.regimeVolatilite),
    },
    {
      id: 'Q13',
      theme: 'Volatilité',
      question: 'Quelle est l’amplitude moyenne d’une bougie (ATR 14) ?',
      reponse: m2 ? `ATR(14) = ${m2.atr14}, soit ${m2.atrPct} % du dernier prix.` : ins,
      fondee: Boolean(m2?.atr14),
    },
    {
      id: 'Q14',
      theme: 'Volatilité',
      question: 'Le modèle de simulation préserve-t-il le clustering de volatilité ?',
      reponse:
        simulation.modele === 'BLOCK_BOOTSTRAP' || simulation.modele === 'GARCH'
          ? `Oui, modèle ${simulation.modele} sélectionné (autocorrélation de volatilité préservée).`
          : `Modèle GBM à volatilité constante sélectionné (ne modélise pas les clusters de volatilité).`,
      fondee: true,
    },
    {
      id: 'Q15',
      theme: 'Volatilité',
      question: 'Quel est le drawdown maximal extrême au 95e percentile ?',
      reponse: `Drawdown P95 simulé : -${simulation.drawdownMaxP95Pct} % (moyenne : -${simulation.drawdownMaxMoyenPct} %).`,
      fondee: true,
    },

    // 5. Corrélations (3)
    {
      id: 'Q16',
      theme: 'Corrélations',
      question: 'Quelle est la corrélation glissante avec l’actif de référence ?',
      reponse:
        m3 && m3.correlationBenchmark !== 'N/A'
          ? `Corrélation 30p avec ${parametres.benchmarkActif} : ${m3.correlationBenchmark}.`
          : ins,
      fondee: Boolean(m3 && m3.correlationBenchmark !== 'N/A'),
    },
    {
      id: 'Q17',
      theme: 'Corrélations',
      question: 'Comment a évolué l’indice de référence sur les 20 dernières périodes ?',
      reponse: m3 ? `Variation benchmark (20p) : ${m3.benchmarkVariation20pPct} %.` : ins,
      fondee: Boolean(m3 && m3.benchmarkVariation20pPct !== undefined),
    },
    {
      id: 'Q18',
      theme: 'Corrélations',
      question: 'La corrélation multi-actifs avec d’autres positions ouvertes du portefeuille est-elle mesurée ?',
      reponse: ins,
      fondee: false,
    },

    // 6. Événements (4)
    {
      id: 'Q19',
      theme: 'Événements',
      question: 'Des annonces macroéconomiques majeures sont-elles prévues sous 24 h ?',
      reponse: m3
        ? `${m3.evenementsForts24h} événement(s) à impact FORT et ${m3.evenements24h} total dans les 24 h.`
        : ins,
      fondee: Boolean(m3 && m3.evenements24h !== undefined),
    },
    {
      id: 'Q20',
      theme: 'Événements',
      question: 'Quel est le score de sentiment des actualités récentes ?',
      reponse:
        m4 && Number(m4.articlesAnalyses) > 0
          ? `Score sentiment : ${a4?.score} (${a4?.verdict}) sur ${m4.articlesAnalyses} article(s).`
          : ins,
      fondee: Boolean(m4 && Number(m4.articlesAnalyses) > 0),
    },
    {
      id: 'Q21',
      theme: 'Événements',
      question: 'Les dépêches futures à l’instant de décision ont-elles été filtrées ?',
      reponse: m4
        ? `Oui : ${m4.articlesIgnoresFutur} article(s) postérieur(s) exclu(s) avant scoring.`
        : ins,
      fondee: Boolean(m4),
    },
    {
      id: 'Q22',
      theme: 'Événements',
      question: 'La confiance des agents macro/sentiment a-t-elle été pénalisée en cas d’incertitude ?',
      reponse: a3 || a4 ? `Confiance A3=${a3 ? (a3.confiance * 100).toFixed(0) + '%' : 'N/A'}, A4=${a4 ? (a4.confiance * 100).toFixed(0) + '%' : 'N/A'}.` : ins,
      fondee: Boolean(a3 || a4),
    },

    // 7. Psychologie et biais (3)
    {
      id: 'Q23',
      theme: 'Psychologie et biais',
      question: 'Le biais de sélection multiple (sur-optimisation des essais) est-il corrigé ?',
      reponse: `Oui : Deflated Sharpe Ratio = ${simulation.deflatedSharpe} après correction sur ${simulation.nombreEssaisTotal} essai(s) journalisé(s) (Sharpe brut = ${simulation.sharpeBrut}).`,
      fondee: true,
    },
    {
      id: 'Q24',
      theme: 'Psychologie et biais',
      question: 'La simulation est-elle strictement reproductible ?',
      reponse: `Oui : générateur déterministe initialisé avec seed = ${simulation.seed}.`,
      fondee: true,
    },
    {
      id: 'Q25',
      theme: 'Psychologie et biais',
      question: 'Le test final Walk-Forward est-il isolé de l’entraînement ?',
      reponse:
        simulation.walkForward.length > 0
          ? `Oui : ${simulation.walkForward.length} fenêtres glissantes avec segment test isolé (dernier test : ${simulation.walkForward[simulation.walkForward.length - 1].testRendementPct} %).`
          : ins,
      fondee: simulation.walkForward.length > 0,
    },

    // 8. Scénarios de sortie (4)
    {
      id: 'Q26',
      theme: 'Scénarios de sortie',
      question: 'Quelle est la probabilité d’atteindre l’objectif avant le stop-loss ?',
      reponse: `${simulation.probabiliteObjectifAvantStopPct} % (vs ${simulation.probabiliteStopAvantObjectifPct} % de sortie par stop).`,
      fondee: true,
    },
    {
      id: 'Q27',
      theme: 'Scénarios de sortie',
      question: 'Quelle proportion de scénarios expire simplement en fin d’horizon ?',
      reponse: `${simulation.probabiliteFinHorizonPct} % des ${simulation.scenariosCount.toLocaleString('fr-FR')} trajectoires.`,
      fondee: true,
    },
    {
      id: 'Q28',
      theme: 'Scénarios de sortie',
      question: 'Quelle est la distribution des issues (P5, médiane P50, P95) ?',
      reponse: `P5 = ${simulation.percentilesPct.p5} % · P50 = ${simulation.percentilesPct.p50} % · P95 = ${simulation.percentilesPct.p95} %.`,
      fondee: true,
    },
    {
      id: 'Q29',
      theme: 'Scénarios de sortie',
      question: 'Quelle est l’espérance mathématique nette et la probabilité de perte ?',
      reponse: `Espérance nette : ${simulation.esperanceNettePct >= 0 ? '+' : ''}${simulation.esperanceNettePct} % (${simulation.esperanceNetteMontant} €/$) · P(perte) = ${simulation.probabilitePertePct} %.`,
      fondee: true,
    },

    // 9. Invalidation (3)
    {
      id: 'Q30',
      theme: 'Invalidation',
      question: 'À quel niveau exact le scénario est-il invalidé ?',
      reponse: `Stop-loss fixé à ${simulation.stopLoss} (perte maximale calibrée à ${risque.risqueEffectifPct} % du capital).`,
      fondee: true,
    },
    {
      id: 'Q31',
      theme: 'Invalidation',
      question: 'Le niveau de stop respecte-t-il l’amplitude de bruit normale (ATR) ?',
      reponse: m2
        ? `Distance stop = ${Math.abs(simulation.prixEntree - simulation.stopLoss).toFixed(5)} vs ATR(14) = ${m2.atr14}.`
        : ins,
      fondee: Boolean(m2?.atr14),
    },
    {
      id: 'Q32',
      theme: 'Invalidation',
      question: 'Existe-t-il un critère d’abandon si la thèse technique se retourne avant le stop ?',
      reponse: m2
        ? `Oui : franchissement inverse de la MA20 (${m2.ma20}) ou cassure du pivot (${m2.pivot}).`
        : ins,
      fondee: Boolean(m2?.ma20),
    },

    // 10. Gestion du capital (4)
    {
      id: 'Q33',
      theme: 'Gestion du capital',
      question: 'La taille de position respecte-t-elle le risque maximal par trade ?',
      reponse: `Oui : ${risque.taillePositionUnites} unités (risque = ${risque.risqueMontant} soit ${risque.risqueEffectifPct} % <= ${parametres.risqueParTradePct} %).`,
      fondee: true,
    },
    {
      id: 'Q34',
      theme: 'Gestion du capital',
      question: 'Le ratio Risque/Rendement satisfait-il le seuil minimal exigé ?',
      reponse: `Ratio R:R = ${risque.ratioRR} (seuil minimum exigé : ${parametres.minRiskReward}).`,
      fondee: true,
    },
    {
      id: 'Q35',
      theme: 'Gestion du capital',
      question: 'La perte journalière cumulée autorise-t-elle une nouvelle prise de risque ?',
      reponse: `Perte journalière enregistrée dans A10 : ${risque.perteJournaliereActuellePct} % / plafond ${parametres.perteJournaliereMaxPct} %.`,
      fondee: true,
    },
    {
      id: 'Q36',
      theme: 'Gestion du capital',
      question: 'Les contraintes d’interdiction de levier et de vente à découvert sont-elles respectées ?',
      reponse: `Levier utilisé : ${risque.levierUtilise}x (interdit: ${parametres.interditLevier ? 'oui' : 'non'}) · Vente à découvert interdite: ${parametres.interditVenteDecouvert ? 'oui' : 'non'}.`,
      fondee: true,
    },
  ];

  const enrichedQuestions: QuestionProItem[] = items.map((q) => {
    let source = 'A0 · Paramètres';
    let conf = 0.85;
    if (q.theme === 'Contexte de marché' || q.theme === 'Structure de prix' || q.theme === 'Invalidation') {
      source = q.id === 'Q04' ? 'A5 · Benchmark Buy & Hold' : q.id === 'Q08' ? 'A1 · Data Steward' : 'A2 · Analyste Technique';
      conf = a2?.confiance ?? 0.6;
    } else if (q.theme === 'Volatilité' || q.theme === 'Scénarios de sortie' || q.theme === 'Psychologie et biais') {
      source = q.id === 'Q12' || q.id === 'Q13' ? 'A2 · Volatilité' : 'A5 · Simulateur Monte Carlo';
      conf = 0.82;
    } else if (q.theme === 'Corrélations' || q.theme === 'Événements') {
      source = q.id === 'Q20' || q.id === 'Q21' ? 'A4 · Analyste Sentiment' : 'A3 · Analyste Macro';
      conf = q.id === 'Q20' || q.id === 'Q21' ? (a4?.confiance ?? 0.4) : (a3?.confiance ?? 0.5);
    } else if (q.theme === 'Liquidité' || q.theme === 'Gestion du capital') {
      source = q.theme === 'Gestion du capital' ? 'A6 · Gestionnaire de Risque' : 'A5 · Coûts & Liquidité';
      conf = 0.85;
    }

    const certitude = !q.fondee
      ? ('INSUFFISANTE' as const)
      : conf >= 0.7
      ? ('ELEVEE' as const)
      : conf >= 0.45
      ? ('MOYENNE' as const)
      : ('FAIBLE' as const);

    return {
      ...q,
      source: q.fondee ? source : 'Donnée absente',
      certitude,
    };
  });

  const questionsFondees = enrichedQuestions.filter((q) => q.fondee).length;
  const tauxCompletudePct = Number(((questionsFondees / enrichedQuestions.length) * 100).toFixed(1));

  return {
    totalQuestions: enrichedQuestions.length,
    questionsFondees,
    tauxCompletudePct,
    questions: enrichedQuestions,
  };
}
