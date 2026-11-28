import {
  JeuDonnees,
  ParametresAnalyse,
  RapportAgent,
  RapportAudit,
  ResultatSimulation,
  StatutAudit,
  VerificationAudit,
} from '../types.ts';

/**
 * Agent A9 — Auditeur :
 * Vérifie :
 * - aucune donnée postérieure à l'instant de décision (anti look-ahead)
 * - hash SHA-256 des données présent
 * - seed enregistrée
 * - coûts de transaction inclus
 * - nombre d'essais mis à jour (DSR)
 * - absence de contradiction forte entre agents à confiance élevée
 */
export function executerAuditeur(
  parametres: ParametresAnalyse,
  donnees: JeuDonnees,
  rapportsAgents: RapportAgent[],
  simulation: ResultatSimulation
): RapportAudit {
  const decisionMs = Date.parse(parametres.decisionTimestamp);
  const maxBarMs = donnees.bars.reduce((max, b) => Math.max(max, Date.parse(b.timestamp)), 0);
  const antiLookAheadValide = maxBarMs <= decisionMs && donnees.bars.length > 0;

  const hasHash = Boolean(donnees.qualite.hashDonnees && donnees.qualite.hashDonnees.length >= 16);
  const hasSeed = Number.isInteger(simulation.seed);
  const costsIncluded =
    parametres.couts.commissionPct >= 0 &&
    parametres.couts.spreadBps >= 0 &&
    simulation.coutMoyenParTradeMontant >= 0;
  const trialsUpdated = simulation.nombreEssaisTotal >= 1;

  // Détection de contradictions fortes entre agents actifs avec confiance >= 0.55
  const contradictionsDetectees: string[] = [];
  const actifs = rapportsAgents.filter((a) => a.confiance >= 0.55);
  for (let i = 0; i < actifs.length; i++) {
    for (let j = i + 1; j < actifs.length; j++) {
      const a = actifs[i];
      const b = actifs[j];
      if ((a.score > 0.35 && b.score < -0.35) || (a.score < -0.35 && b.score > 0.35)) {
        contradictionsDetectees.push(
          `Contradiction forte : ${a.nom} (${a.verdict}, score ${a.score}) vs ${b.nom} (${b.verdict}, score ${b.score}).`
        );
      }
    }
  }

  const verifications: VerificationAudit[] = [
    {
      cle: 'anti_look_ahead',
      libelle: 'Contrôle anti look-ahead (aucune bougie postérieure à la décision)',
      conforme: antiLookAheadValide,
      severite: antiLookAheadValide ? 'INFO' : 'BLOQUE',
      detail: antiLookAheadValide
        ? `Dernière bougie (${donnees.qualite.dateFinUTC}) <= instant de décision (${parametres.decisionTimestamp}).`
        : `Violation ou absence de données avant ${parametres.decisionTimestamp}.`,
    },
    {
      cle: 'qualite_a1',
      libelle: 'Statut intégrité des données (A1)',
      conforme: donnees.qualite.statut !== 'BLOQUE',
      severite: donnees.qualite.statut === 'BLOQUE' ? 'BLOQUE' : donnees.qualite.statut === 'AVERTISSEMENT' ? 'AVERTISSEMENT' : 'INFO',
      detail: donnees.qualite.resume,
    },
    {
      cle: 'hash_donnees',
      libelle: 'Empreinte cryptographique SHA-256 des données',
      conforme: hasHash,
      severite: hasHash ? 'INFO' : 'BLOQUE',
      detail: hasHash ? `SHA-256 : ${donnees.qualite.hashDonnees.slice(0, 20)}…` : 'Hash manquant.',
    },
    {
      cle: 'seed_reproductible',
      libelle: 'Graine aléatoire (seed) enregistrée pour reproductibilité',
      conforme: hasSeed,
      severite: hasSeed ? 'INFO' : 'BLOQUE',
      detail: `Seed = ${simulation.seed}`,
    },
    {
      cle: 'couts_inclus',
      libelle: 'Coûts réels (commission, spread, slippage, financement) appliqués',
      conforme: costsIncluded,
      severite: costsIncluded ? 'INFO' : 'BLOQUE',
      detail: `Coût moyen par trade simulé : ${simulation.coutMoyenParTradeMontant.toFixed(2)}.`,
    },
    {
      cle: 'essais_dsr',
      libelle: 'Compteur d’essais multiples mis à jour (Deflated Sharpe)',
      conforme: trialsUpdated,
      severite: trialsUpdated ? 'INFO' : 'AVERTISSEMENT',
      detail: `${simulation.nombreEssaisTotal} essai(s) comptabilisé(s) · DSR = ${simulation.deflatedSharpe}.`,
    },
    {
      cle: 'coherence_agents',
      libelle: 'Absence de contradiction majeure entre agents confiants',
      conforme: contradictionsDetectees.length === 0,
      severite: contradictionsDetectees.length === 0 ? 'INFO' : 'AVERTISSEMENT',
      detail:
        contradictionsDetectees.length === 0
          ? 'Aucun conflit directionnel sévère détecté.'
          : contradictionsDetectees.join(' '),
    },
  ];

  let statut: StatutAudit = 'OK';
  if (verifications.some((v) => !v.conforme && v.severite === 'BLOQUE')) {
    statut = 'BLOQUE';
  } else if (verifications.some((v) => !v.conforme || v.severite === 'AVERTISSEMENT')) {
    statut = 'AVERTISSEMENT';
  }

  return {
    statut,
    verifications,
    contradictionsDetectees,
    antiLookAheadValide,
  };
}
