import {
  JeuDonnees,
  ParametresAnalyse,
  PercentileBandStep,
  ResultatSimulation,
  ScenarioBranch,
  WalkForwardWindow,
} from '../types.ts';

/**
 * Générateur pseudo-aléatoire déterministe Mulberry32.
 * Même seed => exactement les mêmes résultats.
 */
export function createMulberry32(seed: number): () => number {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Fonction de répartition de la loi normale centrée réduite N(0,1).
 */
export function normalCDF(x: number): number {
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const p = 0.3275911;
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x) / Math.SQRT2;
  const t = 1.0 / (1.0 + p * ax);
  const y = 1.0 - (((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t) * Math.exp(-ax * ax);
  return 0.5 * (1.0 + sign * y);
}

/**
 * Inverse de la fonction de répartition normale (approximation Acklam).
 */
export function inverseNormalCDF(p: number): number {
  if (p <= 0) return -6;
  if (p >= 1) return 6;
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
}

/**
 * Calcule le Deflated Sharpe Ratio (Bailey & López de Prado).
 * Corrige le Sharpe observé selon le nombre total d'essais (nombreEssaisTotal),
 * l'asymétrie (skewness) et l'aplatissement (kurtosis).
 */
export function calculerDeflatedSharpeRatio(
  sharpeObserve: number,
  nombreEssaisTotal: number,
  longueurEchantillon: number,
  skewness = 0,
  kurtosis = 3
): number {
  const nTrials = Math.max(1, nombreEssaisTotal);
  const t = Math.max(10, longueurEchantillon);
  if (nTrials === 1) {
    return Number(normalCDF(sharpeObserve).toFixed(4));
  }
  const gamma = 0.5772156649;
  const z1 = inverseNormalCDF(1 - 1 / nTrials);
  const z2 = inverseNormalCDF(1 - 1 / (nTrials * Math.E));
  const expectedMaxSR = ((1 - gamma) * z1 + gamma * z2) * 0.5;

  const denomSq = Math.max(
    1e-6,
    1 - skewness * sharpeObserve + ((kurtosis - 1) / 4) * sharpeObserve * sharpeObserve
  );
  const zStat = ((sharpeObserve - expectedMaxSR) * Math.sqrt(t - 1)) / Math.sqrt(denomSq);
  return Number(normalCDF(zStat).toFixed(4));
}

function executerWalkForward(closes: number[], direction: 'ACHETER' | 'VENDRE'): WalkForwardWindow[] {
  const windows: WalkForwardWindow[] = [];
  if (closes.length < 90) return windows;
  const segLen = Math.floor(closes.length / 3);
  for (let w = 0; w < 3; w++) {
    const start = w * Math.floor((closes.length - segLen) / 2);
    const slice = closes.slice(start, start + segLen);
    if (slice.length < 30) continue;
    const trainEnd = Math.floor(slice.length * 0.5);
    const valEnd = Math.floor(slice.length * 0.75);
    const train = slice.slice(0, trainEnd);
    const val = slice.slice(trainEnd, valEnd);
    const test = slice.slice(valEnd); // Test final strictement isolé

    const calcPct = (arr: number[]) => {
      if (arr.length < 2) return 0;
      const raw = ((arr[arr.length - 1] - arr[0]) / arr[0]) * 100;
      return direction === 'ACHETER' ? raw : -raw;
    };

    const testReturns: number[] = [];
    for (let i = 1; i < test.length; i++) {
      const r = (test[i] - test[i - 1]) / test[i - 1];
      testReturns.push(direction === 'ACHETER' ? r : -r);
    }
    const meanT = testReturns.reduce((a, b) => a + b, 0) / Math.max(1, testReturns.length);
    const stdT = Math.sqrt(
      testReturns.reduce((s, r) => s + (r - meanT) ** 2, 0) / Math.max(1, testReturns.length - 1)
    );
    const sharpeTest = stdT > 1e-9 ? (meanT / stdT) * Math.sqrt(252) : 0;

    windows.push({
      fenetre: w + 1,
      trainRendementPct: Number(calcPct(train).toFixed(2)),
      valRendementPct: Number(calcPct(val).toFixed(2)),
      testRendementPct: Number(calcPct(test).toFixed(2)),
      sharpeTest: Number(sharpeTest.toFixed(2)),
    });
  }
  return windows;
}

/**
 * Agent A5 — Simulateur Monte Carlo vectorisé (100 000 scénarios par défaut) + Moteur de coûts + Validation.
 */
export function executerSimulateurMonteCarlo(
  donnees: JeuDonnees,
  parametres: ParametresAnalyse,
  directionCandidate: 'ACHETER' | 'VENDRE',
  prixEntree: number,
  stopLoss: number,
  objectif: number,
  nombreEssaisTotal: number
): ResultatSimulation {
  const t0 = performance.now();
  const closes = donnees.bars.map((b) => b.close);
  const returns = new Float64Array(Math.max(1, closes.length - 1));
  for (let i = 1; i < closes.length; i++) {
    returns[i - 1] = Math.log(closes[i] / closes[i - 1]);
  }

  let meanRet = 0;
  for (let i = 0; i < returns.length; i++) meanRet += returns[i];
  meanRet /= returns.length;

  let varRet = 0;
  for (let i = 0; i < returns.length; i++) varRet += (returns[i] - meanRet) ** 2;
  varRet /= Math.max(1, returns.length - 1);
  const sigma = Math.sqrt(varRet);

  const N = parametres.nombreScenarios;
  const H = parametres.horizonBarres;
  const rand = createMulberry32(parametres.seed);

  // Coûts de transaction (appliqués à l'entrée ET à la sortie)
  const commFrac = parametres.couts.commissionPct / 100;
  const halfSpreadFrac = (parametres.couts.spreadBps / 10000) * 0.5;
  const maxSlipFrac = parametres.couts.slippageMaxBps / 10000;
  const dailyFinFrac = parametres.couts.financementJournalierPct / 100;
  const daysPerBar = parametres.intervalle === '1h' ? 1 / 24 : parametres.intervalle === '4h' ? 4 / 24 : 1;

  const blockSize = 5;
  const maxStartIdx = Math.max(1, returns.length - blockSize);

  const netPnlPctArr = new Float64Array(N);
  const maxDdPctArr = new Float64Array(N);
  const barsHeldArr = new Float64Array(N);
  let countTarget = 0;
  let countStop = 0;
  let countHorizon = 0;
  let countLoss = 0;
  let sumWins = 0;
  let countWins = 0;
  let sumLosses = 0;
  let countLossesOnly = 0;
  let totalCostFracSum = 0;

  // Faisceau de 100 trajectoires représentatives pour affichage graphique & bandes de percentiles
  const samplePaths: number[][] = [];
  const targetSamplePaths = Math.min(N, 100);
  const sampleStep = Math.max(1, Math.floor(N / targetSamplePaths));

  // Paramètres GARCH(1,1)
  const omega = varRet * 0.08;
  const alpha = 0.12;
  const beta = 0.8;

  const isLong = directionCandidate === 'ACHETER';
  const positionFractionOfRisk =
    Math.abs(prixEntree - stopLoss) > 1e-9
      ? Math.min(1, (parametres.risqueParTradePct / 100) / (Math.abs(prixEntree - stopLoss) / prixEntree))
      : 1;
  const effectiveWeight = parametres.interditLevier ? Math.min(1, positionFractionOfRisk) : positionFractionOfRisk;

  for (let s = 0; s < N; s++) {
    const entrySlip = rand() * maxSlipFrac;
    const entryCostFrac = commFrac + halfSpreadFrac + entrySlip;
    const effectiveEntry = isLong ? prixEntree * (1 + entryCostFrac) : prixEntree * (1 - entryCostFrac);

    let price = prixEntree;
    let peakEquity = 1.0;
    let maxDd = 0;
    let exitPrice = prixEntree;
    let exited = false;
    let barsHeld = H;
    let garchVar = varRet;

    const recordSample = s % sampleStep === 0 && samplePaths.length < 100;
    const pathPts = recordSample ? [prixEntree] : null;

    let blockIdx = Math.floor(rand() * maxStartIdx);
    let blockOffset = 0;

    for (let b = 0; b < H; b++) {
      let logRet = 0;
      if (parametres.modeleSimulation === 'BLOCK_BOOTSTRAP') {
        if (blockOffset >= blockSize) {
          blockIdx = Math.floor(rand() * maxStartIdx);
          blockOffset = 0;
        }
        logRet = returns[(blockIdx + blockOffset) % returns.length];
        blockOffset++;
      } else {
        if (parametres.modeleSimulation === 'GBM' && sigma < 1e-12) {
          // GBM à volatilité nulle -> prix théorique déterministe exact S0 * exp(mu * t)
          logRet = meanRet;
        } else {
          // Box-Muller
          const u1 = Math.max(1e-9, rand());
          const u2 = rand();
          const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
          if (parametres.modeleSimulation === 'GBM') {
            logRet = meanRet - 0.5 * varRet + sigma * z;
          } else {
            // GARCH(1,1)
            const eps = Math.sqrt(Math.max(1e-12, garchVar)) * z;
            logRet = meanRet + eps;
            garchVar = omega + alpha * eps * eps + beta * garchVar;
          }
        }
      }

      price = price * Math.exp(logRet);
      if (pathPts) pathPts.push(Number(price.toFixed(5)));

      if (!exited) {
        // Suivi drawdown intra-trade
        const markRaw = isLong ? (price - effectiveEntry) / effectiveEntry : (effectiveEntry - price) / effectiveEntry;
        const eq = 1 + markRaw * effectiveWeight;
        if (eq > peakEquity) peakEquity = eq;
        const dd = (peakEquity - eq) / peakEquity;
        if (dd > maxDd) maxDd = dd;

        // Vérification stop / objectif (premier événement atteint)
        if (isLong) {
          if (price <= stopLoss) {
            exitPrice = stopLoss;
            exited = true;
            barsHeld = b + 1;
            countStop++;
          } else if (price >= objectif) {
            exitPrice = objectif;
            exited = true;
            barsHeld = b + 1;
            countTarget++;
          }
        } else {
          if (price >= stopLoss) {
            exitPrice = stopLoss;
            exited = true;
            barsHeld = b + 1;
            countStop++;
          } else if (price <= objectif) {
            exitPrice = objectif;
            exited = true;
            barsHeld = b + 1;
            countTarget++;
          }
        }
      }
    }

    if (pathPts) samplePaths.push(pathPts);

    if (!exited) {
      exitPrice = price;
      countHorizon++;
    }

    const exitSlip = rand() * maxSlipFrac;
    const exitCostFrac = commFrac + halfSpreadFrac + exitSlip;
    const financingCostFrac = dailyFinFrac * barsHeld * daysPerBar;
    const effectiveExit = isLong ? exitPrice * (1 - exitCostFrac) : exitPrice * (1 + exitCostFrac);

    const grossTradeRet = isLong
      ? (effectiveExit - effectiveEntry) / effectiveEntry
      : (effectiveEntry - effectiveExit) / effectiveEntry;
    const netTradeRet = (grossTradeRet - financingCostFrac) * effectiveWeight;
    const netTradePct = netTradeRet * 100;

    totalCostFracSum += (entryCostFrac + exitCostFrac + financingCostFrac) * effectiveWeight;
    netPnlPctArr[s] = netTradePct;
    maxDdPctArr[s] = maxDd * 100;
    barsHeldArr[s] = barsHeld;

    if (netTradePct < 0) {
      countLoss++;
      sumLosses += Math.abs(netTradePct);
      countLossesOnly++;
    } else if (netTradePct > 0) {
      sumWins += netTradePct;
      countWins++;
    }
  }

  // Tri vectorisé pour calcul exact des percentiles
  const sortedPnl = Float64Array.from(netPnlPctArr).sort();
  const sortedDd = Float64Array.from(maxDdPctArr).sort();
  const sortedBars = Float64Array.from(barsHeldArr).sort();

  const pctAt = (arr: Float64Array, q: number) => arr[Math.min(arr.length - 1, Math.max(0, Math.floor(q * (arr.length - 1))))];

  let sumPnl = 0;
  let sumDd = 0;
  for (let i = 0; i < N; i++) {
    sumPnl += netPnlPctArr[i];
    sumDd += maxDdPctArr[i];
  }
  const meanPnlPct = sumPnl / N;

  // Moments pour Sharpe & Deflated Sharpe Ratio
  let m2 = 0;
  let m3 = 0;
  let m4 = 0;
  for (let i = 0; i < N; i++) {
    const d = netPnlPctArr[i] - meanPnlPct;
    const d2 = d * d;
    m2 += d2;
    m3 += d2 * d;
    m4 += d2 * d2;
  }
  const variancePnl = m2 / Math.max(1, N - 1);
  const stdPnl = Math.sqrt(variancePnl);
  const skewness = stdPnl > 1e-9 ? m3 / N / stdPnl ** 3 : 0;
  const kurtosis = stdPnl > 1e-9 ? m4 / N / stdPnl ** 4 : 3;

  const tradesPerYear = Math.max(4, Math.round(252 / Math.max(1, H * daysPerBar)));
  const sharpeBrut = stdPnl > 1e-9 ? (meanPnlPct / stdPnl) * Math.sqrt(Math.min(52, tradesPerYear)) : 0;
  const deflatedSharpe = calculerDeflatedSharpeRatio(
    sharpeBrut,
    nombreEssaisTotal,
    Math.min(250, closes.length),
    skewness,
    kurtosis
  );

  // Construction de l'histogramme (36 classes entre P1 et P99)
  const hMin = pctAt(sortedPnl, 0.01);
  const hMax = Math.max(hMin + 0.1, pctAt(sortedPnl, 0.99));
  const numBins = 36;
  const binWidth = (hMax - hMin) / numBins;
  const counts = new Int32Array(numBins);
  for (let i = 0; i < N; i++) {
    const idx = Math.min(numBins - 1, Math.max(0, Math.floor((netPnlPctArr[i] - hMin) / binWidth)));
    counts[idx]++;
  }
  const histogramme = Array.from({ length: numBins }, (_, i) => {
    const binStartPct = Number((hMin + i * binWidth).toFixed(2));
    const binEndPct = Number((hMin + (i + 1) * binWidth).toFixed(2));
    return {
      binStartPct,
      binEndPct,
      count: counts[i],
      isLoss: binEndPct <= 0,
    };
  });

  const avgWin = countWins > 0 ? sumWins / countWins : 0;
  const avgLoss = countLossesOnly > 0 ? sumLosses / countLossesOnly : 0;
  const ratioGainPerteMoyen = avgLoss > 1e-9 ? avgWin / avgLoss : avgWin > 0 ? 2.0 : 0;

  const benchmarkBuyHoldPct =
    closes.length > H
      ? ((closes[closes.length - 1] - closes[Math.max(0, closes.length - 1 - H)]) /
          closes[Math.max(0, closes.length - 1 - H)]) *
        100
      : 0;

  const computeTimeMs = Number((performance.now() - t0).toFixed(1));

  // Bandes de percentiles par barre (à partir du faisceau de 100 trajectoires)
  const percentileBands: PercentileBandStep[] = [];
  for (let stepIndex = 0; stepIndex <= H; stepIndex++) {
    const vals = samplePaths.map((p) => p[stepIndex] ?? prixEntree).sort((a, b) => a - b);
    const pick = (q: number) => vals[Math.min(vals.length - 1, Math.max(0, Math.floor(q * (vals.length - 1))))] ?? prixEntree;
    percentileBands.push({
      stepIndex,
      p5: Number(pick(0.05).toFixed(5)),
      p25: Number(pick(0.25).toFixed(5)),
      p50: Number(pick(0.5).toFixed(5)),
      p75: Number(pick(0.75).toFixed(5)),
      p95: Number(pick(0.95).toFixed(5)),
    });
  }

  // Arbre de scénarios à 3 branches (probabilités strictement dérivées des N scénarios)
  const neutralBandPct = 0.25;
  let bullCount = 0;
  let neutralCount = 0;
  let bearCount = 0;
  for (let i = 0; i < N; i++) {
    const r = netPnlPctArr[i];
    if (r > neutralBandPct) bullCount++;
    else if (r < -neutralBandPct) bearCount++;
    else neutralCount++;
  }
  const pBull = Number(((bullCount / N) * 100).toFixed(1));
  const pBear = Number(((bearCount / N) * 100).toFixed(1));
  const pNeutre = Number(Math.max(0, 100 - pBull - pBear).toFixed(1));

  const p75Ret = pctAt(sortedPnl, 0.75);
  const p50Ret = pctAt(sortedPnl, 0.5);
  const p25Ret = pctAt(sortedPnl, 0.25);

  const arbreScenarios: ScenarioBranch[] = [
    {
      branche: 'HAUSSIER',
      probabilitePct: pBull,
      ciblePrix: Number((isLong ? Math.max(objectif, prixEntree * (1 + Math.max(0.002, p75Ret / 100))) : stopLoss).toFixed(5)),
      rendementMedianPct: Number(p75Ret.toFixed(2)),
      conditionInvalidation: isLong
        ? `Invalidé si le prix passe sous ${stopLoss}.`
        : `Invalidé si le prix dépasse ${objectif}.`,
      sourceAgent: 'A5',
    },
    {
      branche: 'NEUTRE',
      probabilitePct: pNeutre,
      ciblePrix: Number((prixEntree * (1 + p50Ret / 100)).toFixed(5)),
      rendementMedianPct: Number(p50Ret.toFixed(2)),
      conditionInvalidation: `Sortie du canal [${Math.min(stopLoss, objectif)}, ${Math.max(stopLoss, objectif)}].`,
      sourceAgent: 'A5',
    },
    {
      branche: 'BAISSIER',
      probabilitePct: pBear,
      ciblePrix: Number((isLong ? stopLoss : Math.min(objectif, prixEntree * (1 - Math.max(0.002, Math.abs(p25Ret) / 100)))).toFixed(5)),
      rendementMedianPct: Number(p25Ret.toFixed(2)),
      conditionInvalidation: isLong
        ? `Invalidé si le prix dépasse durablement ${objectif}.`
        : `Invalidé si le prix franchit ${stopLoss}.`,
      sourceAgent: 'A5',
    },
  ];

  return {
    scenariosCount: N,
    horizonBarres: H,
    computeTimeMs,
    seed: parametres.seed,
    modele: parametres.modeleSimulation,
    directionSimulee: directionCandidate,
    prixEntree: Number(prixEntree.toFixed(5)),
    stopLoss: Number(stopLoss.toFixed(5)),
    objectif: Number(objectif.toFixed(5)),
    percentilesPct: {
      p5: Number(pctAt(sortedPnl, 0.05).toFixed(2)),
      p25: Number(pctAt(sortedPnl, 0.25).toFixed(2)),
      p50: Number(pctAt(sortedPnl, 0.5).toFixed(2)),
      p75: Number(pctAt(sortedPnl, 0.75).toFixed(2)),
      p95: Number(pctAt(sortedPnl, 0.95).toFixed(2)),
    },
    esperanceNetteMontant: Number(((meanPnlPct / 100) * parametres.capital).toFixed(2)),
    esperanceNettePct: Number(meanPnlPct.toFixed(3)),
    probabilitePertePct: Number(((countLoss / N) * 100).toFixed(2)),
    probabiliteObjectifAvantStopPct: Number(((countTarget / N) * 100).toFixed(2)),
    probabiliteStopAvantObjectifPct: Number(((countStop / N) * 100).toFixed(2)),
    probabiliteFinHorizonPct: Number(((countHorizon / N) * 100).toFixed(2)),
    ratioGainPerteMoyen: Number(ratioGainPerteMoyen.toFixed(2)),
    drawdownMaxMedianPct: Number(pctAt(sortedDd, 0.5).toFixed(2)),
    drawdownMaxMoyenPct: Number((sumDd / N).toFixed(2)),
    drawdownMaxP95Pct: Number(pctAt(sortedDd, 0.95).toFixed(2)),
    dureeMedianeBarres: Number(pctAt(sortedBars, 0.5).toFixed(0)),
    sharpeBrut: Number(sharpeBrut.toFixed(3)),
    deflatedSharpe,
    nombreEssaisTotal,
    coutMoyenParTradeMontant: Number(((totalCostFracSum / N) * parametres.capital).toFixed(2)),
    benchmarkBuyHoldPct: Number(benchmarkBuyHoldPct.toFixed(2)),
    walkForward: executerWalkForward(closes, directionCandidate),
    histogramme,
    arbreScenarios,
    percentileBands,
    samplePaths,
  };
}
