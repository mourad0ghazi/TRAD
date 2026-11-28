import React, { useState } from 'react';
import { Langue, RapportFinal } from '../trading_agents/types.ts';

interface AgentsAuditViewProps {
  lang: Langue;
  rapport: RapportFinal | null;
}

interface AuditTestResult {
  total: number;
  reussis: number;
  tests: Array<{ nom: string; passe: boolean; detail: string }>;
}

export const AgentsAuditView: React.FC<AgentsAuditViewProps> = ({ lang, rapport }) => {
  const [auditTests, setAuditTests] = useState<AuditTestResult | null>(null);
  const [testing, setTesting] = useState(false);

  const runSelfTests = async () => {
    setTesting(true);
    try {
      const resp = await fetch('/api/tests/run-audit', { method: 'POST' });
      const data = await resp.json();
      setAuditTests(data);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            {lang === 'fr' ? 'Rapports Agents (A1–A6) & Audit (A9)' : 'Agent Reports (A1–A6) & Audit (A9)'}
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {lang === 'fr'
              ? 'Chaque agent travaille en isolation stricte sur les données tronquées par A1 et ne modifie jamais la sortie d’un autre agent.'
              : 'Each agent operates strictly on A1-truncated data and never mutates another agent’s output.'}
          </p>
        </div>
        <button
          type="button"
          disabled={testing}
          onClick={runSelfTests}
          className="px-4 py-2 text-xs font-medium rounded-md bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
        >
          {testing ? 'Vérification…' : lang === 'fr' ? 'Exécuter la suite de tests CLAUDE.md' : 'Run CLAUDE.md Test Suite'}
        </button>
      </div>

      {/* Résultats des tests automatisés de conformité */}
      {auditTests && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Vérification des Règles Absolues (tests automatisés)
            </h3>
            <span
              className={`text-sm font-mono font-semibold ${
                auditTests.reussis === auditTests.total
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {auditTests.reussis} / {auditTests.total} réussis
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {auditTests.tests.map((t, idx) => (
              <div key={idx} className="py-2.5 flex items-start justify-between gap-4 text-sm">
                <div>
                  <div className="font-medium text-slate-900 dark:text-slate-100">{t.nom}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">{t.detail}</div>
                </div>
                <span
                  className={`text-xs font-mono font-semibold shrink-0 ${
                    t.passe ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {t.passe ? 'PASS' : 'FAIL'}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {!rapport ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-8 text-sm text-slate-500 dark:text-slate-400">
          Lancez une analyse pour inspecter les sorties détaillées de A1, A2, A3, A4, A6 et A9.
        </div>
      ) : (
        <>
          {/* Agent A1 : Qualité des données */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                A1. Data Steward — Qualité & anti look-ahead
              </h3>
              <span
                className={`text-xs font-mono font-semibold ${
                  rapport.donnees.qualite.statut === 'OK'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : rapport.donnees.qualite.statut === 'AVERTISSEMENT'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                {rapport.donnees.qualite.statut} · {rapport.donnees.qualite.source}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-sm pt-2 border-t border-slate-100 dark:border-slate-800">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Bougies retenues</div>
                <div className="font-mono font-semibold tabular-nums mt-0.5">
                  {rapport.donnees.qualite.totalBarresRetenues} / {rapport.donnees.qualite.totalBarresBrutes}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Tronquées (futur)</div>
                <div className="font-mono font-semibold tabular-nums mt-0.5">
                  {rapport.donnees.qualite.barresTronqueesFutur}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Doublons</div>
                <div className="font-mono font-semibold tabular-nums mt-0.5">
                  {rapport.donnees.qualite.doublonsDetectes}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Trous anormaux</div>
                <div className="font-mono font-semibold tabular-nums mt-0.5">
                  {rapport.donnees.qualite.trousAnormaux}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Sauts &gt; 20 %</div>
                <div className="font-mono font-semibold tabular-nums mt-0.5">
                  {rapport.donnees.qualite.variationsSuperieures20Pct}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Hash SHA-256</div>
                <div className="font-mono text-xs truncate mt-1" title={rapport.donnees.qualite.hashDonnees}>
                  {rapport.donnees.qualite.hashDonnees.slice(0, 16)}…
                </div>
              </div>
            </div>
          </section>

          {/* Agents d'analyse A2, A3, A4 */}
          <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {rapport.rapportsAgents.map((agent) => (
              <div
                key={agent.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {agent.id}. {agent.nom}
                  </h3>
                  <span
                    className={`text-xs font-mono font-semibold ${
                      agent.verdict === 'HAUSSIER'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : agent.verdict === 'BAISSIER'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {agent.verdict}
                  </span>
                </div>

                <div className="flex items-center gap-4 text-xs font-mono text-slate-600 dark:text-slate-400 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <span>Score : {agent.score >= 0 ? '+' : ''}{agent.score}</span>
                  <span aria-hidden="true">·</span>
                  <span>Confiance : {(agent.confiance * 100).toFixed(0)} %</span>
                  <span aria-hidden="true">·</span>
                  <span>{agent.dureeMs} ms</span>
                </div>

                <div className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
                  {agent.explications.map((ex, i) => (
                    <p key={i}>• {ex}</p>
                  ))}
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                  {Object.entries(agent.metriques).map(([k, v]) => (
                    <React.Fragment key={k}>
                      <span className="text-slate-500 dark:text-slate-400 truncate">{k}</span>
                      <span className="text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {String(v)}
                      </span>
                    </React.Fragment>
                  ))}
                </div>
              </div>
            ))}
          </section>

          {/* A6 Risque & A9 Auditeur */}
          <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
              <div className="flex items-baseline justify-between">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  A6. Gestionnaire de Risque
                </h3>
                <span
                  className={`text-xs font-mono font-semibold ${
                    rapport.risque.veto ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {rapport.risque.veto ? 'VETO ACTIF' : 'APPROUVÉ'}
                </span>
              </div>

              {rapport.risque.motifsVeto.length > 0 && (
                <div className="p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded text-xs text-red-800 dark:text-red-300 space-y-1">
                  {rapport.risque.motifsVeto.map((m, i) => (
                    <div key={i}>{m}</div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-y-2 text-sm">
                <span className="text-slate-500 dark:text-slate-400">Taille de position</span>
                <span className="text-right font-mono tabular-nums">{rapport.risque.taillePositionUnites} unités</span>
                <span className="text-slate-500 dark:text-slate-400">Valeur position / Levier</span>
                <span className="text-right font-mono tabular-nums">
                  {rapport.risque.valeurPosition} ({rapport.risque.levierUtilise}x)
                </span>
                <span className="text-slate-500 dark:text-slate-400">Risque calibré au stop</span>
                <span className="text-right font-mono tabular-nums">
                  {rapport.risque.risqueMontant} ({rapport.risque.risqueEffectifPct} %)
                </span>
                <span className="text-slate-500 dark:text-slate-400">Perte journalière (Journal A10)</span>
                <span className="text-right font-mono tabular-nums">
                  {rapport.risque.perteJournaliereActuellePct} % / {rapport.parametres.perteJournaliereMaxPct} %
                </span>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
              <div className="flex items-baseline justify-between">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  A9. Auditeur de Conformité
                </h3>
                <span
                  className={`text-xs font-mono font-semibold ${
                    rapport.audit.statut === 'OK'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : rapport.audit.statut === 'AVERTISSEMENT'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {rapport.audit.statut}
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {rapport.audit.verifications.map((v) => (
                  <div key={v.cle} className="py-2 flex items-start justify-between gap-3 text-xs">
                    <div>
                      <div className="font-medium text-slate-900 dark:text-slate-100">{v.libelle}</div>
                      <div className="text-slate-500 dark:text-slate-400 mt-0.5">{v.detail}</div>
                    </div>
                    <span
                      className={`font-mono font-semibold shrink-0 ${
                        v.conforme ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {v.conforme ? 'OK' : v.severite}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
};
