import { PRESET_ASSETS } from '../config/settings.ts';
import { RapportFinal } from '../types.ts';
import {
  AnnotationGraphique,
  CHART_COLORS,
  CommandeGraphique,
  EtapePlanGraphique,
  ModeGraphique,
  SourceAgentRef,
  STALE_DATA_THRESHOLD_SECONDS,
  StatutEtape,
} from './types.ts';

const VALID_SOURCES: SourceAgentRef[] = ['A2', 'A3', 'A4', 'A5'];

export interface ValidationCommandeResult {
  valide: boolean;
  annotationsValides: AnnotationGraphique[];
  etapesValides: EtapePlanGraphique[];
  rejets: string[];
}

function hashRapide(payload: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Valide strictement une CommandeGraphique :
 * - Toute annotation sans sourceAgent valide (A2, A3, A4 ou A5) est rejetée.
 * - Toute étape sans condition d'invalidation est refusée (garde-fou B6).
 * - Aucun prix n'est accepté s'il est <= 0 ou NaN.
 */
export function validerCommandeGraphique(commande: Partial<CommandeGraphique>): ValidationCommandeResult {
  const rejets: string[] = [];

  if (!commande.actif || commande.actif.trim().length === 0) {
    rejets.push('Commande rejetée : actif manquant.');
  }
  if (!commande.uniteTemps || !['1h', '4h', '1d'].includes(commande.uniteTemps)) {
    rejets.push('Commande rejetée : unité de temps invalide (attendu : 1h, 4h ou 1d).');
  }
  if (!commande.mode || !['LIVE', 'DIFFERE', 'FIGE'].includes(commande.mode)) {
    rejets.push('Commande rejetée : mode invalide (attendu : LIVE, DIFFERE ou FIGE).');
  }

  const annotationsValides: AnnotationGraphique[] = [];
  for (const ann of commande.annotations || []) {
    if (!ann.sourceAgent || !VALID_SOURCES.includes(ann.sourceAgent)) {
      rejets.push(
        `Annotation « ${ann.label || ann.id} » rejetée : aucune référence d’agent justificatif (A2, A3, A4 ou A5).`
      );
      continue;
    }
    if (!ann.explication || ann.explication.trim().length === 0) {
      rejets.push(`Annotation « ${ann.label || ann.id} » rejetée : explication manquante.`);
      continue;
    }
    if (ann.prix !== undefined && (!Number.isFinite(ann.prix) || ann.prix <= 0)) {
      rejets.push(`Annotation « ${ann.label || ann.id} » rejetée : niveau de prix invalide.`);
      continue;
    }
    annotationsValides.push(ann);
  }

  const etapesValides: EtapePlanGraphique[] = [];
  for (const etape of commande.etapes || []) {
    if (!etape.sourceAgent || !VALID_SOURCES.includes(etape.sourceAgent)) {
      rejets.push(
        `Étape #${etape.numero} rejetée : source d’agent manquante ou non reconnue (${etape.sourceAgent}).`
      );
      continue;
    }
    if (!etape.conditionInvalidation || etape.conditionInvalidation.trim().length < 5) {
      rejets.push(
        `Étape #${etape.numero} (« ${etape.actionCondition} ») refusée : condition d’invalidation obligatoire manquante.`
      );
      continue;
    }
    if (!Number.isFinite(etape.niveau) || etape.niveau <= 0) {
      rejets.push(`Étape #${etape.numero} rejetée : niveau de prix invalide.`);
      continue;
    }
    etapesValides.push(etape);
  }

  const valide =
    Boolean(commande.actif?.trim()) &&
    Boolean(commande.uniteTemps && ['1h', '4h', '1d'].includes(commande.uniteTemps)) &&
    Boolean(commande.mode && ['LIVE', 'DIFFERE', 'FIGE'].includes(commande.mode));

  return { valide, annotationsValides, etapesValides, rejets };
}

/**
 * Construit les annotations et étapes exclusivement à partir des sorties vérifiées de RapportFinal (A2, A3, A4, A5).
 * L'interpréteur n'invente jamais un prix.
 */
export function construireCommandeDepuisRapport(
  rapport: RapportFinal,
  overrides: {
    actif?: string;
    uniteTemps?: '1h' | '4h' | '1d';
    mode?: ModeGraphique;
    dateFigeeUTC?: string;
    afficherScenariosSimulation?: boolean;
    afficherZones?: boolean;
    afficherEvenements?: boolean;
    explicationAssistant?: string;
  } = {}
): CommandeGraphique {
  const a2 = rapport.rapportsAgents.find((a) => a.id === 'A2');
  const a3 = rapport.rapportsAgents.find((a) => a.id === 'A3');
  const a4 = rapport.rapportsAgents.find((a) => a.id === 'A4');
  const sim = rapport.simulation;

  const actif = overrides.actif || rapport.parametres.actif;
  const uniteTemps = overrides.uniteTemps || rapport.parametres.intervalle;
  const mode: ModeGraphique = overrides.mode || 'LIVE';
  const afficherScenariosSimulation = overrides.afficherScenariosSimulation ?? true;
  const afficherZones = overrides.afficherZones ?? true;
  const afficherEvenements = overrides.afficherEvenements ?? true;

  const annotations: AnnotationGraphique[] = [];
  const etapes: EtapePlanGraphique[] = [];

  const isLong = sim.directionSimulee === 'ACHETER';
  const entry = sim.prixEntree;
  const stop = sim.stopLoss;
  const target = sim.objectif;

  // 1. Niveaux principaux (A5 + A2)
  annotations.push({
    id: 'ann-entree',
    type: 'NIVEAU',
    label: `Zone d’observation entrée (${sim.directionSimulee === 'ACHETER' ? 'scénario haussier' : 'scénario baissier'})`,
    prix: entry,
    couleur: CHART_COLORS.entree,
    sourceAgent: 'A2',
    explication: `Dernier prix validé par A1/A2 (${entry}). Point de référence conditionnel de la simulation A5.`,
    etapeId: 'step-1',
  });

  annotations.push({
    id: 'ann-stop',
    type: 'NIVEAU',
    label: 'Seuil d’invalidation (Stop)',
    prix: stop,
    couleur: CHART_COLORS.stop,
    sourceAgent: 'A5',
    explication: `Seuil d’invalidation calibré à 1,5 × ATR(14) par A2/A5 (${stop}). Franchissement = invalidation immédiate.`,
    etapeId: 'step-2',
  });

  annotations.push({
    id: 'ann-objectif',
    type: 'NIVEAU',
    label: 'Objectif conditionnel',
    prix: target,
    couleur: CHART_COLORS.objectif,
    sourceAgent: 'A5',
    explication: `Cible conditionnelle à ratio R:R ${rapport.ratioRR}x testée sur ${sim.scenariosCount.toLocaleString(
      'fr-FR'
    )} scénarios (${sim.probabiliteObjectifAvantStopPct} % d’atteinte avant stop).`,
    etapeId: 'step-3',
  });

  // 2. Zones Support / Résistance (A2)
  if (afficherZones && a2) {
    const sup = Number(a2.metriques.support1);
    const res = Number(a2.metriques.resistance1);
    const atr = Number(a2.metriques.atr14) || entry * 0.004;
    if (Number.isFinite(sup) && sup > 0) {
      annotations.push({
        id: 'ann-zone-support',
        type: 'ZONE',
        label: 'Zone de support (A2)',
        prix: sup,
        prixBas: Number((sup - atr * 0.25).toFixed(5)),
        prixHaut: Number((sup + atr * 0.25).toFixed(5)),
        couleur: CHART_COLORS.objectif,
        sourceAgent: 'A2',
        explication: `Support identifié sur les 30 dernières bougies et point pivot (${sup}).`,
      });
    }
    if (Number.isFinite(res) && res > 0) {
      annotations.push({
        id: 'ann-zone-resistance',
        type: 'ZONE',
        label: 'Zone de résistance (A2)',
        prix: res,
        prixBas: Number((res - atr * 0.25).toFixed(5)),
        prixHaut: Number((res + atr * 0.25).toFixed(5)),
        couleur: CHART_COLORS.avertissement,
        sourceAgent: 'A2',
        explication: `Résistance technique récente calculée par A2 (${res}).`,
      });
    }
  }

  // 3. Flèche / Pastille de condition (A2)
  const lastBarTime = rapport.donnees.bars[rapport.donnees.bars.length - 1]?.timestamp;
  if (lastBarTime) {
    annotations.push({
      id: 'ann-condition-regime',
      type: 'CONDITION',
      label: `Condition A2 · ${a2?.metriques.regimeMarche || 'MARCHÉ'}`,
      prix: entry,
      timestamp: lastBarTime,
      couleur: CHART_COLORS.entree,
      sourceAgent: 'A2',
      explication: `Régime ${a2?.metriques.regimeMarche || 'N/A'}, RSI(14)=${a2?.metriques.rsi14 || 'N/A'}. Conditionnel au maintien au-dessus de ${stop}.`,
      etapeId: 'step-1',
    });
  }

  // 4. Événements Macro / Sentiment (A3 / A4)
  if (afficherEvenements && lastBarTime) {
    if (a3 && Number(a3.metriques.evenementsForts24h) > 0) {
      annotations.push({
        id: 'ann-macro-alerte',
        type: 'EVENEMENT',
        label: `Événement macro FORT (${a3.metriques.evenementsForts24h})`,
        prix: entry,
        timestamp: lastBarTime,
        couleur: CHART_COLORS.avertissement,
        sourceAgent: 'A3',
        explication: a3.explications[0] || 'Événement macroéconomique majeur dans les 24 h.',
      });
    }
    if (a4 && Number(a4.metriques.articlesAnalyses) > 0) {
      annotations.push({
        id: 'ann-sentiment',
        type: 'PASTILLE',
        label: `Sentiment A4 (${a4.verdict})`,
        prix: entry,
        timestamp: lastBarTime,
        couleur: CHART_COLORS.avertissement,
        sourceAgent: 'A4',
        explication: a4.explications[0] || 'Score de sentiment pondéré.',
      });
    }
  }

  // 5. Lignes de scénarios en tirets (A5) étiquetées « simulation »
  if (afficherScenariosSimulation && sim.samplePaths.length > 0) {
    const representativeIndices = [0, Math.floor(sim.samplePaths.length / 2), sim.samplePaths.length - 1];
    representativeIndices.forEach((pIdx, idx) => {
      const path = sim.samplePaths[pIdx];
      if (!path || path.length < 2) return;
      annotations.push({
        id: `ann-sim-${idx + 1}`,
        type: 'SCENARIO_TIRET',
        label: `simulation · Trajectoire ${idx + 1} (A5)`,
        prix: path[path.length - 1],
        couleur: CHART_COLORS.scenario,
        sourceAgent: 'A5',
        estSimulation: true,
        explication: `Trajectoire Monte Carlo (${sim.modele}, seed ${sim.seed}) — projection purement statistique (« simulation »).`,
        pointsSimulation: path.map((p, stepIndex) => ({ stepIndex, prix: p })),
      });
    });
  }

  // Étapes numérotées « Que faire sur ce graphique » (formulations strictement conditionnelles, avec condition d'invalidation obligatoire)
  etapes.push(
    {
      id: 'step-1',
      numero: 1,
      actionCondition: isLong
        ? `Observer le maintien du prix près du niveau de référence (${entry}) si le contexte A2 reste positif`
        : `Observer la réaction sous le niveau de référence (${entry}) si le contexte A2 reste négatif`,
      niveau: entry,
      sourceAgent: 'A2',
      raison: `Score technique A2 = ${a2?.score ?? 0} (${a2?.verdict ?? 'NEUTRE'}), confiance ${(
        (a2?.confiance ?? 0.5) * 100
      ).toFixed(0)} %.`,
      conditionInvalidation: `Invalide si le prix franchit le seuil ${stop} avant déclenchement.`,
      annotationId: 'ann-entree',
      statut: 'A_VENIR',
    },
    {
      id: 'step-2',
      numero: 2,
      actionCondition: `Surveiller le seuil d’invalidation strict fixé à ${stop}`,
      niveau: stop,
      sourceAgent: 'A5',
      raison: `Calibrage A6 limitant la perte maximale à ${rapport.risque.risqueEffectifPct} % du capital (${rapport.risque.risqueMontant}).`,
      conditionInvalidation: `Tout franchissement de ${stop} fait passer le scénario à « invalidé ».`,
      annotationId: 'ann-stop',
      statut: 'A_VENIR',
    },
    {
      id: 'step-3',
      numero: 3,
      actionCondition: `Suivre la zone d’objectif conditionnel à ${target} (R:R ${rapport.ratioRR}x)`,
      niveau: target,
      sourceAgent: 'A5',
      raison: `Espérance nette simulée A5 : ${sim.esperanceNettePct >= 0 ? '+' : ''}${sim.esperanceNettePct} % après coûts (DSR ${sim.deflatedSharpe}).`,
      conditionInvalidation: `Invalidé si le seuil ${stop} est touché avant ${target}.`,
      annotationId: 'ann-objectif',
      statut: 'A_VENIR',
    }
  );

  if (a3 && Number(a3.metriques.evenementsForts24h) > 0) {
    etapes.push({
      id: 'step-4',
      numero: 4,
      actionCondition: `Vérifier la volatilité autour des annonces macro FORT (${a3.metriques.evenementsForts24h} sous 24 h)`,
      niveau: entry,
      sourceAgent: 'A3',
      raison: a3.explications[0] || 'Risque d’élargissement du spread pendant les annonces macro.',
      conditionInvalidation: `Réévaluation obligatoire si le spread dépasse le seuil simulé ou si ${stop} est franchi.`,
      annotationId: 'ann-macro-alerte',
      statut: 'A_VENIR',
    });
  }

  const horodatageUTC = new Date().toISOString();
  const payload = JSON.stringify({ actif, uniteTemps, mode, annotations, etapes });
  const hashCommande = hashRapide(payload);

  const explicationAssistant =
    overrides.explicationAssistant ||
    `Graphique configuré sur ${actif} (${uniteTemps}, mode ${mode}). Sous réserve du maintien au-dessus du seuil d’invalidation ${stop} (A5), les niveaux d’observation ${entry} (A2) et d’objectif conditionnel ${target} (A5) sont tracés avec ${
      afficherScenariosSimulation ? 'la bande « simulation » Monte Carlo' : 'les zones techniques sans simulation'
    }. Ceci ne constitue pas un ordre ni un conseil financier.`;

  return {
    id: `CMD-${Date.now().toString(36).toUpperCase()}`,
    horodatageUTC,
    actif,
    uniteTemps,
    mode,
    dateFigeeUTC: overrides.dateFigeeUTC,
    afficherScenariosSimulation,
    afficherZones,
    afficherEvenements,
    annotations,
    etapes,
    hashDonnees: rapport.donnees.qualite.hashDonnees,
    hashCommande,
    explicationAssistant,
  };
}

/**
 * Interpréteur déterministe d'une demande conversationnelle en CommandeGraphique validée.
 * RÈGLE : Il ne fait que choisir des paramètres et filtrer des couches ; il n'invente JAMAIS un prix.
 */
export function interpreterDemandeConversation(
  demande: string,
  rapport: RapportFinal,
  precedente?: CommandeGraphique | null
): {
  commande: CommandeGraphique | null;
  rejets: string[];
  reponseTexte: string;
  changementActifOuTf: boolean;
} {
  const texte = demande.trim();
  const lower = texte.toLowerCase();

  if (texte.length < 2) {
    return {
      commande: null,
      rejets: ['Demande vide ou trop courte.'],
      reponseTexte: 'Veuillez préciser votre demande (ex. : « affiche les scénarios A5 en 4h » ou « passe en mode figé »).',
      changementActifOuTf: false,
    };
  }

  // Détection explicite d'une tentative d'ordre direct interdit (garde-fou B5/B6)
  if (/(passe|envoie|exécute|ouvre)\s+(un\s+)?ordre\s+(d'achat|de vente|réel|direct)/i.test(lower)) {
    return {
      commande: null,
      rejets: ['Refusé : le système est strictement en mode PAPER et ne formule que des scénarios conditionnels sans ordre direct.'],
      reponseTexte:
        'Aucun ordre direct ne peut être exécuté (mode PAPER uniquement). Je peux uniquement afficher les niveaux conditionnels et les seuils d’invalidation validés par A2–A5.',
      changementActifOuTf: false,
    };
  }

  // Détection d'un test de rejet d'annotation sans source d'agent
  if (lower.includes('sans source') || lower.includes('invente un prix')) {
    const tentativeInvalide: Partial<CommandeGraphique> = {
      actif: precedente?.actif || rapport.parametres.actif,
      uniteTemps: precedente?.uniteTemps || rapport.parametres.intervalle,
      mode: precedente?.mode || 'LIVE',
      annotations: [
        {
          id: 'ann-rejet-test',
          type: 'NIVEAU',
          label: 'Niveau non sourcé',
          prix: rapport.prixEntree,
          couleur: CHART_COLORS.avertissement,
          sourceAgent: '' as SourceAgentRef,
          explication: 'Annotation sans référence agent.',
        },
      ],
      etapes: [],
    };
    const verif = validerCommandeGraphique(tentativeInvalide);
    return {
      commande: null,
      rejets: verif.rejets,
      reponseTexte:
        'Commande rejetée par le validateur : aucune annotation sans référence d’agent (A2, A3, A4 ou A5) ni prix inventé n’est autorisé sur le graphique.',
      changementActifOuTf: false,
    };
  }

  // Extraction des paramètres uniquement (jamais de prix inventé)
  let actif = precedente?.actif || rapport.parametres.actif;
  for (const preset of PRESET_ASSETS) {
    const symLow = preset.symbol.toLowerCase();
    const shortName = symLow.replace('=x', '').replace('-usd', '').replace('^', '');
    if (lower.includes(symLow) || lower.includes(shortName)) {
      actif = preset.symbol;
      break;
    }
  }

  let uniteTemps: '1h' | '4h' | '1d' = precedente?.uniteTemps || rapport.parametres.intervalle;
  if (/\b1h\b|1 heure|horaire/.test(lower)) uniteTemps = '1h';
  else if (/\b4h\b|4 heures/.test(lower)) uniteTemps = '4h';
  else if (/\b1d\b|\b1j\b|journalier|daily/.test(lower)) uniteTemps = '1d';

  let mode: ModeGraphique = precedente?.mode || 'LIVE';
  let dateFigeeUTC = precedente?.dateFigeeUTC;
  if (/fig[ée]|gel[ée]|freeze|snapshot/.test(lower)) {
    mode = 'FIGE';
    dateFigeeUTC = rapport.parametres.decisionTimestamp;
  } else if (/diff[ée]r[ée]|retard/.test(lower)) {
    mode = 'DIFFERE';
  } else if (/\blive\b|temps r[ée]el|direct/.test(lower)) {
    mode = 'LIVE';
    dateFigeeUTC = undefined;
  }

  let afficherScenariosSimulation = precedente?.afficherScenariosSimulation ?? true;
  if (/(cache|masque|enl[èe]ve|sans).*(sc[ée]nario|simulation)/.test(lower)) {
    afficherScenariosSimulation = false;
  } else if (/(affiche|montre|ajoute|avec).*(sc[ée]nario|simulation)/.test(lower)) {
    afficherScenariosSimulation = true;
  }

  let afficherZones = precedente?.afficherZones ?? true;
  if (/(cache|masque|enl[èe]ve|sans).*(zone|support|r[ée]sistance)/.test(lower)) {
    afficherZones = false;
  } else if (/(affiche|montre|ajoute|avec).*(zone|support|r[ée]sistance)/.test(lower)) {
    afficherZones = true;
  }

  let afficherEvenements = precedente?.afficherEvenements ?? true;
  if (/(cache|masque|enl[èe]ve|sans).*([ée]v[ée]nement|macro|sentiment)/.test(lower)) {
    afficherEvenements = false;
  } else if (/(affiche|montre|ajoute|avec).*([ée]v[ée]nement|macro|sentiment)/.test(lower)) {
    afficherEvenements = true;
  }

  const changementActifOuTf =
    actif !== (precedente?.actif || rapport.parametres.actif) ||
    uniteTemps !== (precedente?.uniteTemps || rapport.parametres.intervalle);

  const commande = construireCommandeDepuisRapport(rapport, {
    actif,
    uniteTemps,
    mode,
    dateFigeeUTC,
    afficherScenariosSimulation,
    afficherZones,
    afficherEvenements,
  });

  const verif = validerCommandeGraphique(commande);
  if (!verif.valide) {
    return {
      commande: null,
      rejets: verif.rejets,
      reponseTexte: `La commande n’a pas pu être appliquée : ${verif.rejets.join(' ')}`,
      changementActifOuTf: false,
    };
  }

  return {
    commande: {
      ...commande,
      annotations: verif.annotationsValides,
      etapes: verif.etapesValides,
    },
    rejets: verif.rejets,
    reponseTexte: commande.explicationAssistant,
    changementActifOuTf,
  };
}

/**
 * Met à jour automatiquement le statut des étapes (« à venir », « atteint », « invalidé »)
 * en fonction du prix courant et des seuils stop/entrée/objectif.
 */
export function evaluerStatutsEtapes(
  etapes: EtapePlanGraphique[],
  prixActuel: number,
  stopLoss: number,
  objectif: number,
  direction: 'ACHETER' | 'VENDRE'
): EtapePlanGraphique[] {
  const isLong = direction === 'ACHETER';
  const stopFranchi = isLong ? prixActuel <= stopLoss : prixActuel >= stopLoss;
  const objectifAtteint = isLong ? prixActuel >= objectif : prixActuel <= objectif;

  return etapes.map((e): EtapePlanGraphique => {
    if (stopFranchi) {
      return { ...e, statut: 'INVALIDE' };
    }
    if (e.id === 'step-3' && objectifAtteint) {
      return { ...e, statut: 'ATTEINT' };
    }
    if (e.id === 'step-1') {
      const distPct = Math.abs(prixActuel - e.niveau) / Math.max(1e-9, e.niveau);
      if (distPct < 0.0015 || objectifAtteint) {
        return { ...e, statut: 'ATTEINT' };
      }
    }
    return { ...e, statut: e.statut === 'INVALIDE' ? 'INVALIDE' : 'A_VENIR' };
  });
}

/**
 * Détermine si le flux doit basculer automatiquement en mode DIFFÉRÉ (> 60 s de retard).
 */
export function calculerModeDonneesAvecRetard(
  modeDemande: ModeGraphique,
  lagSeconds: number
): ModeGraphique {
  if (modeDemande === 'FIGE') return 'FIGE';
  if (lagSeconds > STALE_DATA_THRESHOLD_SECONDS) return 'DIFFERE';
  return 'LIVE';
}
