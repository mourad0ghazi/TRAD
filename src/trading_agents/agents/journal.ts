import { CalibrationPoint, JournalDecision } from '../types.ts';

export interface JournalStats {
  totalDecisions: number;
  decisionsCloturees: number;
  tauxReussitePct: number;
  esperanceReellePct: number;
  resultatCumuleMontant: number;
  drawdownMaxReelPct: number;
  ecartMoyenPrevuReelPct: number;
  calibration: CalibrationPoint[];
}

export function calculerStatistiquesJournal(decisions: JournalDecision[]): JournalStats {
  const closed = decisions
    .filter((d) => d.statutCloture === 'CLOTUREE' && typeof d.resultatReelPct === 'number')
    .sort((a, b) => Date.parse(a.dateClotureUTC || a.dateUTC) - Date.parse(b.dateClotureUTC || b.dateUTC));

  if (closed.length === 0) {
    return {
      totalDecisions: decisions.length,
      decisionsCloturees: 0,
      tauxReussitePct: 0,
      esperanceReellePct: 0,
      resultatCumuleMontant: 0,
      drawdownMaxReelPct: 0,
      ecartMoyenPrevuReelPct: 0,
      calibration: [],
    };
  }

  let wins = 0;
  let sumPct = 0;
  let sumMontant = 0;
  let sumEcart = 0;
  let equity = 100;
  let peak = 100;
  let maxDd = 0;

  for (const d of closed) {
    const r = d.resultatReelPct || 0;
    const m = d.resultatReelMontant || 0;
    if (r > 0) wins++;
    sumPct += r;
    sumMontant += m;
    sumEcart += r - d.esperancePrevuePct;
    equity *= 1 + r / 100;
    if (equity > peak) peak = equity;
    const dd = ((peak - equity) / peak) * 100;
    if (dd > maxDd) maxDd = dd;
  }

  const tranches = [
    { label: '< 60 %', min: 0, max: 60 },
    { label: '60–70 %', min: 60, max: 70 },
    { label: '70–80 %', min: 70, max: 80 },
    { label: '80–100 %', min: 80, max: 101 },
  ];

  const calibration: CalibrationPoint[] = tranches
    .map((t) => {
      const items = closed.filter((d) => d.confiancePct >= t.min && d.confiancePct < t.max);
      if (items.length === 0) return null;
      const avgConf = items.reduce((s, x) => s + x.confiancePct, 0) / items.length;
      const winRate = (items.filter((x) => (x.resultatReelPct || 0) > 0).length / items.length) * 100;
      return {
        tranche: t.label,
        confianceMoyennePct: Number(avgConf.toFixed(1)),
        tauxReussiteReelPct: Number(winRate.toFixed(1)),
        nombreDecisions: items.length,
      };
    })
    .filter((x): x is CalibrationPoint => x !== null);

  return {
    totalDecisions: decisions.length,
    decisionsCloturees: closed.length,
    tauxReussitePct: Number(((wins / closed.length) * 100).toFixed(1)),
    esperanceReellePct: Number((sumPct / closed.length).toFixed(2)),
    resultatCumuleMontant: Number(sumMontant.toFixed(2)),
    drawdownMaxReelPct: Number(maxDd.toFixed(2)),
    ecartMoyenPrevuReelPct: Number((sumEcart / closed.length).toFixed(2)),
    calibration,
  };
}
