/**
 * Contrats de données pour la fonctionnalité « graphique live piloté par la conversation ».
 */

export type ModeGraphique = 'LIVE' | 'DIFFERE' | 'FIGE';
export type SourceAgentRef = 'A2' | 'A3' | 'A4' | 'A5';
export type TypeAnnotation =
  | 'NIVEAU'
  | 'ZONE'
  | 'FLECHE'
  | 'PASTILLE'
  | 'SCENARIO_TIRET'
  | 'EVENEMENT'
  | 'CONDITION';

export type StatutEtape = 'A_VENIR' | 'ATTEINT' | 'INVALIDE';

export const CHART_COLORS = {
  entree: '#2962ff',
  stop: '#ef5350',
  objectif: '#26a69a',
  scenario: '#787b86',
  avertissement: '#f0b90b',
} as const;

export const RECONNECT_BACKOFF_MS = [1000, 2000, 5000, 10000] as const;
export const STALE_DATA_THRESHOLD_SECONDS = 60;

export interface AnnotationGraphique {
  id: string;
  type: TypeAnnotation;
  label: string;
  prix?: number;
  prixHaut?: number;
  prixBas?: number;
  timestamp?: string;
  couleur: string;
  sourceAgent: SourceAgentRef;
  explication: string;
  etapeId?: string;
  estSimulation?: boolean;
  /** Trajectoire optionnelle pour les lignes de scénarios en tirets (#787b86) */
  pointsSimulation?: Array<{ stepIndex: number; prix: number }>;
}

export interface EtapePlanGraphique {
  id: string;
  numero: number;
  actionCondition: string;
  niveau: number;
  sourceAgent: SourceAgentRef;
  raison: string;
  conditionInvalidation: string;
  annotationId: string;
  statut: StatutEtape;
}

export interface CommandeGraphique {
  id: string;
  horodatageUTC: string;
  actif: string;
  uniteTemps: '1h' | '4h' | '1d';
  mode: ModeGraphique;
  dateFigeeUTC?: string;
  afficherScenariosSimulation: boolean;
  afficherZones: boolean;
  afficherEvenements: boolean;
  annotations: AnnotationGraphique[];
  etapes: EtapePlanGraphique[];
  hashDonnees: string;
  hashCommande: string;
  explicationAssistant: string;
}

export interface ChatMessageGraphique {
  id: string;
  role: 'user' | 'assistant' | 'system';
  texte: string;
  horodatageUTC: string;
  commande?: CommandeGraphique;
  rejets?: string[];
}

export type WsIncomingMessage =
  | { type: 'abonnement'; actif: string; uniteTemps: '1h' | '4h' | '1d'; mode: ModeGraphique; dateFigeeUTC?: string }
  | { type: 'desabonnement'; actif: string }
  | { type: 'commande'; commande: CommandeGraphique }
  | { type: 'simuler_retard'; secondes: number }
  | { type: 'simuler_tick_prix'; prix: number };

export type WsOutgoingMessage =
  | {
      type: 'init_historique';
      actif: string;
      uniteTemps: '1h' | '4h' | '1d';
      modeDonnees: ModeGraphique;
      lagSeconds: number;
      serverTimestampUTC: string;
      dataTimestampUTC: string;
      bars: Array<{ time: number; open: number; high: number; low: number; close: number; volume: number }>;
    }
  | {
      type: 'bougie';
      actif: string;
      uniteTemps: '1h' | '4h' | '1d';
      bar: { time: number; open: number; high: number; low: number; close: number; volume: number };
      lagSeconds: number;
      modeDonnees: ModeGraphique;
      dataTimestampUTC: string;
    }
  | {
      type: 'prix';
      actif: string;
      prix: number;
      lagSeconds: number;
      modeDonnees: ModeGraphique;
      dataTimestampUTC: string;
    }
  | {
      type: 'statut_etape';
      etapeId: string;
      statut: StatutEtape;
      raison: string;
    }
  | {
      type: 'commande_appliquee';
      commandeId: string;
      hashCommande: string;
      horodatageUTC: string;
    }
  | {
      type: 'erreur';
      code: string;
      message: string;
    };
