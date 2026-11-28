/**
 * Contrats de données stricts pour le système multi-agents A0–A10.
 * Aucun agent ne modifie la sortie d'un autre agent.
 */

export type Langue = 'fr' | 'en';
export type Horizon = 'INTRADAY' | 'SWING' | 'POSITION';
export type StyleTrading = 'TENDANCE' | 'RETOUR_MOYENNE' | 'CASSURE' | 'MIXTE';
export type SourceAnalyse = 'TECHNIQUE' | 'MACRO' | 'SENTIMENT';
export type ModeleSimulation = 'BLOCK_BOOTSTRAP' | 'GBM' | 'GARCH';
export type VerdictAgent = 'HAUSSIER' | 'BAISSIER' | 'NEUTRE';
export type DecisionFinale = 'ACHETER' | 'VENDRE' | 'ATTENDRE';
export type StatutAudit = 'OK' | 'AVERTISSEMENT' | 'BLOQUE';
export type RegimeVolatilite = 'FAIBLE' | 'NORMALE' | 'FORTE';
export type RegimeMarche = 'TENDANCE' | 'RANGE' | 'TRANSITION';

export interface CoutsTransaction {
  commissionPct: number;        // % par ordre (appliqué à l'entrée et à la sortie)
  spreadBps: number;            // spread en points de base (1 bps = 0.01%)
  slippageMaxBps: number;       // glissement aléatoire max en points de base
  financementJournalierPct: number; // coût de financement quotidien (%)
}

export interface ParametresAnalyse {
  actif: string;
  intervalle: '1h' | '4h' | '1d';
  horizon: Horizon;
  horizonBarres: number;
  capital: number;
  risqueParTradePct: number;       // 0.1 .. 5.0
  perteJournaliereMaxPct: number;  // défaut 3.0
  style: StyleTrading;
  interditLevier: boolean;
  interditVenteDecouvert: boolean;
  nombreScenarios: number;         // 1000 .. 1000000 (défaut 100000)
  seed: number;                    // défaut 42
  seuilConfiancePct: number;       // défaut 60.0
  sourcesActives: SourceAnalyse[];
  fuseauHoraire: string;           // défaut "Africa/Casablanca"
  decisionTimestamp: string;       // ISO UTC : instant exact de décision (anti look-ahead)
  modeleSimulation: ModeleSimulation;
  couts: CoutsTransaction;
  minRiskReward: number;           // défaut 1.5
  benchmarkActif: string;          // défaut "^GSPC"
  utiliserDonneesSynthetiques: boolean;
  macroCsvCustom?: string;
  sentimentCsvCustom?: string;
  // Champs complémentaires du Registre Pro (10 catégories)
  modeNiveaux?: 'AUTO_ATR' | 'MANUEL';
  entreeManuelle?: number;
  stopManuel?: number;
  objectifManuel?: number;
  dureeMaxCalculSec?: number;
  partTrainPct?: number;
  partValidationPct?: number;
  partTestPct?: number;
  verrouTestFinal?: boolean;
  modeExecution?: 'PAPER';
  vetoRisqueActif?: boolean;
  auditObligatoire?: boolean;
  coutsInclusObligatoire?: boolean;
  auteurProfil?: string;
  journalisationAuto?: boolean;
  profilId?: string;
  profilNom?: string;
  profilVersion?: number;
}

