import React, { useState } from 'react';
import { Langue, RapportFinal } from '../trading_agents/types.ts';
import { MonteCarloHistogram, PriceLevelsChart } from './Charts.tsx';

interface ResultViewProps {
  lang: Langue;
  rapport: RapportFinal | null;
  onGoConfig: () => void;
}

interface DecisionSuiteResult {
  total: number;
  reussis: number;
  tests: Array<{ nom: string; passe: boolean; detail: string }>;
}

export const ResultView: React.FC<ResultViewProps> = ({ lang, rapport, onGoConfig }) => {
  const [suiteRes, setSuiteRes] = useState<DecisionSuiteResult | null>(null);
  const [runningSuite, setRunningSuite] = useState(false);

  const runDecisionSuite = async () => {
    setRunningSuite(true);
    try {
      const resp = await fetch('/api/tests/run-decision-suite', { method: 'POST' });
      setSuiteRes(await resp.json());
    } finally {
      setRunningSuite(false);
    }
  };

  if (!rapport) {
    return (
      <div className="space-y-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-12 text-center space-y-4">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            {lang === 'fr' ? 'Aucun rapport disponible' : 'No analysis report available'}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {lang === 'fr'
              ? 'Configurez vos paramètres et lancez le pipeline A0–A10 pour générer le faisceau de 100 trajectoires, l’arbre de scénarios et la décision auditée.'
              : 'Configure your parameters and run the A0–A10 pipeline to generate the 100-trajectory fan, scenario tree, and audited decision.'}
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={onGoConfig}
              className="px-4 py-2 text-sm font-medium rounded-md bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 transition-colors"
            >
              {lang === 'fr' ? 'Configurer une analyse' : 'Configure Analysis'}
            </button>
            <button
              type="button"
              disabled={runningSuite}
              onClick={runDecisionSuite}
              className="px-4 py-2 text-sm font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              {runningSuite ? 'Tests B7…' : 'Tests moteur de décision (sans réseau)'}
            </button>
          </div>
        </div>

        {suiteRes && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-3">
            <div className="flex items-baseline justify-between">
              <h3 className="text-base font-semibold">Tests moteur de décision B7</h3>
              <span className="text-sm font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                {suiteRes.reussis} / {suiteRes.total} réussis
              </span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {suiteRes.tests.map((t, idx) => (
                <div key={idx} className="py-2 flex items-start justify-between gap-3">
                  <div>
                    <div className="font-medium text-slate-900 dark:text-slate-100">{t.nom}</div>
                    <div className="font-mono text-slate-500 dark:text-slate-400 mt-0.5">{t.detail}</div>
                  </div>
                  <span className={`font-mono font-semibold ${t.passe ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}`}>
                    {t.passe ? 'PASS' : 'FAIL'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  const { simulation, risque, audit, questionsPro } = rapport;

  const decisionColors =
    rapport.decision === 'ACHETER'
      ? 'text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30'
      : rapport.decision === 'VENDRE'
      ? 'text-red-700 dark:text-red-400 border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30'
      : 'text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30';

  const handleDownloadMarkdown = () => {
    const blob = new Blob([rapport.markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rapport_${rapport.parametres.actif.replace(/[^a-zA-Z0-9]/g, '_')}_${rapport.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-8">
      {/* Bannière Décision Principale A8 */}
      <section className={`border rounded-lg p-6 ${decisionColors}`}>
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-2 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-600 dark:text-slate-400">
              <span>{rapport.id}</span>
              <span aria-hidden="true">·</span>
              <span>{rapport.parametres.actif}</span>
              <span aria-hidden="true">·</span>
              <span>Règle {rapport.regleDeclenchee}</span>
              <span aria-hidden="true">·</span>
              <span>Seed {simulation.seed}</span>
              <span aria-hidden="true">·</span>
              <span>Données {rapport.versionDonnees}</span>
            </div>
            <div className="flex flex-wrap items-baseline gap-4">
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight">
                {rapport.decision}
              </h2>
              <span className="text-base font-mono tabular-nums font-semibold">
                Confiance {rapport.confianceGlobalePct} %
                <span className="text-xs font-normal opacity-75"> (seuil {rapport.parametres.seuilConfiancePct} %)</span>
              </span>
            </div>
            <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
              {rapport.motifDecision}
            </p>
            <p className="text-xs font-mono text-slate-600 dark:text-slate-400">
              Calcul confiance : {rapport.calculConfianceDetail}
            </p>
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 pt-1">
              {rapport.avertissementNonConseil} · Mode {rapport.modeTrading} · Aucun ordre réel possible.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 no-print shrink-0">
            <button
              type="button"
              disabled={runningSuite}
              onClick={runDecisionSuite}
              className="px-3.5 py-2 text-xs font-medium rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              {runningSuite ? 'Tests B7…' : 'Tests B7 moteur'}
            </button>
            <button
              type="button"
              onClick={handleDownloadMarkdown}
              className="px-3.5 py-2 text-xs font-medium rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              {lang === 'fr' ? 'Télécharger Markdown' : 'Download Markdown'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3.5 py-2 text-xs font-medium rounded-md bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              {lang === 'fr' ? 'Imprimer / Export PDF' : 'Print / Export PDF'}
            </button>
          </div>
        </div>
      </section>

      {suiteRes && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-3">
          <div className="flex items-baseline justify-between">
            <h3 className="text-base font-semibold">Vérification B7 — Simulation & Moteur de décision finale</h3>
            <span className="text-sm font-mono font-semibold text-emerald-700 dark:text-emerald-400">
              {suiteRes.reussis} / {suiteRes.total} réussis
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {suiteRes.tests.map((t, idx) => (
              <div key={idx} className="py-2 flex items-start justify-between gap-3">
                <div>
                  <div className="font-medium text-slate-900 dark:text-slate-100">{t.nom}</div>
                  <div className="font-mono text-slate-500 dark:text-slate-400 mt-0.5">{t.detail}</div>
                </div>
                <span className={`font-mono font-semibold ${t.passe ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600'}`}>
                  {t.passe ? 'PASS' : 'FAIL'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Bandeau KPI chiffrés */}
      <section className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-px bg-slate-200 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        {[
          { label: 'Entrée', val: rapport.prixEntree },
          { label: 'Stop-Loss', val: rapport.stopLoss },
          { label: 'Objectif', val: rapport.objectif },
          { label: 'Taille (unités)', val: rapport.taillePositionUnites },
          { label: 'Ratio R:R', val: `${rapport.ratioRR}x` },
          {
            label: 'Scénario central',
            val: `${rapport.scenarioCentral.branche} (${rapport.scenarioCentral.probabilitePct}%)`,
          },
          {
            label: 'Pire scénario (P5)',
            val: `${rapport.pireScenarioP5.rendementPct}% (${rapport.pireScenarioP5.perteMontant})`,
          },
          {
            label: 'Deflated Sharpe',
            val: `${simulation.deflatedSharpe} (n=${simulation.nombreEssaisTotal})`,
          },
        ].map((kpi) => (
          <div key={kpi.label} className="bg-white dark:bg-slate-900 p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">{kpi.label}</div>
            <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-1 truncate">
              {kpi.val}
            </div>
          </div>
        ))}
      </section>

      {/* B3 — Arbre de scénarios à 3 branches (probabilités issues de A5) */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Arbre de scénarios (probabilités dérivées des {simulation.scenariosCount.toLocaleString('fr-FR')} trajectoires A5)
          </h3>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            Exploration probabiliste — aucune certitude
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {simulation.arbreScenarios.map((br) => (
            <div
              key={br.branche}
              className="p-4 border border-slate-200 dark:border-slate-800 rounded-md space-y-2"
            >
              <div className="flex items-baseline justify-between">
                <span
                  className={`text-sm font-semibold ${
                    br.branche === 'HAUSSIER'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : br.branche === 'BAISSIER'
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {br.branche}
                </span>
                <span className="text-base font-mono font-bold tabular-nums">{br.probabilitePct} %</span>
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
                Cible : {br.ciblePrix} · Médiane : {br.rendementMedianPct >= 0 ? '+' : ''}
                {br.rendementMedianPct} %
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {br.conditionInvalidation} (Source {br.sourceAgent})
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Graphiques : Faisceau de 100 trajectoires + Distribution 100 000 scénarios */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-3">
          <div className="flex items-baseline justify-between gap-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Faisceau de 100 trajectoires & bande des percentiles
            </h3>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              simulation · P5–P95
            </span>
          </div>
          <PriceLevelsChart bars={rapport.donnees.bars} simulation={simulation} />
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-3">
          <div className="flex items-baseline justify-between gap-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Distribution des {simulation.scenariosCount.toLocaleString('fr-FR')} scénarios
            </h3>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {simulation.modele} · {simulation.computeTimeMs} ms · Seed {simulation.seed}
            </span>
          </div>
          <MonteCarloHistogram bins={simulation.histogramme} percentiles={simulation.percentilesPct} />
        </div>
      </section>

      {/* Détails statistiques Monte Carlo & Walk-Forward */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Statistiques de distribution & coûts (A5)
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
            {(['p5', 'p25', 'p50', 'p75', 'p95'] as const).map((k) => (
              <div key={k}>
                <div className="text-xs text-slate-500 dark:text-slate-400 uppercase font-mono">{k}</div>
                <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                  {simulation.percentilesPct[k] >= 0 ? '+' : ''}
                  {simulation.percentilesPct[k]} %
                </div>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-y-2.5 text-sm">
            <span className="text-slate-500 dark:text-slate-400">Sortie par objectif avant stop</span>
            <span className="text-right font-mono tabular-nums font-medium">{simulation.probabiliteObjectifAvantStopPct} %</span>
            <span className="text-slate-500 dark:text-slate-400">Sortie par stop-loss</span>
            <span className="text-right font-mono tabular-nums font-medium">{simulation.probabiliteStopAvantObjectifPct} %</span>
            <span className="text-slate-500 dark:text-slate-400">Durée médiane de position</span>
            <span className="text-right font-mono tabular-nums font-medium">{simulation.dureeMedianeBarres} barres</span>
            <span className="text-slate-500 dark:text-slate-400">Drawdown médian / pire 5 % (P95)</span>
            <span className="text-right font-mono tabular-nums font-medium">
              -{simulation.drawdownMaxMedianPct} % / -{simulation.drawdownMaxP95Pct} %
            </span>
            <span className="text-slate-500 dark:text-slate-400">Espérance nette après coûts</span>
            <span className="text-right font-mono tabular-nums font-medium">
              {simulation.esperanceNettePct >= 0 ? '+' : ''}
              {simulation.esperanceNettePct} % ({simulation.esperanceNetteMontant})
            </span>
            <span className="text-slate-500 dark:text-slate-400">Coût moyen inclus (E+S+Slip+Fin)</span>
            <span className="text-right font-mono tabular-nums font-medium">{simulation.coutMoyenParTradeMontant.toFixed(2)}</span>
            <span className="text-slate-500 dark:text-slate-400">Comparaison « Acheter & Conserver »</span>
            <span className="text-right font-mono tabular-nums font-medium">
              {simulation.benchmarkBuyHoldPct >= 0 ? '+' : ''}
              {simulation.benchmarkBuyHoldPct} %
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Validation Walk-Forward & Deflated Sharpe
            </h3>
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              Sharpe brut {simulation.sharpeBrut} → DSR {simulation.deflatedSharpe}
            </span>
          </div>
          {simulation.walkForward.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Historique inférieur à 90 bougies : fenêtres glissantes non disponibles.
            </p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-2 text-left font-medium">Fenêtre</th>
                  <th className="py-2 text-right font-medium">Train</th>
                  <th className="py-2 text-right font-medium">Validation</th>
                  <th className="py-2 text-right font-medium">Test isolé</th>
                  <th className="py-2 text-right font-medium">Sharpe test</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                {simulation.walkForward.map((wf) => (
                  <tr key={wf.fenetre}>
                    <td className="py-2.5 text-left">F{wf.fenetre}</td>
                    <td className="py-2.5 text-right">{wf.trainRendementPct}%</td>
                    <td className="py-2.5 text-right">{wf.valRendementPct}%</td>
                    <td className="py-2.5 text-right font-semibold">{wf.testRendementPct}%</td>
                    <td className="py-2.5 text-right">{wf.sharpeTest}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1">
            <div>Veto Risque (A6) : {risque.veto ? 'ACTIF — non contournable' : 'Aucun veto'}</div>
            <div>Complétude Questions Pro (A7) : {questionsPro.questionsFondees}/{questionsPro.totalQuestions} ({questionsPro.tauxCompletudePct} %)</div>
          </div>
        </div>
      </section>

      {/* Synthèse argumentaire A8 */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-3">
          <h3 className="text-sm font-semibold text-emerald-700 dark:text-emerald-400">Arguments pour</h3>
          <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
            {rapport.argumentsPour.length === 0 ? (
              <li className="text-slate-400">Aucun argument directionnel fort retenu.</li>
            ) : (
              rapport.argumentsPour.map((arg, i) => <li key={i}>• {arg}</li>)
            )}
          </ul>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-3">
          <h3 className="text-sm font-semibold text-red-700 dark:text-red-400">Arguments contre & risques</h3>
          <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
            {rapport.argumentsContre.map((arg, i) => (
              <li key={i}>• {arg}</li>
            ))}
          </ul>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Invalidation & limites</h3>
          <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
            {rapport.conditionsInvalidation.map((c, i) => (
              <li key={`inv-${i}`}>• {c}</li>
            ))}
            {rapport.limites.slice(0, 2).map((l, i) => (
              <li key={`lim-${i}`} className="text-slate-500 dark:text-slate-400">• {l}</li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
};
