import { TECHNICAL_WEIGHTS } from '../config/settings.ts';
import {
  JeuDonnees,
  ParametresAnalyse,
  RapportAgent,
  RegimeMarche,
  RegimeVolatilite,
  VerdictAgent,
} from '../types.ts';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function sma(values: number[], period: number): number {
  const n = Math.min(period, values.length);
  if (n === 0) return 0;
  let sum = 0;
  for (let i = values.length - n; i < values.length; i++) sum += values[i];
  return sum / n;
}

function emaSeries(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const res = [values[0]];
  for (let i = 1; i < values.length; i++) {
    res.push(values[i] * k + res[i - 1] * (1 - k));
  }
  return res;
}

function computeRSI(closes: number[], period = 14): number {
  if (closes.length <= period) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  if (losses === 0) return gains === 0 ? 50 : 100;
  const rs = gains / losses;
  return 100 - 100 / (1 + rs);
}

function computeATR(highs: number[], lows: number[], closes: number[], period = 14): number {
  if (closes.length < 2) return 0;
  const trs: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    const tr = Math.max(
      highs[i] - lows[i],
      Math.abs(highs[i] - closes[i - 1]),
      Math.abs(lows[i] - closes[i - 1])
    );
    trs.push(tr);
  }
  return sma(trs, period);
}

/**
 * Agent A2 — Analyste Technique :
 * Travaille exclusivement sur JeuDonnees déjà tronqué par A1 (aucun accès réseau).
 */