export interface OHLCVBar {
  timestamp: string; // ISO UTC
  displayTime: string; // Africa/Casablanca
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface AnomalieQualite {
  type: 'DOUBLON' | 'TROU' | 'PRIX_INVALIDE' | 'SAUT_20_PCT' | 'LOOK_AHEAD_TRONQUE';
  timestamp: string;
  detail: string;
}

export interface RapportQualite {
  statut: StatutAudit;
  source: string;
  actif: string;
  intervalle: string;
  totalBarresBrutes: number;
  totalBarresRetenues: number;
  barresTronqueesFutur: number;
  doublonsDetectes: number;
  trousAnormaux: number;
  prixNegatifsOuNuls: number;
  variationsSuperieures20Pct: number;
  fuseauStockage: 'UTC';
  fuseauAffichage: string;
  hashDonnees: string;
  dateDebutUTC: string;
  dateFinUTC: string;
  anomalies: AnomalieQualite[];
  resume: string;
}

export interface JeuDonnees {
  actif: string;
  intervalle: string;
  decisionTimestamp: string;
  bars: OHLCVBar[];
  benchmarkBars: OHLCVBar[];
  qualite: RapportQualite;
}

export interface RapportAgent {
  id: 'A1' | 'A2' | 'A3' | 'A4';
  nom: string;
  verdict: VerdictAgent;
  score: number;       // [-1, +1]
  confiance: number;   // [0, 1]
  explications: string[];
  hypotheses: string[];
  limites: string[];
  metriques: Record<string, string | number>;
  dureeMs: number;
  statut: 'OK' | 'DEGRADE' | 'ERREUR';
}

export interface HistogramBin {
  binStartPct: number;
  binEndPct: number;
  count: number;
  isLoss: boolean;
}

export interface WalkForwardWindow {
  fenetre: number;
  trainRendementPct: number;
  valRendementPct: number;
  testRendementPct: number;
  sharpeTest: number;
}

export interface ScenarioBranch {
  branche: 'HAUSSIER' | 'NEUTRE' | 'BAISSIER';
  probabilitePct: number;
  ciblePrix: number;
  rendementMedianPct: number;
  conditionInvalidation: string;
  sourceAgent: 'A5';
}

export interface PercentileBandStep {
  stepIndex: number;
  p5: number;
  p25: number;
  p50: number;
  p75: number;
  p95: number;
}

export interface ResultatSimulation {
  scenariosCount: number;
  horizonBarres: number;
  computeTimeMs: number;
  seed: number;
  modele: ModeleSimulation;
  directionSimulee: 'ACHETER' | 'VENDRE';
  prixEntree: number;
  stopLoss: number;
  objectif: number;
  percentilesPct: {
    p5: number;
    p25: number;
    p50: number;
    p75: number;
    p95: number;
  };
  esperanceNetteMontant: number;
  esperanceNettePct: number;
  probabilitePertePct: number;
  probabiliteObjectifAvantStopPct: number;
  probabiliteStopAvantObjectifPct: number;
  probabiliteFinHorizonPct: number;
  ratioGainPerteMoyen: number;
  drawdownMaxMedianPct: number;
  drawdownMaxMoyenPct: number;
  drawdownMaxP95Pct: number;
  dureeMedianeBarres: number;
  sharpeBrut: number;
  deflatedSharpe: number;
  nombreEssaisTotal: number;
  coutMoyenParTradeMontant: number;
  benchmarkBuyHoldPct: number;
  walkForward: WalkForwardWindow[];
  histogramme: HistogramBin[];
  arbreScenarios: ScenarioBranch[];
  percentileBands: PercentileBandStep[];
  samplePaths: number[][]; // Faisceau de 100 trajectoires représentatives pour visualisation
}

export interface RapportRisque {
  veto: boolean;
  motifsVeto: string[];
  avertissements: string[];
  taillePositionUnites: number;
  valeurPosition: number;
  levierUtilise: number;
  risqueMontant: number;
  risqueEffectifPct: number;
  ratioRR: number;
  perteJournaliereActuellePct: number;
  contraintesRespectees: {
    pasDeLevier: boolean;
    pasDeVenteDecouvert: boolean;
    ratioRRMin: boolean;
    plafondPerteJournaliere: boolean;
  };
}

export type NiveauCertitude = 'ELEVEE' | 'MOYENNE' | 'FAIBLE' | 'INSUFFISANTE';

export interface QuestionProItem {
  id: string;
  theme: string;
  question: string;
  reponse: string;
  fondee: boolean;
  source: string;
  certitude: NiveauCertitude;
}

export interface RapportQuestionsPro {
  totalQuestions: number;
  questionsFondees: number;
  tauxCompletudePct: number;
  questions: QuestionProItem[];
}

export interface VerificationAudit {
  cle: string;
  libelle: string;
  conforme: boolean;
  severite: 'INFO' | 'AVERTISSEMENT' | 'BLOQUE';
  detail: string;
}

export interface RapportAudit {
  statut: StatutAudit;
  verifications: VerificationAudit[];
  contradictionsDetectees: string[];
  antiLookAheadValide: boolean;
}

export interface EtapeTrace {
  agent: string;
  libelle: string;
  statut: 'OK' | 'AVERTISSEMENT' | 'ERREUR' | 'BLOQUE';
  dureeMs: number;
  detail: string;
}

export interface RapportFinal {
  id: string;
  dateGenerationUTC: string;
  parametres: ParametresAnalyse;
  profilId?: string;
  profilNom?: string;
  profilVersion?: number;
  decision: DecisionFinale;
  motifDecision: string;
  regleDeclenchee: 'AUDIT_BLOQUE' | 'VETO_RISQUE' | 'CONFIANCE_INSUFFISANTE' | 'CONDITIONS_FAVORABLES' | 'DEFAUT_ATTENDRE';
  prixEntree: number;
  stopLoss: number;
  objectif: number;
  taillePositionUnites: number;
  valeurPosition: number;
  ratioRR: number;
  confianceGlobalePct: number;
  calculConfianceDetail: string;
  scenarioCentral: ScenarioBranch;
  pireScenarioP5: { rendementPct: number; perteMontant: number };
  versionDonnees: string;
  argumentsPour: string[];
  argumentsContre: string[];
  conditionsInvalidation: string[];
  limites: string[];
  avertissementNonConseil: string;
  modeTrading: 'PAPER';
  donnees: JeuDonnees;
  rapportsAgents: RapportAgent[];
  simulation: ResultatSimulation;
  risque: RapportRisque;
  questionsPro: RapportQuestionsPro;
  audit: RapportAudit;
  trace: EtapeTrace[];
  markdown: string;
}

export interface JournalDecision {
  id: string;
  dateUTC: string;
  actif: string;
  intervalle: string;
  horizon: Horizon;
  decision: DecisionFinale;
  prixEntree: number;
  stopLoss: number;
  objectif: number;
  taillePositionUnites: number;
  capital: number;
  confiancePct: number;
  esperancePrevuePct: number;
  deflatedSharpe: number;
  hashDonnees: string;
  seed: number;
  profilId?: string;
  profilNom?: string;
  profilVersion?: number;
  parametresSnapshot?: ParametresAnalyse;
  statutCloture: 'OUVERTE' | 'CLOTUREE';
  dateClotureUTC?: string;
  prixSortieReel?: number;
  resultatReelMontant?: number;
  resultatReelPct?: number;
  ecartPrevisionPct?: number;
  notes?: string;
}

export interface CalibrationPoint {
  tranche: string;
  confianceMoyennePct: number;
  tauxReussiteReelPct: number;
  nombreDecisions: number;
}

export interface JournalState {
  totalTrials: number;
  decisions: JournalDecision[];
  perteJournalierePct: number;
  tripleLockStatus: {
    mode: 'PAPER';
    envLiveEnabled: boolean;
    uiConfirmed: boolean;
    licenseFilePresent: boolean;
  };
}

export type NiveauParametre = 'SIMPLE' | 'EXPERT';
export type TypeParametre =
  | 'string'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'select'
  | 'multiselect'
  | 'datetime'
  | 'csv';

export interface CategorieParametre {
  id: number; // 1..10
  niveau: NiveauParametre;
  titreKey: string;
  descriptionKey: string;
}

export interface ParametreMeta {
  id: string;
  categorieId: number;
  type: TypeParametre;
  unite: string;
  plage: { min?: number; max?: number; options?: string[] };
  pas: number | null;
  defaut: unknown;
  labelKey: string;
  aideKey: string;
  explicationKey: string;
  exemple: string;
  niveau: NiveauParametre;
  impactKey: string;
  dependances: string[];
  gardeFou: boolean;
  gardeFouMessageKey: string;
}

export interface ChangementParametre {
  parametreId: string;
  ancienneValeur: unknown;
  nouvelleValeur: unknown;
}

export interface VersionProfil {
  version: number;
  dateUTC: string;
  auteur: string;
  resume: string;
  changements: ChangementParametre[];
  snapshot: ParametresAnalyse;
}

export interface ProfilParametres {
  id: string;
  nom: string;
  description: string;
  statut: 'ACTIF' | 'ARCHIVE';
  creeLeUTC: string;
  modifieLeUTC: string;
  versionCourante: number;
  parametres: ParametresAnalyse;
  historiqueVersions: VersionProfil[];
}

export interface ImpactPreviewResult {
  calculDureeMs: number;
  tempsCalculEstimeMs: number;
  tempsCalculEstimeSec: number;
  risqueMaxTradeMontant: number;
  risqueMaxTradePct: number;
  risqueMaxJourMontant: number;
  risqueMaxJourPct: number;
  pertesAvantPause: number;
  coutAllerRetourEstimePct: number;
  avertissementsOrange: string[];
  avertissementsRouge: string[];
  blocageAnalyse: boolean;
}

export interface ComparisonMetricsRow {
  label: string;
  profilId: string;
  profilNom: string;
  version: number;
  decision: DecisionFinale;
  confiancePct: number;
  esperanceNettePct: number;
  probabilitePertePct: number;
  drawdownMaxP95Pct: number;
  ratioRR: number;
}

export interface ComparisonResult {
  gauche: ComparisonMetricsRow;
  droite: ComparisonMetricsRow;
  differences: Array<{
    parametreId: string;
    valeurGauche: unknown;
    valeurDroite: unknown;
  }>;
}

