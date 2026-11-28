import { DEFAULT_MACRO_CSV } from '../config/settings.ts';
import { JeuDonnees, ParametresAnalyse, RapportAgent, VerdictAgent } from '../types.ts';

export interface MacroEvent {
  dateISO: string;
  evenement: string;
  impact: 'FORT' | 'MOYEN' | 'FAIBLE';
  devise: string;
}

export function parseMacroCsv(csvText: string): MacroEvent[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length <= 1) return [];

  const events: MacroEvent[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    if (cols.length < 3) continue;
    const ts = Date.parse(cols[0]);
    if (Number.isNaN(ts)) continue;
    const rawImpact = (cols[2] || 'MOYEN').toUpperCase();
    const impact: 'FORT' | 'MOYEN' | 'FAIBLE' =
      rawImpact.includes('FORT') || rawImpact.includes('HIGH')
        ? 'FORT'
        : rawImpact.includes('FAIBLE') || rawImpact.includes('LOW')
        ? 'FAIBLE'
        : 'MOYEN';
    events.push({
      dateISO: new Date(ts).toISOString(),
      evenement: cols[1] || 'Événement macro',
      impact,
      devise: (cols[3] || 'USD').toUpperCase(),
    });
  }
  return events;
}

function pearsonCorrelation(x: number[], y: number[]): number | null {
  const n = Math.min(x.length, y.length);
  if (n < 10) return null;
  const xs = x.slice(-n);
  const ys = y.slice(-n);
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < n; i++) {
    const vx = xs[i] - mx;
    const vy = ys[i] - my;
    num += vx * vy;
    dx += vx * vx;
    dy += vy * vy;
  }
  const denom = Math.sqrt(dx * dy);
  return denom > 1e-12 ? num / denom : 0;
}

/**
 * Agent A3 — Analyste Macro :
 * - Lit la source calendrier CSV locale (extensible API)
 * - Détecte les événements majeurs dans les 24 h autour de l'instant de décision et réduit la confiance
 * - Calcule la corrélation glissante avec l'actif de référence (benchmark)
 */
export function executerAnalysteMacro(
  donnees: JeuDonnees,
  parametres: ParametresAnalyse
): RapportAgent {
  const t0 = performance.now();
  const csv = parametres.macroCsvCustom ?? DEFAULT_MACRO_CSV;
  const events = parseMacroCsv(csv);
  const decisionMs = Date.parse(parametres.decisionTimestamp);
  const windowMs = 24 * 3600_000;

  // Événements programmés dans la fenêtre [-6h, +24h] autour de la décision
  const evenementsProches = events.filter((ev) => {
    const evMs = Date.parse(ev.dateISO);
    return evMs >= decisionMs - 6 * 3600_000 && evMs <= decisionMs + windowMs;
  });
  const evenementsForts = evenementsProches.filter((e) => e.impact === 'FORT');

  // Corrélation glissante (30 dernières bougies alignées par timestamp)
  const benchMap = new Map<string, number>();
  for (let i = 1; i < donnees.benchmarkBars.length; i++) {
    const prev = donnees.benchmarkBars[i - 1];
    const curr = donnees.benchmarkBars[i];
    if (prev.close > 0) {
      benchMap.set(curr.timestamp.slice(0, 13), Math.log(curr.close / prev.close));
    }
  }

  const assetRet: number[] = [];
  const benchRet: number[] = [];
  for (let i = 1; i < donnees.bars.length; i++) {
    const prev = donnees.bars[i - 1];
    const curr = donnees.bars[i];
    const bVal = benchMap.get(curr.timestamp.slice(0, 13));
    if (bVal !== undefined && prev.close > 0) {
      assetRet.push(Math.log(curr.close / prev.close));
      benchRet.push(bVal);
    }
  }

  const correlation = pearsonCorrelation(assetRet.slice(-30), benchRet.slice(-30));
  const benchPerf20 =
    donnees.benchmarkBars.length >= 21
      ? ((donnees.benchmarkBars[donnees.benchmarkBars.length - 1].close -
          donnees.benchmarkBars[donnees.benchmarkBars.length - 21].close) /
          donnees.benchmarkBars[donnees.benchmarkBars.length - 21].close) *
        100
      : 0;

  // Score macro basé sur la tendance de l'actif de référence pondérée par la corrélation
  let score = 0;
  if (correlation !== null) {
    const directionBench = Math.max(-1, Math.min(1, benchPerf20 / 3));
    score = directionBench * correlation * 0.7;
  }
  score = Math.max(-1, Math.min(1, Number(score.toFixed(4))));

  // Confiance réduite si événements majeurs imminents ou calendrier vide
  let confiance = events.length === 0 ? 0.3 : 0.68;
  if (evenementsForts.length > 0) {
    confiance = Math.max(0.25, confiance - 0.2 * evenementsForts.length);
  } else if (evenementsProches.length > 0) {
    confiance = Math.max(0.35, confiance - 0.1);
  }
  if (correlation === null) {
    confiance = Math.max(0.25, confiance - 0.15);
  }
  confiance = Number(confiance.toFixed(3));

  const verdict: VerdictAgent = score > 0.12 ? 'HAUSSIER' : score < -0.12 ? 'BAISSIER' : 'NEUTRE';

  const explications: string[] = [
    evenementsForts.length > 0
      ? `Alerte calendrier : ${evenementsForts.length} événement(s) à fort impact dans les 24 h (${evenementsForts
          .map((e) => `${e.evenement} [${e.devise}]`)
          .join(', ')}). Confiance macro réduite.`
      : `Aucun événement macroéconomique majeur (impact FORT) détecté dans la fenêtre des 24 h.`,
    correlation !== null
      ? `Corrélation glissante (30 bougies) avec ${parametres.benchmarkActif} : ${correlation.toFixed(2)} (variation benchmark 20p : ${benchPerf20 >= 0 ? '+' : ''}${benchPerf20.toFixed(2)} %).`
      : `Données insuffisantes pour calculer la corrélation glissante avec ${parametres.benchmarkActif}.`,
  ];

  const hypotheses = [
    `Source calendrier CSV locale (${events.length} événement(s) chargés) — architecture prête pour connecteur API macro.`,
    `Seules les dates programmées du calendrier sont lues (aucun chiffre publié postérieur à ${parametres.decisionTimestamp}).`,
  ];

  const limites = [
    `Les annonces imprévues (banques centrales d'urgence, chocs géopolitiques) ne figurent pas dans un calendrier statique.`,
    correlation === null
      ? `Alignement horaire insuffisant avec le benchmark ${parametres.benchmarkActif}.`
      : `La corrélation historique peut se rompre brusquement lors d'une publication macro majeure.`,
  ];

  return {
    id: 'A3',
    nom: 'Analyste Macro',
    verdict,
    score,
    confiance,
    explications,
    hypotheses,
    limites,
    metriques: {
      evenements24h: evenementsProches.length,
      evenementsForts24h: evenementsForts.length,
      correlationBenchmark: correlation !== null ? Number(correlation.toFixed(3)) : 'N/A',
      benchmarkVariation20pPct: Number(benchPerf20.toFixed(2)),
      evenementsCalendrierTotal: events.length,
    },
    dureeMs: Number((performance.now() - t0).toFixed(2)),
    statut: events.length === 0 ? 'DEGRADE' : 'OK',
  };
}
