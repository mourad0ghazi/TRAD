import React, { useMemo, useState } from 'react';
import { Langue, RapportFinal } from '../trading_agents/types.ts';

interface ProQuestionsViewProps {
  lang: Langue;
  rapport: RapportFinal | null;
}

export const ProQuestionsView: React.FC<ProQuestionsViewProps> = ({ lang, rapport }) => {
  const [selectedTheme, setSelectedTheme] = useState<string>('TOUS');
  const [search, setSearch] = useState('');

  const themes = useMemo(() => {
    if (!rapport) return [];
    const set = new Set(rapport.questionsPro.questions.map((q) => q.theme));
    return ['TOUS', ...Array.from(set)];
  }, [rapport]);

  const filtered = useMemo(() => {
    if (!rapport) return [];
    return rapport.questionsPro.questions.filter((q) => {
      const okTheme = selectedTheme === 'TOUS' || q.theme === selectedTheme;
      const term = search.trim().toLowerCase();
      const okSearch =
        !term ||
        q.question.toLowerCase().includes(term) ||
        q.reponse.toLowerCase().includes(term) ||
        q.theme.toLowerCase().includes(term);
      return okTheme && okSearch;
    });
  }, [rapport, selectedTheme, search]);

  if (!rapport) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-8 text-sm text-slate-500 dark:text-slate-400">
        {lang === 'fr'
          ? 'Lancez une analyse pour générer la grille des 36 questions professionnelles (Agent A7).'
          : 'Run an analysis to generate the 36 pro trader questions grid (Agent A7).'}
      </div>
    );
  }

  const { questionsPro } = rapport;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Agent A7 — Questionneur « Pro » (36 points de contrôle)
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Réponses fondées exclusivement sur les sorties des agents A1–A6, sans aucune donnée inventée.
          </p>
        </div>

        <div className="text-right shrink-0">
          <div className="text-xs text-slate-500 dark:text-slate-400">Taux de complétude</div>
          <div className="text-lg font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {questionsPro.questionsFondees} / {questionsPro.totalQuestions} ({questionsPro.tauxCompletudePct} %)
          </div>
        </div>
      </div>

      {/* Filtres par thème + recherche */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
          {themes.map((th) => (
            <button
              key={th}
              type="button"
              onClick={() => setSelectedTheme(th)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                selectedTheme === th
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {th === 'TOUS' ? 'Tous (10 thèmes)' : th}
            </button>
          ))}
        </div>

        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filtrer les questions…"
          className="w-full md:w-64 px-3 py-1.5 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-600/30"
        />
      </div>

      {/* Tableau haute densité */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 text-xs text-slate-500 dark:text-slate-400">
              <th className="py-3 px-4 text-left font-medium w-14">ID</th>
              <th className="py-3 px-4 text-left font-medium w-36">Thème</th>
              <th className="py-3 px-4 text-left font-medium">Question</th>
              <th className="py-3 px-4 text-left font-medium">Réponse sourcée</th>
              <th className="py-3 px-4 text-left font-medium w-44">Source & Certitude</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((q) => (
              <tr key={q.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                <td className="py-3 px-4 font-mono text-xs text-slate-500 dark:text-slate-400 align-top">
                  {q.id}
                </td>
                <td className="py-3 px-4 text-xs font-medium text-slate-700 dark:text-slate-300 align-top">
                  {q.theme}
                </td>
                <td className="py-3 px-4 text-slate-900 dark:text-slate-100 align-top">
                  {q.question}
                </td>
                <td
                  className={`py-3 px-4 align-top ${
                    q.fondee
                      ? 'text-slate-700 dark:text-slate-300'
                      : 'text-amber-600 dark:text-amber-400 font-medium'
                  }`}
                >
                  {q.reponse}
                </td>
                <td className="py-3 px-4 text-xs font-mono align-top space-y-0.5">
                  <div className="text-slate-700 dark:text-slate-300">{q.source}</div>
                  <div
                    className={
                      q.certitude === 'ELEVEE'
                        ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                        : q.certitude === 'MOYENNE'
                        ? 'text-blue-600 dark:text-blue-400'
                        : 'text-amber-600 dark:text-amber-400 font-semibold'
                    }
                  >
                    {q.certitude}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
