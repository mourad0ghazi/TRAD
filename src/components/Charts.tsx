import React from 'react';
import { CalibrationPoint, HistogramBin, OHLCVBar, ResultatSimulation } from '../trading_agents/types.ts';

interface PriceChartProps {
  bars: OHLCVBar[];
  simulation: ResultatSimulation;
  ma20?: number;
}

export const PriceLevelsChart: React.FC<PriceChartProps> = ({ bars, simulation }) => {
  const recent = bars.slice(-80);
  if (recent.length < 2) {
    return (
      <div className="h-72 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
        Historique insuffisant pour le graphique de prix.
      </div>
    );
  }

  const paths = simulation.samplePaths.slice(0, 100);
  const bands = simulation.percentileBands || [];
  const horizonLen = simulation.horizonBarres;

  const allValues = [
    ...recent.map((b) => b.high),
    ...recent.map((b) => b.low),
    simulation.prixEntree,
    simulation.stopLoss,
    simulation.objectif,
    ...paths.flat(),
  ];

  const minP = Math.min(...allValues);
  const maxP = Math.max(...allValues);
  const pad = (maxP - minP) * 0.08 || 0.001;
  const yMin = minP - pad;
  const yMax = maxP + pad;

  const W = 760;
  const H = 290;
  const padL = 14;
  const padR = 72;
  const padT = 18;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const totalSteps = recent.length + horizonLen;
  const xOf = (idx: number) => padL + (idx / Math.max(1, totalSteps - 1)) * plotW;
  const yOf = (p: number) => padT + ((yMax - p) / Math.max(1e-9, yMax - yMin)) * plotH;

  const histPath = recent
    .map((b, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(b.close).toFixed(1)}`)
    .join(' ');

  const splitX = xOf(recent.length - 1);

  const levels = [
    { label: 'Obj', val: simulation.objectif, color: '#26a69a' },
    { label: 'Entrée', val: simulation.prixEntree, color: '#2962ff' },
    { label: 'Stop', val: simulation.stopLoss, color: '#ef5350' },
  ];

  const bandPolyP5P95 =
    bands.length > 1
      ? [
          ...bands.map((b) => `${xOf(recent.length - 1 + b.stepIndex).toFixed(1)},${yOf(b.p95).toFixed(1)}`),
          ...[...bands].reverse().map((b) => `${xOf(recent.length - 1 + b.stepIndex).toFixed(1)},${yOf(b.p5).toFixed(1)}`),
        ].join(' ')
      : '';

  const bandPolyP25P75 =
    bands.length > 1
      ? [
          ...bands.map((b) => `${xOf(recent.length - 1 + b.stepIndex).toFixed(1)},${yOf(b.p75).toFixed(1)}`),
          ...[...bands].reverse().map((b) => `${xOf(recent.length - 1 + b.stepIndex).toFixed(1)},${yOf(b.p25).toFixed(1)}`),
        ].join(' ')
      : '';

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none" role="img" aria-label="Prix historique et faisceau de 100 trajectoires">
        {/* Grille horizontale */}
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const val = yMin + f * (yMax - yMin);
          const y = yOf(val);
          return (
            <g key={f}>
              <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="currentColor" className="text-slate-200 dark:text-slate-800" strokeWidth="1" />
              <text x={W - padR + 6} y={y + 3} fontSize="10" className="fill-slate-500 dark:fill-slate-400 font-mono">
                {val > 100 ? val.toFixed(1) : val.toFixed(4)}
              </text>
            </g>
          );
        })}

        {/* Bandes des percentiles (P5-P95 et P25-P75) */}
        {bandPolyP5P95 && <polygon points={bandPolyP5P95} fill="#787b86" fillOpacity="0.12" />}
        {bandPolyP25P75 && <polygon points={bandPolyP25P75} fill="#2962ff" fillOpacity="0.12" />}

        {/* Ligne de séparation instant de décision (anti look-ahead) */}
        <line
          x1={splitX}
          x2={splitX}
          y1={padT}
          y2={H - padB}
          stroke="currentColor"
          className="text-slate-400 dark:text-slate-600"
          strokeDasharray="4 4"
          strokeWidth="1"
        />
        <text x={splitX - 4} y={padT + 10} textAnchor="end" fontSize="9" className="fill-slate-500 dark:fill-slate-400 font-mono">
          Décision
        </text>
        <text x={splitX + 5} y={padT + 10} textAnchor="start" fontSize="9" className="fill-slate-500 dark:fill-slate-400 font-mono">
          Simulation +{horizonLen}b ({paths.length} traj.)
        </text>

        {/* Faisceau de 100 trajectoires Monte Carlo */}
        {paths.map((pts, idx) => {
          const d = pts
            .map((p, k) => `${k === 0 ? 'M' : 'L'} ${xOf(recent.length - 1 + k).toFixed(1)} ${yOf(p).toFixed(1)}`)
            .join(' ');
          return (
            <path
              key={idx}
              d={d}
              fill="none"
              stroke="#787b86"
              strokeOpacity="0.18"
              strokeWidth="0.9"
            />
          );
        })}

        {/* Médiane P50 en tirets */}
        {bands.length > 1 && (
          <path
            d={bands
              .map((b, k) => `${k === 0 ? 'M' : 'L'} ${xOf(recent.length - 1 + b.stepIndex).toFixed(1)} ${yOf(b.p50).toFixed(1)}`)
              .join(' ')}
            fill="none"
            stroke="#787b86"
            strokeDasharray="4 3"
            strokeWidth="1.5"
          />
        )}

        {/* Niveaux Entrée / Stop / Objectif */}
        {levels.map((lv) => {
          const y = yOf(lv.val);
          return (
            <g key={lv.label}>
              <line
                x1={splitX}
                x2={W - padR}
                y1={y}
                y2={y}
                stroke={lv.color}
                strokeWidth="1.4"
                strokeDasharray={lv.label === 'Entrée' ? undefined : '5 3'}
              />
              <text x={W - padR + 6} y={y - 3} fontSize="9" fill={lv.color} className="font-mono font-semibold">
                {lv.label} {lv.val > 100 ? lv.val.toFixed(1) : lv.val.toFixed(4)}
              </text>
            </g>
          );
        })}

        {/* Courbe de prix historique */}
        <path d={histPath} fill="none" stroke="currentColor" className="text-slate-900 dark:text-slate-100" strokeWidth="2" />
      </svg>
    </div>
  );
};

interface HistogramProps {
  bins: HistogramBin[];
  percentiles: ResultatSimulation['percentilesPct'];
}

export const MonteCarloHistogram: React.FC<HistogramProps> = ({ bins, percentiles }) => {
  if (!bins.length) return null;

  const W = 760;
  const H = 260;
  const padL = 24;
  const padR = 24;
  const padT = 24;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const maxCount = Math.max(...bins.map((b) => b.count), 1);
  const minX = bins[0].binStartPct;
  const maxX = bins[bins.length - 1].binEndPct;
  const barW = plotW / bins.length;
  const xOfPct = (pct: number) =>
    padL + ((Math.max(minX, Math.min(maxX, pct)) - minX) / Math.max(0.01, maxX - minX)) * plotW;

  const markers = [
    { label: `P5 ${percentiles.p5}%`, val: percentiles.p5, color: '#dc2626' },
    { label: `P50 ${percentiles.p50}%`, val: percentiles.p50, color: '#0f172a' },
    { label: `P95 ${percentiles.p95}%`, val: percentiles.p95, color: '#16a34a' },
  ];

  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none" role="img" aria-label="Distribution des 100 000 scénarios Monte Carlo">
        <line x1={padL} x2={W - padR} y1={H - padB} y2={H - padB} stroke="currentColor" className="text-slate-300 dark:text-slate-700" strokeWidth="1" />

        {bins.map((bin, i) => {
          const h = (bin.count / maxCount) * plotH;
          const x = padL + i * barW;
          const y = H - padB - h;
          return (
            <rect
              key={i}
              x={x + 0.8}
              y={y}
              width={Math.max(1, barW - 1.6)}
              height={Math.max(0, h)}
              fill={bin.isLoss ? '#dc2626' : '#16a34a'}
              fillOpacity={bin.isLoss ? '0.68' : '0.72'}
              rx="1"
            />
          );
        })}

        {/* Ligne zéro */}
        {minX < 0 && maxX > 0 && (
          <line
            x1={xOfPct(0)}
            x2={xOfPct(0)}
            y1={padT}
            y2={H - padB}
            stroke="currentColor"
            className="text-slate-500 dark:text-slate-400"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
        )}

        {/* Repères P5, P50, P95 */}
        {markers.map((m, idx) => {
          const x = xOfPct(m.val);
          return (
            <g key={m.label}>
              <line x1={x} x2={x} y1={padT - 4} y2={H - padB} stroke={m.color} className={m.color === '#0f172a' ? 'dark:stroke-slate-100' : ''} strokeWidth="1.5" />
              <text
                x={x}
                y={14 + (idx % 2) * 0}
                textAnchor={x < 90 ? 'start' : x > W - 90 ? 'end' : 'middle'}
                fontSize="10"
                fill={m.color}
                className={`font-mono font-semibold ${m.color === '#0f172a' ? 'dark:fill-slate-100' : ''}`}
              >
                {m.label}
              </text>
            </g>
          );
        })}

        {/* Axe X */}
        <text x={padL} y={H - 10} fontSize="10" className="fill-slate-500 dark:fill-slate-400 font-mono">
          {minX.toFixed(1)}%
        </text>
        <text x={W / 2} y={H - 10} textAnchor="middle" fontSize="10" className="fill-slate-500 dark:fill-slate-400 font-mono">
          Rendement net après coûts (%)
        </text>
        <text x={W - padR} y={H - 10} textAnchor="end" fontSize="10" className="fill-slate-500 dark:fill-slate-400 font-mono">
          +{maxX.toFixed(1)}%
        </text>
      </svg>
    </div>
  );
};

export const CalibrationChart: React.FC<{ points: CalibrationPoint[] }> = ({ points }) => {
  const W = 520;
  const H = 220;
  const padL = 42;
  const padR = 20;
  const padT = 18;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xOf = (v: number) => padL + (v / 100) * plotW;
  const yOf = (v: number) => padT + ((100 - v) / 100) * plotH;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none" role="img" aria-label="Courbe de calibration confiance vs réalité">
      {[0, 25, 50, 75, 100].map((v) => (
        <g key={v}>
          <line x1={padL} x2={W - padR} y1={yOf(v)} y2={yOf(v)} stroke="currentColor" className="text-slate-200 dark:text-slate-800" strokeWidth="1" />
          <text x={padL - 8} y={yOf(v) + 3} textAnchor="end" fontSize="10" className="fill-slate-500 dark:fill-slate-400 font-mono">
            {v}%
          </text>
        </g>
      ))}
      {/* Diagonale calibration parfaite */}
      <line x1={xOf(0)} y1={yOf(0)} x2={xOf(100)} y2={yOf(100)} stroke="currentColor" className="text-slate-400 dark:text-slate-600" strokeDasharray="4 4" strokeWidth="1.2" />

      {points.length > 1 && (
        <path
          d={points
            .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(p.confianceMoyennePct).toFixed(1)} ${yOf(p.tauxReussiteReelPct).toFixed(1)}`)
            .join(' ')}
          fill="none"
          stroke="#2563eb"
          strokeWidth="2"
        />
      )}

      {points.map((p) => (
        <g key={p.tranche}>
          <circle cx={xOf(p.confianceMoyennePct)} cy={yOf(p.tauxReussiteReelPct)} r="4.5" fill="#2563eb" />
          <text x={xOf(p.confianceMoyennePct)} y={yOf(p.tauxReussiteReelPct) - 8} textAnchor="middle" fontSize="9" className="fill-slate-700 dark:fill-slate-300 font-mono">
            {p.tranche} (n={p.nombreDecisions})
          </text>
        </g>
      ))}

      <text x={W / 2} y={H - 8} textAnchor="middle" fontSize="10" className="fill-slate-500 dark:fill-slate-400 font-mono">
        Confiance annoncée (%) vs Taux de réussite réel (%)
      </text>
    </svg>
  );
};
