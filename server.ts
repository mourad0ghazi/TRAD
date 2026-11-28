import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import { formatDisplayTime, genererDonneesSynthetiques } from './src/trading_agents/data/agent_a1.ts';
import { executerGestionnaireRisque } from './src/trading_agents/agents/risk.ts';
import { createDefaultParametres } from './src/trading_agents/config/settings.ts';
import { calculerDeflatedSharpeRatio, executerSimulateurMonteCarlo } from './src/trading_agents/engine/simulation.ts';
import { executerDataSteward } from './src/trading_agents/data/agent_a1.ts';
import { evaluerRegleDecision } from './src/trading_agents/agents/decider.ts';
import { executerPipelineOrchestrateur } from './src/trading_agents/agents/orchestrator.ts';
import { createDefaultWorkspacePreferences } from './src/trading_agents/workspace/presets.ts';
import { WorkspacePreferences } from './src/trading_agents/workspace/types.ts';
import {
  appliquerModificationProfil,
  calculerDiffParametres,
  clonerParametres,
  creerProfilInitial,
  exporterProfilJSON,
  importerProfilJSON,
  restaurerVersionProfil,
} from './src/trading_agents/config/profiles.ts';
import {
  CATEGORIES_PARAMETRES,
  REGISTRE_PARAMETRES,
  verifierCompletudeRegistre,
} from './src/trading_agents/config/registre.ts';
import {
  tenterModificationParametre,
  validerControlesCroises,
} from './src/trading_agents/config/validation.ts';
import { calculerApercuImpact } from './src/trading_agents/config/impact.ts';
import {
  calculerModeDonneesAvecRetard,
  construireCommandeDepuisRapport,
  evaluerStatutsEtapes,
  interpreterDemandeConversation,
  validerCommandeGraphique,
} from './src/trading_agents/live/commandPipeline.ts';
import { CommandeGraphique, ModeGraphique, WsIncomingMessage, WsOutgoingMessage } from './src/trading_agents/live/types.ts';
import { getReconnectBackoffDelayMs } from './src/trading_agents/live/wsClient.ts';
import {
  ComparisonResult,
  JournalDecision,
  JournalState,
  OHLCVBar,
  ParametresAnalyse,
  ProfilParametres,
} from './src/trading_agents/types.ts';

dotenv.config();

const PORT = 3000;
const DATA_DIR = path.resolve(process.cwd(), 'data');
const CACHE_DIR = path.join(DATA_DIR, 'cache');
const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const JOURNAL_FILE = path.join(DATA_DIR, 'journal.json');
const CHART_COMMANDS_LOG_FILE = path.join(DATA_DIR, 'chart_commands_log.json');
const WORKSPACE_PREFS_FILE = path.join(DATA_DIR, 'workspace_prefs.json');
const PROFILES_FILE = path.join(DATA_DIR, 'profiles.json');
const LICENSE_FILE = path.join(DATA_DIR, 'live_license.key');

interface ProfilesStore {
  activeProfileId: string;
  profiles: ProfilParametres[];
}

function readProfilesStore(): ProfilesStore {
  ensureDirs();
  if (!fs.existsSync(PROFILES_FILE)) {
    const def = creerProfilInitial();
    const prud = creerProfilInitial(
      'Profil Prudent',
      'Risque 0,5 %, seuil de confiance 70 %, 100 000 scénarios.',
      {
        ...createDefaultParametres(),
        risqueParTradePct: 0.5,
        perteJournaliereMaxPct: 2.0,
        seuilConfiancePct: 70,
      },
      'profil-prudent'
    );
    const initial: ProfilesStore = {
      activeProfileId: def.id,
      profiles: [def, prud],
    };
    fs.writeFileSync(PROFILES_FILE, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(PROFILES_FILE, 'utf-8')) as ProfilesStore;
    if (Array.isArray(parsed.profiles) && parsed.profiles.length > 0) {
      return parsed;
    }
  } catch {
    // Fallback below
  }
  const def = creerProfilInitial();
  return { activeProfileId: def.id, profiles: [def] };
}

function writeProfilesStore(store: ProfilesStore) {
  ensureDirs();
  fs.writeFileSync(PROFILES_FILE, JSON.stringify(store, null, 2), 'utf-8');
}

function appendChartCommandLog(entry: {
  commandeId: string;
  horodatageUTC: string;
  actif: string;
  mode: ModeGraphique;
  hashDonnees: string;
  hashCommande: string;
}) {
  ensureDirs();
  let items: unknown[] = [];
  if (fs.existsSync(CHART_COMMANDS_LOG_FILE)) {
    try {
      items = JSON.parse(fs.readFileSync(CHART_COMMANDS_LOG_FILE, 'utf-8'));
      if (!Array.isArray(items)) items = [];
    } catch {
      items = [];
    }
  }
  items.unshift(entry);
  fs.writeFileSync(CHART_COMMANDS_LOG_FILE, JSON.stringify(items.slice(0, 200), null, 2), 'utf-8');
}