export function executerAnalysteTechnique(
  donnees: JeuDonnees,
  parametres: ParametresAnalyse
): RapportAgent {
  const t0 = performance.now();
  const bars = donnees.bars;

  if (bars.length < 30) {
    return {
      id: 'A2',
      nom: 'Analyste Technique',
      verdict: 'NEUTRE',
      score: 0,
      confiance: 0.1,
      explications: ["Nombre de bougies insuffisant (< 30) pour calculer les indicateurs techniques fiables."],
      hypotheses: ["Utilisation d'une série historique tronquée à l'instant de décision."],
      limites: ["Historique trop court pour SMA 50/200."],
      metriques: { bougies: bars.length },
      dureeMs: Number((performance.now() - t0).toFixed(2)),
      statut: 'DEGRADE',
    };
  }

  const closes = bars.map((b) => b.close);
  const highs = bars.map((b) => b.high);
  const lows = bars.map((b) => b.low);
  const lastPrice = closes[closes.length - 1];

  // 1. Tendance : Moyennes mobiles 20 / 50 / 200 et pentes
  const ma20 = sma(closes, 20);
  const ma50 = sma(closes, 50);
  const ma200 = sma(closes, Math.min(200, closes.length));
  const ma20Prev = sma(closes.slice(0, -5), 20);
  const penteMA20Pct = ma20Prev > 0 ? ((ma20 - ma20Prev) / ma20Prev) * 100 : 0;

  let trendScore = 0;
  if (lastPrice > ma20) trendScore += 0.35;
  else trendScore -= 0.35;
  if (ma20 > ma50) trendScore += 0.35;
  else trendScore -= 0.35;
  if (lastPrice > ma200) trendScore += 0.15;
  else trendScore -= 0.15;
  trendScore += clamp(penteMA20Pct * 0.25, -0.15, 0.15);
  trendScore = clamp(trendScore, -1, 1);

  // 2. Momentum : RSI(14), MACD(12,26,9), ROC(12)
  const rsi14 = computeRSI(closes, 14);
  let rsiScore = 0;
  if (parametres.style === 'RETOUR_MOYENNE') {
    // En retour à la moyenne, RSI < 30 est acheteur, > 70 vendeur
    rsiScore = rsi14 < 30 ? 0.8 : rsi14 > 70 ? -0.8 : clamp((50 - rsi14) / 40, -0.5, 0.5);
  } else {
    // En tendance / mixte, RSI > 55 haussier mais suracheté > 78 modéré
    rsiScore = rsi14 > 78 ? 0.2 : rsi14 < 22 ? -0.2 : clamp((rsi14 - 50) / 25, -1, 1);
  }

  const ema12 = emaSeries(closes, 12);
  const ema26 = emaSeries(closes, 26);
  const macdLine = ema12.map((v, i) => v - ema26[i]);
  const signalLine = emaSeries(macdLine, 9);
  const macdHist = macdLine[macdLine.length - 1] - signalLine[signalLine.length - 1];
  const macdScore = clamp((macdHist / Math.max(1e-9, lastPrice * 0.005)), -1, 1);

  const rocPeriod = 12;
  const roc12 =
    closes.length > rocPeriod
      ? ((lastPrice - closes[closes.length - 1 - rocPeriod]) / closes[closes.length - 1 - rocPeriod]) * 100
      : 0;
  const rocScore = clamp(roc12 / 4, -1, 1);

  // 3. Volatilité : ATR(14) et écart-type glissant des rendements
  const atr14 = computeATR(highs, lows, closes, 14);
  const atrPct = (atr14 / lastPrice) * 100;

  const returns: number[] = [];
  for (let i = 1; i < closes.length; i++) {
    returns.push(Math.log(closes[i] / closes[i - 1]));
  }
  const recentRet = returns.slice(-20);
  const meanRet = recentRet.reduce((a, b) => a + b, 0) / recentRet.length;
  const stdRecent = Math.sqrt(
    recentRet.reduce((s, r) => s + (r - meanRet) ** 2, 0) / Math.max(1, recentRet.length - 1)
  );
  const meanAll = returns.reduce((a, b) => a + b, 0) / Math.max(1, returns.length);
  const stdHist = Math.sqrt(
    returns.reduce((s, r) => s + (r - meanAll) ** 2, 0) / Math.max(1, returns.length - 1)
  );
  const volRatio = stdHist > 0 ? stdRecent / stdHist : 1;
  const regimeVolatilite: RegimeVolatilite =
    volRatio > 1.35 ? 'FORTE' : volRatio < 0.75 ? 'FAIBLE' : 'NORMALE';

  // 4. Supports & Résistances (pivots et plus hauts / plus bas récents sur 30 bougies)
  const lookback = Math.min(30, bars.length);
  const recentHigh = Math.max(...highs.slice(-lookback));
  const recentLow = Math.min(...lows.slice(-lookback));
  const prevBar = bars[bars.length - 2];
  const pivot = (prevBar.high + prevBar.low + prevBar.close) / 3;
  const support1 = Math.min(recentLow, 2 * pivot - prevBar.high);
  const resistance1 = Math.max(recentHigh, 2 * pivot - prevBar.low);

  // 5. Régime de marché : TENDANCE / RANGE / TRANSITION
  const spreadMA = Math.abs(ma20 - ma50) / Math.max(1e-9, ma50);
  let regimeMarche: RegimeMarche = 'TRANSITION';
  if (spreadMA > 0.008 && Math.abs(penteMA20Pct) > 0.15) {
    regimeMarche = 'TENDANCE';
  } else if (spreadMA < 0.003 && Math.abs(rsi14 - 50) < 12) {
    regimeMarche = 'RANGE';
  }

  // Score pondéré final dans [-1, +1]
  const rawScore =
    TECHNICAL_WEIGHTS.tendanceMA * trendScore +
    TECHNICAL_WEIGHTS.momentumRSI * rsiScore +
    TECHNICAL_WEIGHTS.momentumMACD * macdScore +
    TECHNICAL_WEIGHTS.momentumROC * rocScore;
  const score = clamp(Number(rawScore.toFixed(4)), -1, 1);

  // Confiance basée sur la cohérence des signaux et le régime de volatilité
  const signes = [Math.sign(trendScore), Math.sign(rsiScore), Math.sign(macdScore), Math.sign(rocScore)];
  const coherence = Math.abs(signes.reduce((a, b) => a + b, 0)) / 4;
  let confiance = 0.42 + coherence * 0.45;
  if (regimeVolatilite === 'FORTE') confiance -= 0.1;
  if (bars.length < 200) confiance -= 0.05;
  confiance = clamp(Number(confiance.toFixed(3)), 0.1, 0.95);

  const verdict: VerdictAgent = score > 0.15 ? 'HAUSSIER' : score < -0.15 ? 'BAISSIER' : 'NEUTRE';

  const explications = [
    `Régime de marché identifié : ${regimeMarche} (écart MA20/MA50 de ${(spreadMA * 100).toFixed(2)} %, pente MA20 ${penteMA20Pct >= 0 ? '+' : ''}${penteMA20Pct.toFixed(2)} %).`,
    `Momentum : RSI(14) à ${rsi14.toFixed(1)}, histogramme MACD ${macdHist >= 0 ? 'positif' : 'négatif'}, ROC(12) à ${roc12 >= 0 ? '+' : ''}${roc12.toFixed(2)} %.`,
    `Volatilité ${regimeVolatilite} : ATR(14) = ${atr14.toFixed(4)} (${atrPct.toFixed(2)} % du prix), ratio vol récente/historique = ${volRatio.toFixed(2)}x.`,
    `Niveaux clés : Support récent ${support1.toFixed(4)} · Pivot ${pivot.toFixed(4)} · Résistance ${resistance1.toFixed(4)}.`,
  ];

  const hypotheses = [
    `Pondération technique fixe : Tendance ${TECHNICAL_WEIGHTS.tendanceMA * 100} %, RSI ${TECHNICAL_WEIGHTS.momentumRSI * 100} %, MACD ${TECHNICAL_WEIGHTS.momentumMACD * 100} %, ROC ${TECHNICAL_WEIGHTS.momentumROC * 100} %.`,
    `Style de trading appliqué : ${parametres.style}.`,
  ];

  const limites = [
    bars.length < 200
      ? `Série limitée à ${bars.length} bougies (< 200), MA200 approximée sur la fenêtre disponible.`
      : `Les indicateurs retardés (MA, MACD) réagissent après le début des retournements.`,
    `Aucune donnée de carnet d'ordres (profondeur L2) incluse dans cette version.`,
  ];

  return {
    id: 'A2',
    nom: 'Analyste Technique',
    verdict,
    score,
    confiance,
    explications,
    hypotheses,
    limites,
    metriques: {
      prixDernier: Number(lastPrice.toFixed(5)),
      ma20: Number(ma20.toFixed(5)),
      ma50: Number(ma50.toFixed(5)),
      ma200: Number(ma200.toFixed(5)),
      rsi14: Number(rsi14.toFixed(2)),
      macdHist: Number(macdHist.toFixed(5)),
      roc12Pct: Number(roc12.toFixed(2)),
      atr14: Number(atr14.toFixed(5)),
      atrPct: Number(atrPct.toFixed(2)),
      volRatio: Number(volRatio.toFixed(2)),
      regimeVolatilite,
      regimeMarche,
      support1: Number(support1.toFixed(5)),
      resistance1: Number(resistance1.toFixed(5)),
      pivot: Number(pivot.toFixed(5)),
    },
    dureeMs: Number((performance.now() - t0).toFixed(2)),
    statut: 'OK',
  };
}