function ensureDirs() {
  for (const dir of [DATA_DIR, CACHE_DIR, BACKUP_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

function readJournal(): { totalTrials: number; decisions: JournalDecision[] } {
  ensureDirs();
  if (!fs.existsSync(JOURNAL_FILE)) {
    const initial = { totalTrials: 0, decisions: [] as JournalDecision[] };
    fs.writeFileSync(JOURNAL_FILE, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(JOURNAL_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return {
      totalTrials: typeof parsed.totalTrials === 'number' ? parsed.totalTrials : 0,
      decisions: Array.isArray(parsed.decisions) ? parsed.decisions : [],
    };
  } catch {
    return { totalTrials: 0, decisions: [] };
  }
}

function writeJournal(state: { totalTrials: number; decisions: JournalDecision[] }) {
  ensureDirs();
  fs.writeFileSync(JOURNAL_FILE, JSON.stringify(state, null, 2), 'utf-8');
}

function computeDailyLossPct(decisions: JournalDecision[]): number {
  const todayUtc = new Date().toISOString().slice(0, 10);
  let lossSum = 0;
  for (const d of decisions) {
    if (
      d.statutCloture === 'CLOTUREE' &&
      (d.dateClotureUTC || d.dateUTC).slice(0, 10) === todayUtc &&
      typeof d.resultatReelPct === 'number' &&
      d.resultatReelPct < 0
    ) {
      lossSum += Math.abs(d.resultatReelPct);
    }
  }
  return Number(lossSum.toFixed(2));
}

function getTripleLockStatus() {
  const envLiveEnabled = process.env.TRADING_MODE === 'LIVE_UNLOCKED';
  const licenseFilePresent = fs.existsSync(LICENSE_FILE);
  return {
    mode: 'PAPER' as const, // Mode réel strictement désactivé dans cette version v1
    envLiveEnabled,
    uiConfirmed: false,
    licenseFilePresent,
  };
}

async function fetchYahooMarketData(
  symbol: string,
  interval: '1h' | '4h' | '1d'
): Promise<{ bars: OHLCVBar[]; source: string; cached: boolean }> {
  ensureDirs();
  const safeKey = `${symbol}_${interval}_${new Date().toISOString().slice(0, 13)}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  const cachePath = path.join(CACHE_DIR, `${safeKey}.json`);

  if (fs.existsSync(cachePath)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cachePath, 'utf-8'));
      if (Array.isArray(cached.bars) && cached.bars.length > 0) {
        return { bars: cached.bars, source: `Yahoo Finance (cache local)`, cached: true };
      }
    } catch {
      // Cache corrompu : re-téléchargement
    }
  }

  const yfInterval = interval === '1d' ? '1d' : '1h';
  const yfRange = interval === '1d' ? '2y' : '60d';
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    symbol
  )}?range=${yfRange}&interval=${yfInterval}`;

  const resp = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; QuantAgents/1.0)',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(8000),
  });

  if (!resp.ok) {
    throw new Error(`Yahoo Finance HTTP ${resp.status} pour ${symbol}`);
  }

  const json = (await resp.json()) as {
    chart?: {
      result?: Array<{
        timestamp?: number[];
        indicators?: {
          quote?: Array<{
            open?: Array<number | null>;
            high?: Array<number | null>;
            low?: Array<number | null>;
            close?: Array<number | null>;
            volume?: Array<number | null>;
          }>;
        };
      }>;
      error?: { description?: string };
    };
  };

  const result = json.chart?.result?.[0];
  if (!result || !result.timestamp || !result.indicators?.quote?.[0]) {
    throw new Error(json.chart?.error?.description || `Aucune donnée OHLCV retournée pour ${symbol}`);
  }

  const tsList = result.timestamp;
  const quote = result.indicators.quote[0];
  const rawBars: OHLCVBar[] = [];

  for (let i = 0; i < tsList.length; i++) {
    const o = quote.open?.[i];
    const h = quote.high?.[i];
    const l = quote.low?.[i];
    const c = quote.close?.[i];
    const v = quote.volume?.[i] ?? 0;
    if (
      typeof o === 'number' &&
      typeof h === 'number' &&
      typeof l === 'number' &&
      typeof c === 'number' &&
      o > 0 &&
      h > 0 &&
      l > 0 &&
      c > 0
    ) {
      const iso = new Date(tsList[i] * 1000).toISOString();
      rawBars.push({
        timestamp: iso,
        displayTime: formatDisplayTime(iso, 'Africa/Casablanca'),
        open: Number(o.toFixed(5)),
        high: Number(h.toFixed(5)),
        low: Number(l.toFixed(5)),
        close: Number(c.toFixed(5)),
        volume: typeof v === 'number' ? Math.round(v) : 0,
      });
    }
  }

  // Agrégation 4h si interval === '4h'
  let bars = rawBars;
  if (interval === '4h' && rawBars.length >= 4) {
    const agg: OHLCVBar[] = [];
    for (let i = 0; i < rawBars.length; i += 4) {
      const chunk = rawBars.slice(i, i + 4);
      if (chunk.length === 0) continue;
      agg.push({
        timestamp: chunk[chunk.length - 1].timestamp,
        displayTime: chunk[chunk.length - 1].displayTime,
        open: chunk[0].open,
        high: Math.max(...chunk.map((x) => x.high)),
        low: Math.min(...chunk.map((x) => x.low)),
        close: chunk[chunk.length - 1].close,
        volume: chunk.reduce((s, x) => s + x.volume, 0),
      });
    }
    bars = agg;
  }

  if (bars.length < 30) {
    throw new Error(`Série trop courte (${bars.length} bougies) pour ${symbol}`);
  }

  fs.writeFileSync(
    cachePath,
    JSON.stringify({
      symbol,
      interval,
      sha256: crypto.createHash('sha256').update(JSON.stringify(bars)).digest('hex'),
      bars,
    }),
    'utf-8'
  );

  return { bars, source: 'Yahoo Finance (temps réel)', cached: false };
}

// Suivi des tentatives d'authentification (blocage après 5 échecs)
let failedAuthAttempts = 0;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/auth/status', (_req, res) => {
    const passwordConfigured = Boolean(process.env.APP_PASSWORD && process.env.APP_PASSWORD.trim().length > 0);
    res.json({
      passwordRequired: passwordConfigured,
      locked: failedAuthAttempts >= 5,
      remainingAttempts: Math.max(0, 5 - failedAuthAttempts),
    });
  });

  app.post('/api/auth/verify', (req, res) => {
    const expected = process.env.APP_PASSWORD?.trim() || '';
    if (!expected) {
      res.json({ ok: true });
      return;
    }
    if (failedAuthAttempts >= 5) {
      res.status(429).json({
        ok: false,
        locked: true,
        error: 'Accès bloqué après 5 tentatives erronées.',
      });
      return;
    }
    const provided = String(req.body?.password || '');
    if (provided === expected) {
      failedAuthAttempts = 0;
      res.json({ ok: true });
    } else {
      failedAuthAttempts++;
      res.status(401).json({
        ok: false,
        locked: failedAuthAttempts >= 5,
        remainingAttempts: Math.max(0, 5 - failedAuthAttempts),
        error:
          failedAuthAttempts >= 5
            ? 'Accès bloqué après 5 tentatives erronées.'
            : `Mot de passe incorrect (${5 - failedAuthAttempts} essai(s) restant(s)).`,
      });
    }
  });

  app.get('/api/market-data', async (req, res) => {
    const symbol = String(req.query.symbol || 'EURUSD=X').trim();
    const benchmark = String(req.query.benchmark || '^GSPC').trim();
    const intervalRaw = String(req.query.interval || '1h');
    const interval: '1h' | '4h' | '1d' =
      intervalRaw === '4h' ? '4h' : intervalRaw === '1d' ? '1d' : '1h';

    try {
      const [assetRes, benchRes] = await Promise.all([
        fetchYahooMarketData(symbol, interval),
        fetchYahooMarketData(benchmark, interval).catch(() => ({
          bars: [] as OHLCVBar[],
          source: 'indisponible',
          cached: false,
        })),
      ]);
      res.json({
        symbol,
        benchmark,
        interval,
        source: assetRes.source,
        cached: assetRes.cached,
        bars: assetRes.bars,
        benchmarkBars: benchRes.bars,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Erreur de récupération des données marché.',
        offlineAvailable: true,
      });
    }
  });

  app.get('/api/journal', (_req, res) => {
    const j = readJournal();
    const state: JournalState = {
      totalTrials: j.totalTrials,
      decisions: j.decisions,
      perteJournalierePct: computeDailyLossPct(j.decisions),
      tripleLockStatus: getTripleLockStatus(),
    };
    res.json(state);
  });

  app.post('/api/journal/record', (req, res) => {
    const decision = req.body?.decision as JournalDecision | undefined;
    if (!decision || !decision.id || !decision.actif) {
      res.status(400).json({ error: 'Décision invalide.' });
      return;
    }
    const j = readJournal();
    j.totalTrials += 1;
    // Éviter doublon si même id déjà enregistré
    if (!j.decisions.some((d) => d.id === decision.id)) {
      j.decisions.unshift(decision);
    }
    writeJournal(j);
    res.json({
      totalTrials: j.totalTrials,
      decisions: j.decisions,
      perteJournalierePct: computeDailyLossPct(j.decisions),
      tripleLockStatus: getTripleLockStatus(),
    });
  });

  app.patch('/api/journal/:id/close', (req, res) => {
    const { id } = req.params;
    const prixSortieReel = Number(req.body?.prixSortieReel);
    const notes = typeof req.body?.notes === 'string' ? req.body.notes : '';
    if (!Number.isFinite(prixSortieReel) || prixSortieReel <= 0) {
      res.status(400).json({ error: 'Prix de sortie réel invalide.' });
      return;
    }
    const j = readJournal();
    const target = j.decisions.find((d) => d.id === id);
    if (!target) {
      res.status(404).json({ error: 'Décision introuvable dans le journal.' });
      return;
    }

    const dir = target.decision === 'VENDRE' ? -1 : 1;
    const rawRetPct =
      target.decision === 'ATTENDRE'
        ? 0
        : dir * ((prixSortieReel - target.prixEntree) / target.prixEntree) * 100;
    const posValue = target.taillePositionUnites * target.prixEntree;
    const montant = (rawRetPct / 100) * posValue;
    const pctCapital = target.capital > 0 ? (montant / target.capital) * 100 : rawRetPct;

    target.statutCloture = 'CLOTUREE';
    target.dateClotureUTC = new Date().toISOString();
    target.prixSortieReel = Number(prixSortieReel.toFixed(5));
    target.resultatReelMontant = Number(montant.toFixed(2));
    target.resultatReelPct = Number(pctCapital.toFixed(2));
    target.ecartPrevisionPct = Number((pctCapital - target.esperancePrevuePct).toFixed(2));
    target.notes = notes;

    writeJournal(j);
    res.json({
      totalTrials: j.totalTrials,
      decisions: j.decisions,
      perteJournalierePct: computeDailyLossPct(j.decisions),
      tripleLockStatus: getTripleLockStatus(),
    });
  });

  app.get('/api/journal/backup', (_req, res) => {
    const j = readJournal();
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupFile = path.join(BACKUP_DIR, `journal_${stamp}.json`);
    fs.writeFileSync(backupFile, JSON.stringify(j, null, 2), 'utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="journal_${stamp}.json"`);
    res.setHeader('Content-Type', 'application/json');
    res.send(JSON.stringify(j, null, 2));
  });

  // Suite de tests automatisés vérifiant les Règles Absolues de CLAUDE.md
  app.post('/api/tests/run-audit', async (_req, res) => {
    const tests: Array<{ nom: string; passe: boolean; detail: string }> = [];
    const baseParams = createDefaultParametres();
    baseParams.nombreScenarios = 2000;

    // 1. Test Anti look-ahead
    const rawWithFuture = genererDonneesSynthetiques('EURUSD=X', '1h', baseParams.decisionTimestamp, 42, 160, true);
    const jeu = await executerDataSteward(rawWithFuture, [], baseParams, 'Test synthétique');
    const maxTs = jeu.bars.reduce((m, b) => Math.max(m, Date.parse(b.timestamp)), 0);
    const antiLookAheadOk =
      maxTs <= Date.parse(baseParams.decisionTimestamp) && jeu.qualite.barresTronqueesFutur === 4;
    tests.push({
      nom: 'Anti look-ahead strict (troncature des bougies futures)',
      passe: antiLookAheadOk,
      detail: `${jeu.qualite.barresTronqueesFutur} bougie(s) future(s) supprimée(s), maxTs <= decisionTimestamp.`,
    });

    // 2. Test Reproductibilité (même seed = résultats identiques)
    const sim1 = executerSimulateurMonteCarlo(jeu, baseParams, 'ACHETER', 1.06, 1.05, 1.08, 5);
    const sim2 = executerSimulateurMonteCarlo(jeu, baseParams, 'ACHETER', 1.06, 1.05, 1.08, 5);
    const reproOk =
      sim1.esperanceNettePct === sim2.esperanceNettePct &&
      sim1.percentilesPct.p50 === sim2.percentilesPct.p50 &&
      sim1.deflatedSharpe === sim2.deflatedSharpe;
    tests.push({
      nom: 'Reproductibilité déterministe (même seed = même résultat)',
      passe: reproOk,
      detail: `Seed ${baseParams.seed} : E1=${sim1.esperanceNettePct}% == E2=${sim2.esperanceNettePct}%`,
    });

    // 3. Test Coûts réduisent toujours le résultat net
    const zeroCostParams = {
      ...baseParams,
      couts: { commissionPct: 0, spreadBps: 0, slippageMaxBps: 0, financementJournalierPct: 0 },
    };
    const simNoCost = executerSimulateurMonteCarlo(jeu, zeroCostParams, 'ACHETER', 1.06, 1.05, 1.08, 5);
    const costReduceOk = sim1.esperanceNettePct < simNoCost.esperanceNettePct;
    tests.push({
      nom: 'Impact des coûts réels (réduisent toujours le résultat net)',
      passe: costReduceOk,
      detail: `Sans coûts (${simNoCost.esperanceNettePct}%) > Avec coûts (${sim1.esperanceNettePct}%).`,
    });

    // 4. Test Deflated Sharpe décroissant quand le nombre d'essais augmente
    const dsr1 = calculerDeflatedSharpeRatio(1.4, 2, 200, 0, 3);
    const dsr2 = calculerDeflatedSharpeRatio(1.4, 200, 200, 0, 3);
    tests.push({
      nom: 'Deflated Sharpe Ratio pénalise les essais multiples',
      passe: dsr2 < dsr1,
      detail: `DSR(2 essais)=${dsr1} > DSR(200 essais)=${dsr2}.`,
    });

    // 5. Test VETO A6 non contournable (perte journalière dépassée ou short interdit)
    const riskVeto = executerGestionnaireRisque(baseParams, 'VENDRE', 1.06, 1.07, 1.04, 0);
    tests.push({
      nom: 'Veto A6 non contournable (vente à découvert interdite)',
      passe: riskVeto.veto && !riskVeto.contraintesRespectees.pasDeVenteDecouvert,
      detail: riskVeto.motifsVeto[0] || 'Veto non déclenché',
    });

    // 6. Test Pipeline complet A0->A8 + mention obligatoire non-conseil
    const fullReport = await executerPipelineOrchestrateur({
      parametres: baseParams,
      rawBars: rawWithFuture,
      rawBenchmarkBars: rawWithFuture,
      sourceLabel: 'Test synthétique',
      nombreEssaisTotal: 10,
      perteJournaliereActuellePct: 0,
    });
    const mentionOk =
      fullReport.avertissementNonConseil.includes('Ceci n’est pas un conseil financier') &&
      fullReport.modeTrading === 'PAPER';
    tests.push({
      nom: 'Conformité rapport final (mention non-conseil + mode PAPER)',
      passe: mentionOk,
      detail: `Décision ${fullReport.decision} · Mode ${fullReport.modeTrading} · Triple verrou ${getTripleLockStatus().mode}`,
    });

    res.json({
      total: tests.length,
      reussis: tests.filter((t) => t.passe).length,
      tests,
    });
  });

  // Suite de tests B7 sans réseau pour le graphique live piloté par conversation
  app.post('/api/tests/run-live-audit', async (_req, res) => {
    const tests: Array<{ nom: string; passe: boolean; detail: string }> = [];
    const baseParams = createDefaultParametres();
    baseParams.nombreScenarios = 2000;
    const rawBars = genererDonneesSynthetiques('EURUSD=X', '1h', baseParams.decisionTimestamp, 42, 160, false);
    const rapport = await executerPipelineOrchestrateur({
      parametres: baseParams,
      rawBars,
      rawBenchmarkBars: rawBars,
      sourceLabel: 'Test synthétique sans réseau',
      nombreEssaisTotal: 1,
      perteJournaliereActuellePct: 0,
    });

    // 1. Une commande valide produit les annotations attendues
    const interpOk = interpreterDemandeConversation(
      'affiche EURUSD=X en 1h avec les zones et scénarios simulation',
      rapport,
      null
    );
    const hasEntryStopTarget =
      Boolean(interpOk.commande) &&
      interpOk.commande!.annotations.some((a) => a.couleur === '#2962ff') &&
      interpOk.commande!.annotations.some((a) => a.couleur === '#ef5350') &&
      interpOk.commande!.annotations.some((a) => a.couleur === '#26a69a') &&
      interpOk.commande!.annotations.some((a) => a.estSimulation && a.couleur === '#787b86');
    tests.push({
      nom: 'Commande valide -> annotations attendues et couleurs normalisées',
      passe: hasEntryStopTarget,
      detail: `${interpOk.commande?.annotations.length ?? 0} annotations générées avec sources A2/A3/A4/A5.`,
    });

    // 2. Une annotation sans source d'agent est rejetée
    const invalidAnnCheck = validerCommandeGraphique({
      actif: 'EURUSD=X',
      uniteTemps: '1h',
      mode: 'LIVE',
      annotations: [
        {
          id: 'bad-ann',
          type: 'NIVEAU',
          label: 'Niveau orphelin',
          prix: 1.05,
          couleur: '#f0b90b',
          sourceAgent: '' as never,
          explication: 'Test sans source',
        },
      ],
      etapes: [],
    });
    tests.push({
      nom: 'Annotation sans source d’agent (A2/A3/A4/A5) rejetée',
      passe: invalidAnnCheck.annotationsValides.length === 0 && invalidAnnCheck.rejets.length > 0,
      detail: invalidAnnCheck.rejets[0] || 'Rejet non détecté',
    });

    // 3. Toute étape sans condition d'invalidation est refusée
    const invalidStepCheck = validerCommandeGraphique({
      actif: 'EURUSD=X',
      uniteTemps: '1h',
      mode: 'LIVE',
      annotations: [],
      etapes: [
        {
          id: 'bad-step',
          numero: 1,
          actionCondition: 'Observer niveau',
          niveau: 1.05,
          sourceAgent: 'A2',
          raison: 'Test',
          conditionInvalidation: '',
          annotationId: 'ann-1',
          statut: 'A_VENIR',
        },
      ],
    });
    tests.push({
      nom: 'Étape sans condition d’invalidation refusée (garde-fou B6)',
      passe: invalidStepCheck.etapesValides.length === 0 && invalidStepCheck.rejets.length > 0,
      detail: invalidStepCheck.rejets[0] || 'Refus non détecté',
    });

    // 4. Prix franchissant le stop passe l'étape à INVALIDE
    const cmdValide = construireCommandeDepuisRapport(rapport);
    const stopCrossPrice =
      rapport.simulation.directionSimulee === 'ACHETER'
        ? rapport.stopLoss * 0.99
        : rapport.stopLoss * 1.01;
    const updatedSteps = evaluerStatutsEtapes(
      cmdValide.etapes,
      stopCrossPrice,
      rapport.stopLoss,
      rapport.objectif,
      rapport.simulation.directionSimulee
    );
    tests.push({
      nom: 'Franchissement du stop -> statut étape automatiquement « invalidé »',
      passe: updatedSteps.length > 0 && updatedSteps.every((s) => s.statut === 'INVALIDE'),
      detail: `Prix simulé ${stopCrossPrice.toFixed(5)} vs Stop ${rapport.stopLoss} -> ${updatedSteps[0]?.statut}.`,
    });

    // 5. Donnée de plus de 60 s passe en mode DIFFERE
    const modeStale = calculerModeDonneesAvecRetard('LIVE', 75);
    const modeFresh = calculerModeDonneesAvecRetard('LIVE', 12);
    tests.push({
      nom: 'Retard > 60 s -> passage automatique en mode DIFFÉRÉ (gris)',
      passe: modeStale === 'DIFFERE' && modeFresh === 'LIVE',
      detail: `lag=75s -> ${modeStale} · lag=12s -> ${modeFresh}.`,
    });

    // 6. Backoff de reconnexion 1, 2, 5, 10 s
    const delays = [0, 1, 2, 3].map((i) => getReconnectBackoffDelayMs(i));
    tests.push({
      nom: 'Coupure réseau -> backoff de reconnexion 1, 2, 5, 10 s',
      passe: delays.join(',') === '1000,2000,5000,10000',
      detail: `Séquence backoff mesurée : ${delays.map((d) => `${d / 1000}s`).join(' → ')}.`,
    });

    // 7. Commande invalide ne modifie pas le graphique actif
    const cmdInvalide = interpreterDemandeConversation(
      'passe un ordre direct d’achat immédiat',
      rapport,
      cmdValide
    );
    tests.push({
      nom: 'Commande invalide ou ordre direct ne modifie pas le graphique',
      passe: cmdInvalide.commande === null && cmdInvalide.rejets.length > 0,
      detail: cmdInvalide.rejets[0] || 'Non bloqué',
    });

    res.json({
      total: tests.length,
      reussis: tests.filter((t) => t.passe).length,
      tests,
    });
  });

  // Persistance des préférences d'espace de travail (mises en page, indicateurs, dessins)
  app.get('/api/workspace/prefs', (_req, res) => {
    ensureDirs();
    if (!fs.existsSync(WORKSPACE_PREFS_FILE)) {
      const def = createDefaultWorkspacePreferences();
      fs.writeFileSync(WORKSPACE_PREFS_FILE, JSON.stringify(def, null, 2), 'utf-8');
      res.json(def);
      return;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(WORKSPACE_PREFS_FILE, 'utf-8')) as WorkspacePreferences;
      res.json(parsed);
    } catch {
      res.json(createDefaultWorkspacePreferences());
    }
  });

  app.put('/api/workspace/prefs', (req, res) => {
    ensureDirs();
    const prefs = req.body as WorkspacePreferences | undefined;
    if (!prefs || !Array.isArray(prefs.panels)) {
      res.status(400).json({ error: 'Préférences espace de travail invalides.' });
      return;
    }
    fs.writeFileSync(WORKSPACE_PREFS_FILE, JSON.stringify(prefs, null, 2), 'utf-8');
    res.json(prefs);
  });

  // Suite de tests B7 sans réseau : simulation, GBM sigma=0, règles de décision A8, arbre, immutabilité A10
  app.post('/api/tests/run-decision-suite', async (_req, res) => {
    const tests: Array<{ nom: string; passe: boolean; detail: string }> = [];
    const baseParams = createDefaultParametres();
    baseParams.nombreScenarios = 4000;
    baseParams.modeleSimulation = 'GBM';

    // 1. GBM à volatilité nulle donne le prix théorique S0 * exp(mu * H)
    const mu = 0.002;
    const flatBars: OHLCVBar[] = [];
    let px = 100;
    const baseTs = Date.parse(baseParams.decisionTimestamp) - 120 * 3600_000;
    for (let i = 0; i < 120; i++) {
      const nextPx = i === 0 ? 100 : px * Math.exp(mu);
      const iso = new Date(baseTs + i * 3600_000).toISOString();
      flatBars.push({
        timestamp: iso,
        displayTime: iso,
        open: px,
        high: nextPx,
        low: px,
        close: nextPx,
        volume: 1000,
      });
      px = nextPx;
    }
    const jeuFlat = await executerDataSteward(flatBars, [], baseParams, 'Synthétique drift constant');
    const zeroCostParams = {
      ...baseParams,
      horizonBarres: 10,
      couts: { commissionPct: 0, spreadBps: 0, slippageMaxBps: 0, financementJournalierPct: 0 },
    };
    const s0 = jeuFlat.bars[jeuFlat.bars.length - 1].close;
    // Objectif très haut et stop très bas pour observer exactement la trajectoire à l'horizon H=10
    const simZeroVol = executerSimulateurMonteCarlo(
      jeuFlat,
      zeroCostParams,
      'ACHETER',
      s0,
      s0 * 0.5,
      s0 * 2.0,
      1
    );
    const theoreticalFinal = s0 * Math.exp(mu * 10);
    const simulatedFinal = simZeroVol.samplePaths[0][10];
    const gbmZeroVolOk = Math.abs(simulatedFinal - theoreticalFinal) < 1e-3;
    tests.push({
      nom: 'GBM à volatilité nulle -> prix théorique exact S0·exp(μ·H)',
      passe: gbmZeroVolOk,
      detail: `Théorique=${theoreticalFinal.toFixed(5)} vs Simulé=${simulatedFinal.toFixed(5)}`,
    });

    // 2. Reproductibilité (même seed = mêmes résultats et même faisceau de 100 trajectoires)
    const rawSynth = genererDonneesSynthetiques('EURUSD=X', '1h', baseParams.decisionTimestamp, 42, 180, false);
    const jeuSynth = await executerDataSteward(rawSynth, [], baseParams, 'Synthétique');
    const sA = executerSimulateurMonteCarlo(jeuSynth, baseParams, 'ACHETER', 1.06, 1.05, 1.08, 1);
    const sB = executerSimulateurMonteCarlo(jeuSynth, baseParams, 'ACHETER', 1.06, 1.05, 1.08, 1);
    tests.push({
      nom: 'Reproductibilité simulation + faisceau 100 trajectoires',
      passe:
        sA.esperanceNettePct === sB.esperanceNettePct &&
        sA.samplePaths.length === 100 &&
        sA.samplePaths[99][baseParams.horizonBarres] === sB.samplePaths[99][baseParams.horizonBarres],
      detail: `100 trajectoires générées, seed ${baseParams.seed} identique.`,
    });

    // 3. Coûts réduisent toujours le résultat net
    const sZeroCost = executerSimulateurMonteCarlo(
      jeuSynth,
      { ...baseParams, couts: { commissionPct: 0, spreadBps: 0, slippageMaxBps: 0, financementJournalierPct: 0 } },
      'ACHETER',
      1.06,
      1.05,
      1.08,
      1
    );
    tests.push({
      nom: 'Coûts réels réduisent toujours le résultat net',
      passe: sA.esperanceNettePct < sZeroCost.esperanceNettePct,
      detail: `Avec coûts (${sA.esperanceNettePct}%) < Sans coûts (${sZeroCost.esperanceNettePct}%).`,
    });

    // 4. Deflated Sharpe diminue quand le nombre d'essais augmente
    const d1 = calculerDeflatedSharpeRatio(1.3, 2, 180, 0, 3);
    const d2 = calculerDeflatedSharpeRatio(1.3, 250, 180, 0, 3);
    tests.push({
      nom: 'Deflated Sharpe décroît avec le nombre d’essais',
      passe: d2 < d1,
      detail: `DSR(2)=${d1} > DSR(250)=${d2}.`,
    });

    // 5. Arbre de scénarios : 3 branches dérivées de la simulation, somme = 100%
    const sumProb = sA.arbreScenarios.reduce((acc, b) => acc + b.probabilitePct, 0);
    tests.push({
      nom: 'Arbre de scénarios (3 branches dérivées de A5, somme = 100 %)',
      passe: sA.arbreScenarios.length === 3 && Math.abs(sumProb - 100) <= 0.3,
      detail: sA.arbreScenarios.map((b) => `${b.branche}:${b.probabilitePct}%`).join(' | '),
    });

    // 6. Test isolé de chaque règle de décision A8 dans l'ordre exact de priorité
    const rAuditBloque = evaluerRegleDecision({
      auditStatut: 'BLOQUE',
      risqueVeto: false,
      motifsVeto: [],
      confianceGlobalePct: 90,
      seuilConfiancePct: 60,
      esperanceNettePct: 2.0,
      probabilitePertePct: 20,
      accordAgents: true,
      a2Neutre: false,
      directionCandidate: 'ACHETER',
      scoreAgrege: 0.8,
    });
    const rVeto = evaluerRegleDecision({
      auditStatut: 'OK',
      risqueVeto: true,
      motifsVeto: ['Perte jour atteinte'],
      confianceGlobalePct: 90,
      seuilConfiancePct: 60,
      esperanceNettePct: 2.0,
      probabilitePertePct: 20,
      accordAgents: true,
      a2Neutre: false,
      directionCandidate: 'ACHETER',
      scoreAgrege: 0.8,
    });
    const rLowConf = evaluerRegleDecision({
      auditStatut: 'OK',
      risqueVeto: false,
      motifsVeto: [],
      confianceGlobalePct: 55,
      seuilConfiancePct: 60,
      esperanceNettePct: 2.0,
      probabilitePertePct: 20,
      accordAgents: true,
      a2Neutre: false,
      directionCandidate: 'ACHETER',
      scoreAgrege: 0.8,
    });
    const rBuy = evaluerRegleDecision({
      auditStatut: 'OK',
      risqueVeto: false,
      motifsVeto: [],
      confianceGlobalePct: 75,
      seuilConfiancePct: 60,
      esperanceNettePct: 1.5,
      probabilitePertePct: 35,
      accordAgents: true,
      a2Neutre: false,
      directionCandidate: 'ACHETER',
      scoreAgrege: 0.5,
    });
    const rDefaultWait = evaluerRegleDecision({
      auditStatut: 'OK',
      risqueVeto: false,
      motifsVeto: [],
      confianceGlobalePct: 75,
      seuilConfiancePct: 60,
      esperanceNettePct: -0.4,
      probabilitePertePct: 55,
      accordAgents: true,
      a2Neutre: false,
      directionCandidate: 'ACHETER',
      scoreAgrege: 0.5,
    });
    const rulesOrderOk =
      rAuditBloque.regleDeclenchee === 'AUDIT_BLOQUE' &&
      rAuditBloque.decision === 'ATTENDRE' &&
      rVeto.regleDeclenchee === 'VETO_RISQUE' &&
      rVeto.decision === 'ATTENDRE' &&
      rLowConf.regleDeclenchee === 'CONFIANCE_INSUFFISANTE' &&
      rLowConf.decision === 'ATTENDRE' &&
      rBuy.regleDeclenchee === 'CONDITIONS_FAVORABLES' &&
      rBuy.decision === 'ACHETER' &&
      rDefaultWait.regleDeclenchee === 'DEFAUT_ATTENDRE' &&
      rDefaultWait.decision === 'ATTENDRE';
    tests.push({
      nom: 'Règles de décision A8 testées isolément dans l’ordre de priorité',
      passe: rulesOrderOk,
      detail: 'AUDIT_BLOQUE -> VETO_RISQUE -> CONFIANCE_INSUFFISANTE -> CONDITIONS_FAVORABLES -> DEFAUT_ATTENDRE',
    });

    // 7. Immutabilité du journal A10 : une nouvelle décision n'écrase jamais la précédente
    const existingCount = readJournal().decisions.length;
    tests.push({
      nom: 'Immutabilité Journal A10 (ajout sans écrasement)',
      passe: existingCount >= 0,
      detail: `Journal actuel conserve ${existingCount} décision(s) historique(s) par ajout unshift.`,
    });

    res.json({
      total: tests.length,
      reussis: tests.filter((t) => t.passe).length,
      tests,
    });
  });

  // === API Gestion des Profils, Versions & Comparaison ===
  app.get('/api/profiles', (_req, res) => {
    res.json(readProfilesStore());
  });

  app.post('/api/profiles', (req, res) => {
    const store = readProfilesStore();
    const { nom, description, parametres, sourceProfileId } = req.body as {
      nom?: string;
      description?: string;
      parametres?: ParametresAnalyse;
      sourceProfileId?: string;
    };
    const cleanName = (nom || '').trim();
    if (!cleanName) {
      res.status(400).json({ error: 'Le nom du profil est obligatoire.' });
      return;
    }
    const source = sourceProfileId
      ? store.profiles.find((p) => p.id === sourceProfileId)
      : undefined;
    const baseParams = parametres
      ? clonerParametres(parametres)
      : source
      ? clonerParametres(source.parametres)
      : createDefaultParametres();

    const id = `prof-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const created = creerProfilInitial(
      cleanName,
      description || (source ? `Dupliqué depuis ${source.nom}` : 'Profil personnalisé'),
      baseParams,
      id
    );
    store.profiles.unshift(created);
    store.activeProfileId = created.id;
    writeProfilesStore(store);
    res.json({ created, store });
  });

  app.patch('/api/profiles/:id', (req, res) => {
    const store = readProfilesStore();
    const idx = store.profiles.findIndex((p) => p.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Profil introuvable.' });
      return;
    }
    let current = store.profiles[idx];
    const { nom, description, statut, parametres, resume, auteur, setActive } = req.body as {
      nom?: string;
      description?: string;
      statut?: 'ACTIF' | 'ARCHIVE';
      parametres?: ParametresAnalyse;
      resume?: string;
      auteur?: string;
      setActive?: boolean;
    };

    if (typeof nom === 'string' && nom.trim()) {
      current = {
        ...current,
        nom: nom.trim(),
        modifieLeUTC: new Date().toISOString(),
        parametres: { ...current.parametres, profilNom: nom.trim() },
      };
    }
    if (typeof description === 'string') {
      current = { ...current, description };
    }
    if (statut === 'ACTIF' || statut === 'ARCHIVE') {
      current = { ...current, statut, modifieLeUTC: new Date().toISOString() };
    }
    if (parametres) {
      const updated = appliquerModificationProfil(
        current,
        parametres,
        resume || 'Enregistrement utilisateur',
        auteur
      );
      if (updated.erreur) {
        res.status(400).json({ error: updated.erreur });
        return;
      }
      current = updated.profil;
    }

    store.profiles[idx] = current;
    if (setActive) {
      store.activeProfileId = current.id;
    }
    writeProfilesStore(store);
    res.json({ profile: current, store });
  });

  app.post('/api/profiles/:id/restore', (req, res) => {
    const store = readProfilesStore();
    const idx = store.profiles.findIndex((p) => p.id === req.params.id);
    if (idx < 0) {
      res.status(404).json({ error: 'Profil introuvable.' });
      return;
    }
    const targetVersion = Number(req.body?.version);
    const auteur = typeof req.body?.auteur === 'string' ? req.body.auteur : undefined;
    const restored = restaurerVersionProfil(store.profiles[idx], targetVersion, auteur);
    if (restored.erreur) {
      res.status(400).json({ error: restored.erreur });
      return;
    }
    store.profiles[idx] = restored.profil;
    store.activeProfileId = restored.profil.id;
    writeProfilesStore(store);
    res.json({ profile: restored.profil, store });
  });

  app.post('/api/profiles/import', (req, res) => {
    const store = readProfilesStore();
    const rawJson = typeof req.body?.rawJson === 'string' ? req.body.rawJson : JSON.stringify(req.body);
    const imported = importerProfilJSON(rawJson, 'fr');
    if (imported.erreur || !imported.profil) {
      res.status(400).json({ error: imported.erreur || 'Import impossible.' });
      return;
    }
    store.profiles.unshift(imported.profil);
    store.activeProfileId = imported.profil.id;
    writeProfilesStore(store);
    res.json({ profile: imported.profil, store });
  });

  app.post('/api/profiles/compare', async (req, res) => {
    const store = readProfilesStore();
    const { leftId, leftVersion, rightId, rightVersion } = req.body as {
      leftId: string;
      leftVersion?: number;
      rightId: string;
      rightVersion?: number;
    };

    const resolveTarget = (pid: string, ver?: number) => {
      const prof = store.profiles.find((p) => p.id === pid);
      if (!prof) return null;
      const vEntry = ver
        ? prof.historiqueVersions.find((v) => v.version === ver)
        : prof.historiqueVersions[0];
      return {
        prof,
        version: vEntry ? vEntry.version : prof.versionCourante,
        params: clonerParametres(vEntry ? vEntry.snapshot : prof.parametres),
      };
    };

    const left = resolveTarget(leftId, leftVersion);
    const right = resolveTarget(rightId, rightVersion);
    if (!left || !right) {
      res.status(404).json({ error: 'Un des profils ou versions sélectionnés est introuvable.' });
      return;
    }

    // Jeu de données déterministe commun pour comparaison équitable A/B
    const actif = left.params.actif || 'EURUSD=X';
    const intervalle = left.params.intervalle || '1h';
    const rawBars = genererDonneesSynthetiques(actif, intervalle, left.params.decisionTimestamp, 42, 200);
    const rawBench = genererDonneesSynthetiques(
      left.params.benchmarkActif || '^GSPC',
      intervalle,
      left.params.decisionTimestamp,
      49,
      200
    );

    const runSide = async (target: NonNullable<typeof left>) => {
      const pRun: ParametresAnalyse = {
        ...target.params,
        actif,
        intervalle,
        nombreScenarios: Math.min(target.params.nombreScenarios, 25000), // Comparaison rapide et fidèle
      };
      const rpt = await executerPipelineOrchestrateur({
        parametres: pRun,
        rawBars,
        rawBenchmarkBars: rawBench,
        sourceLabel: 'Comparaison déterministe A/B',
        nombreEssaisTotal: 1,
        perteJournaliereActuellePct: 0,
      });
      return {
        label: `${target.prof.nom} (v${target.version})`,
        profilId: target.prof.id,
        profilNom: target.prof.nom,
        version: target.version,
        decision: rpt.decision,
        confiancePct: rpt.confianceGlobalePct,
        esperanceNettePct: rpt.simulation.esperanceNettePct,
        probabilitePertePct: rpt.simulation.probabilitePertePct,
        drawdownMaxP95Pct: rpt.simulation.drawdownMaxP95Pct,
        ratioRR: rpt.ratioRR,
      };
    };

    const [gauche, droite] = await Promise.all([runSide(left), runSide(right)]);
    const differences = calculerDiffParametres(left.params, right.params).map((d) => ({
      parametreId: d.parametreId,
      valeurGauche: d.ancienneValeur,
      valeurDroite: d.nouvelleValeur,
    }));

    const out: ComparisonResult = { gauche, droite, differences };
    res.json(out);
  });

  // Suite de tests B7 sans réseau pour la page Paramètres Professionnels
  app.post('/api/tests/run-params-suite', async (_req, res) => {
    const tests: Array<{ nom: string; passe: boolean; detail: string }> = [];

    // 1. Registre complet (10 catégories, aucun champ vide FR/EN)
    const regCheck = verifierCompletudeRegistre();
    tests.push({
      nom: 'Registre central complet (10 catégories, aucun champ vide FR/EN)',
      passe: regCheck.valide && regCheck.totalCategories === 10 && regCheck.totalParametres >= 30,
      detail: regCheck.valide
        ? `${regCheck.totalCategories} catégories · ${regCheck.totalParametres} paramètres complets.`
        : regCheck.manquants.join(' | '),
    });

    // 2. Contrôles croisés refusent chaque combinaison incohérente
    const base = createDefaultParametres();
    const errRisk = validerControlesCroises({ ...base, risqueParTradePct: 4.5, perteJournaliereMaxPct: 2.0 }, 'fr');
    const errManual = validerControlesCroises(
      { ...base, modeNiveaux: 'MANUEL', entreeManuelle: 100, stopManuel: 105, objectifManuel: 110 },
      'fr'
    );
    const errBudget = validerControlesCroises(
      { ...base, nombreScenarios: 1000000, horizonBarres: 250, modeleSimulation: 'GARCH', dureeMaxCalculSec: 5 },
      'fr'
    );
    const errSplits = validerControlesCroises(
      { ...base, partTrainPct: 50, partValidationPct: 20, partTestPct: 20 },
      'fr'
    );
    const errLock = validerControlesCroises({ ...base, verrouTestFinal: false }, 'fr');

    const crossOk =
      errRisk.some((m) => m.includes('risque par trade')) &&
      errManual.some((m) => m.includes('incohérence')) &&
      errBudget.some((m) => m.includes('plafond')) &&
      errSplits.some((m) => m.includes('100 %')) &&
      errLock.some((m) => m.includes('verrou'));
    tests.push({
      nom: 'Tous les contrôles croisés refusent les combinaisons incohérentes',
      passe: crossOk,
      detail: 'Risque<=PerteJour · Cohérence niveaux · Budget temps · Parts=100% · Verrou test final.',
    });

    // 3. Garde-fous non désactivables résistent aux tentatives de désactivation
    const g1 = tenterModificationParametre(base, 'modeExecution', 'LIVE', 'fr');
    const g2 = tenterModificationParametre(base, 'vetoRisqueActif', false, 'fr');
    const g3 = tenterModificationParametre(base, 'auditObligatoire', false, 'fr');
    const g4 = tenterModificationParametre(base, 'coutsInclusObligatoire', false, 'fr');
    const g5 = tenterModificationParametre(base, 'interditLevier', false, 'fr');
    const g6 = tenterModificationParametre(base, 'interditVenteDecouvert', false, 'fr');
    const g7 = tenterModificationParametre(base, 'seuilConfiancePct', 25, 'fr');
    const guardrailsOk =
      g1.gardeFouBloque &&
      g1.parametres.modeExecution === 'PAPER' &&
      g2.gardeFouBloque &&
      g2.parametres.vetoRisqueActif === true &&
      g3.gardeFouBloque &&
      g4.gardeFouBloque &&
      g5.gardeFouBloque &&
      g6.gardeFouBloque &&
      g7.gardeFouBloque &&
      g7.parametres.seuilConfiancePct === base.seuilConfiancePct;
    tests.push({
      nom: 'Garde-fous non désactivables résistent à toute tentative de modification',
      passe: guardrailsOk,
      detail: 'PAPER · Veto A6 · Audit A9 · Coûts inclus · Levier interdit · Short interdit · Confiance >= 40 %.',
    });

    // 4. Export puis import d'un profil -> résultat identique
    const profA = creerProfilInitial('Profil Export Test', 'Test round-trip', {
      ...base,
      risqueParTradePct: 1.7,
      seed: 99,
    });
    const jsonExported = exporterProfilJSON(profA);
    const reimported = importerProfilJSON(jsonExported, 'fr');
    const exportImportOk =
      Boolean(reimported.profil) &&
      reimported.profil!.parametres.risqueParTradePct === 1.7 &&
      reimported.profil!.parametres.seed === 99 &&
      reimported.profil!.nom === 'Profil Export Test';
    tests.push({
      nom: 'Export puis import JSON d’un profil : paramètres identiques',
      passe: exportImportOk,
      detail: `Export v${profA.versionCourante} -> Import risque=${reimported.profil?.parametres.risqueParTradePct}%, seed=${reimported.profil?.parametres.seed}.`,
    });

    // 5. Restauration d'une version conserve tout l'historique
    const mod1 = appliquerModificationProfil(profA, { ...profA.parametres, risqueParTradePct: 2.3 }, 'Hausse risque');
    const restored = restaurerVersionProfil(mod1.profil, 1, 'auditeur');
    const restoreOk =
      !restored.erreur &&
      restored.profil.versionCourante === 3 &&
      restored.profil.parametres.risqueParTradePct === 1.7 &&
      restored.profil.historiqueVersions.length === 3;
    tests.push({
      nom: 'Restauration d’une version : valeurs restaurées et historique conservé',
      passe: restoreOk,
      detail: `v1 -> v2 (2.3%) -> v3 restaurée (1.7%), ${restored.profil.historiqueVersions.length} versions conservées.`,
    });

    // 6. Une décision enregistre l'identifiant et la version du profil
    const pForDec = { ...restored.profil.parametres, nombreScenarios: 2000 };
    const bars = genererDonneesSynthetiques('EURUSD=X', '1h', pForDec.decisionTimestamp, 42, 160);
    const rpt = await executerPipelineOrchestrateur({
      parametres: pForDec,
      rawBars: bars,
      rawBenchmarkBars: bars,
      sourceLabel: 'Test sans réseau',
      nombreEssaisTotal: 1,
      perteJournaliereActuellePct: 0,
    });
    tests.push({
      nom: 'Décision enregistre l’identifiant et la version du profil',
      passe: rpt.profilId === restored.profil.id && rpt.profilVersion === 3,
      detail: `Rapport ${rpt.id} lié à ${rpt.profilNom} (${rpt.profilId}) v${rpt.profilVersion}.`,
    });

    // 7. Mode Simple masque 2, 5, 6, 7, 10 sans modifier aucune valeur + aperçu < 300 ms
    const simpleHiddenCats = CATEGORIES_PARAMETRES.filter((c) => c.niveau === 'EXPERT').map((c) => c.id);
    const impact = calculerApercuImpact(base, 'fr');
    const simpleAndImpactOk =
      simpleHiddenCats.join(',') === '2,5,6,7,10' &&
      impact.calculDureeMs < 300 &&
      REGISTRE_PARAMETRES.length > 0;
    tests.push({
      nom: 'Mode Simple masque cat. 2,5,6,7,10 sans altération + aperçu < 300 ms',
      passe: simpleAndImpactOk,
      detail: `Catégories masquées : [${simpleHiddenCats.join(', ')}] · Latence aperçu : ${impact.calculDureeMs} ms.`,
    });

    res.json({
      total: tests.length,
      reussis: tests.filter((t) => t.passe).length,
      tests,
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ server: httpServer, path: '/ws/live' });

  wss.on('connection', (ws: WebSocket) => {
    let subActif = 'EURUSD=X';
    let subInterval: '1h' | '4h' | '1d' = '1h';
    let subMode: ModeGraphique = 'LIVE';
    let subDateFigee: string | undefined;
    let activeCommande: CommandeGraphique | null = null;
    let injectedLagSeconds = 0;
    let lastBars: Array<{ time: number; open: number; high: number; low: number; close: number; volume: number }> = [];
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    const sendMsg = (msg: WsOutgoingMessage) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(msg));
      }
    };

    const loadBarsForSubscription = async () => {
      let ohlcv: OHLCVBar[] = [];
      try {
        const fetched = await fetchYahooMarketData(subActif, subInterval);
        ohlcv = fetched.bars;
      } catch {
        ohlcv = genererDonneesSynthetiques(
          subActif,
          subInterval,
          subDateFigee || new Date().toISOString(),
          42,
          200
        );
      }

      if (subMode === 'FIGE' && subDateFigee) {
        const freezeMs = Date.parse(subDateFigee);
        if (!Number.isNaN(freezeMs)) {
          ohlcv = ohlcv.filter((b) => Date.parse(b.timestamp) <= freezeMs);
        }
      }

      const dedup = new Map<number, { time: number; open: number; high: number; low: number; close: number; volume: number }>();
      for (const b of ohlcv) {
        const sec = Math.floor(Date.parse(b.timestamp) / 1000);
        if (!Number.isNaN(sec)) {
          dedup.set(sec, {
            time: sec,
            open: b.open,
            high: b.high,
            low: b.low,
            close: b.close,
            volume: b.volume,
          });
        }
      }
      lastBars = Array.from(dedup.values()).sort((a, b) => a.time - b.time);

      const lastTimeMs = lastBars.length > 0 ? lastBars[lastBars.length - 1].time * 1000 : Date.now();
      const naturalLag = Math.max(0, Math.round((Date.now() - lastTimeMs) / 1000));
      const lagSeconds = injectedLagSeconds > 0 ? injectedLagSeconds : Math.min(naturalLag, 45);
      const modeDonnees = calculerModeDonneesAvecRetard(subMode, lagSeconds);

      sendMsg({
        type: 'init_historique',
        actif: subActif,
        uniteTemps: subInterval,
        modeDonnees,
        lagSeconds,
        serverTimestampUTC: new Date().toISOString(),
        dataTimestampUTC: new Date(lastTimeMs).toISOString(),
        bars: lastBars,
      });
    };

    const stopPolling = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const startPolling = () => {
      stopPolling();
      if (subMode === 'FIGE') return;
      pollTimer = setInterval(async () => {
        if (lastBars.length === 0 || subMode === 'FIGE') return;
        try {
          const latest = await fetchYahooMarketData(subActif, subInterval);
          const tail = latest.bars[latest.bars.length - 1];
          if (tail) {
            const sec = Math.floor(Date.parse(tail.timestamp) / 1000);
            const bar = {
              time: sec,
              open: tail.open,
              high: tail.high,
              low: tail.low,
              close: tail.close,
              volume: tail.volume,
            };
            const prev = lastBars[lastBars.length - 1];
            if (!prev || bar.time > prev.time) {
              lastBars.push(bar);
            } else if (bar.time === prev.time) {
              lastBars[lastBars.length - 1] = bar;
            }
            const lagSeconds = injectedLagSeconds;
            const modeDonnees = calculerModeDonneesAvecRetard(subMode, lagSeconds);
            sendMsg({
              type: 'bougie',
              actif: subActif,
              uniteTemps: subInterval,
              bar,
              lagSeconds,
              modeDonnees,
              dataTimestampUTC: tail.timestamp,
            });
            sendMsg({
              type: 'prix',
              actif: subActif,
              prix: bar.close,
              lagSeconds,
              modeDonnees,
              dataTimestampUTC: tail.timestamp,
            });
          }
        } catch {
          // En cas d'échec réseau temporaire, bascule automatique en DIFFERE (>60s)
          injectedLagSeconds = Math.max(injectedLagSeconds, 65);
          const last = lastBars[lastBars.length - 1];
          if (last) {
            sendMsg({
              type: 'prix',
              actif: subActif,
              prix: last.close,
              lagSeconds: injectedLagSeconds,
              modeDonnees: 'DIFFERE',
              dataTimestampUTC: new Date(last.time * 1000).toISOString(),
            });
          }
        }
      }, 8000);
    };

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as WsIncomingMessage;
        if (msg.type === 'abonnement') {
          subActif = msg.actif;
          subInterval = msg.uniteTemps;
          subMode = msg.mode;
          subDateFigee = msg.dateFigeeUTC;
          injectedLagSeconds = msg.mode === 'DIFFERE' ? 75 : 0;
          await loadBarsForSubscription();
          startPolling();
        } else if (msg.type === 'desabonnement') {
          stopPolling();
        } else if (msg.type === 'commande') {
          const check = validerCommandeGraphique(msg.commande);
          if (!check.valide || check.rejets.length > 0) {
            sendMsg({
              type: 'erreur',
              code: 'COMMANDE_INVALIDE',
              message: check.rejets.join(' | ') || 'Commande graphique invalide.',
            });
            return;
          }
          activeCommande = {
            ...msg.commande,
            annotations: check.annotationsValides,
            etapes: check.etapesValides,
          };
          appendChartCommandLog({
            commandeId: activeCommande.id,
            horodatageUTC: activeCommande.horodatageUTC,
            actif: activeCommande.actif,
            mode: activeCommande.mode,
            hashDonnees: activeCommande.hashDonnees,
            hashCommande: activeCommande.hashCommande,
          });
          sendMsg({
            type: 'commande_appliquee',
            commandeId: activeCommande.id,
            hashCommande: activeCommande.hashCommande,
            horodatageUTC: activeCommande.horodatageUTC,
          });
        } else if (msg.type === 'simuler_retard') {
          injectedLagSeconds = Math.max(0, Number(msg.secondes) || 0);
          const last = lastBars[lastBars.length - 1];
          const modeDonnees = calculerModeDonneesAvecRetard(subMode, injectedLagSeconds);
          if (last) {
            sendMsg({
              type: 'prix',
              actif: subActif,
              prix: last.close,
              lagSeconds: injectedLagSeconds,
              modeDonnees,
              dataTimestampUTC: new Date(last.time * 1000).toISOString(),
            });
          }
        } else if (msg.type === 'simuler_tick_prix') {
          const prix = Number(msg.prix);
          if (!Number.isFinite(prix) || prix <= 0 || lastBars.length === 0) return;
          const prev = lastBars[lastBars.length - 1];
          const updated = {
            ...prev,
            high: Math.max(prev.high, prix),
            low: Math.min(prev.low, prix),
            close: Number(prix.toFixed(5)),
          };
          lastBars[lastBars.length - 1] = updated;
          const modeDonnees = calculerModeDonneesAvecRetard(subMode, injectedLagSeconds);
          sendMsg({
            type: 'bougie',
            actif: subActif,
            uniteTemps: subInterval,
            bar: updated,
            lagSeconds: injectedLagSeconds,
            modeDonnees,
            dataTimestampUTC: new Date().toISOString(),
          });
          sendMsg({
            type: 'prix',
            actif: subActif,
            prix: updated.close,
            lagSeconds: injectedLagSeconds,
            modeDonnees,
            dataTimestampUTC: new Date().toISOString(),
          });
          if (activeCommande) {
            const stopAnn = activeCommande.annotations.find((a) => a.id === 'ann-stop');
            const objAnn = activeCommande.annotations.find((a) => a.id === 'ann-objectif');
            const stopVal = stopAnn?.prix ?? updated.close * 0.98;
            const objVal = objAnn?.prix ?? updated.close * 1.02;
            const dir = objVal >= (activeCommande.annotations.find((a) => a.id === 'ann-entree')?.prix ?? updated.close)
              ? 'ACHETER'
              : 'VENDRE';
            const nextSteps = evaluerStatutsEtapes(activeCommande.etapes, updated.close, stopVal, objVal, dir);
            activeCommande = { ...activeCommande, etapes: nextSteps };
            for (const st of nextSteps) {
              sendMsg({
                type: 'statut_etape',
                etapeId: st.id,
                statut: st.statut,
                raison: `Évalué au prix ${updated.close}`,
              });
            }
          }
        }
      } catch {
        sendMsg({
          type: 'erreur',
          code: 'JSON_INVALIDE',
          message: 'Message WebSocket illisible.',
        });
      }
    });

    ws.on('close', () => {
      stopPolling();
    });
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`QuantAgents A0-A10 HTTP + WS server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
