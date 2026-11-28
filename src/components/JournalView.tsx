import React, { useState } from 'react';
import { calculerStatistiquesJournal } from '../trading_agents/agents/journal.ts';
import { JournalDecision, JournalState, Langue } from '../trading_agents/types.ts';
import { CalibrationChart } from './Charts.tsx';

interface JournalViewProps {
  lang: Langue;
  journal: JournalState;
  onCloseDecision: (id: string, prixSortieReel: number, notes: string) => Promise<void>;
  onReplayDecision?: (decision: JournalDecision) => void;
}

export const JournalView: React.FC<JournalViewProps> = ({
  lang,
  journal,
  onCloseDecision,
  onReplayDecision,
}) => {
  const [closingItem, setClosingItem] = useState<JournalDecision | null>(null);
  const [exitPrice, setExitPrice] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const stats = calculerStatistiquesJournal(journal.decisions);

  const handleConfirmClose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!closingItem) return;
    const p = Number(exitPrice);
    if (!Number.isFinite(p) || p <= 0) return;
    setSaving(true);
    try {
      await onCloseDecision(closingItem.id, p, notes);
      setClosingItem(null);
      setExitPrice('');
      setNotes('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            Agent A10 — Journal Paper Trading & Calibration
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Suivi réel des décisions, mesure d’écart prévu/réel, calibration de confiance et compteur d’essais DSR.
          </p>
        </div>

        <a
          href="/api/journal/backup"
          className="px-3.5 py-2 text-xs font-medium rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 text-center"
        >
          {lang === 'fr' ? 'Sauvegarder journal JSON' : 'Backup Journal JSON'}
        </a>
      </div>

      {/* Statistiques globales A10 */}
      <section className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-px bg-slate-200 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
        {[
          { label: 'Essais totaux (DSR)', val: journal.totalTrials },
          { label: 'Décisions', val: stats.totalDecisions },
          { label: 'Clôturées', val: stats.decisionsCloturees },
          { label: 'Taux réussite', val: `${stats.tauxReussitePct} %` },
          { label: 'Espérance réelle', val: `${stats.esperanceReellePct >= 0 ? '+' : ''}${stats.esperanceReellePct} %` },
          { label: 'Drawdown max réel', val: `-${stats.drawdownMaxReelPct} %` },
          { label: 'Perte jour (A6)', val: `${journal.perteJournalierePct} %` },
        ].map((k) => (
          <div key={k.label} className="bg-white dark:bg-slate-900 p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">{k.label}</div>
            <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {k.val}
            </div>
          </div>
        ))}
      </section>

      {/* Courbe de calibration & Triple Verrou PAPER */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Courbe de calibration (Confiance annoncée vs Réussite réelle)
          </h3>
          {stats.calibration.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
              Clôturez au moins une décision dans le tableau ci-dessous pour tracer la courbe de calibration.
            </p>
          ) : (
            <CalibrationChart points={stats.calibration} />
          )}
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Triple Verrou Sécurité — Mode {journal.tripleLockStatus.mode}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Conformément à CLAUDE.md, aucun ordre réel ne peut être émis sans activation simultanée des trois verrous :
          </p>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
            <div className="py-2.5 flex justify-between">
              <span className="text-slate-600 dark:text-slate-300">1. Variable ENV (TRADING_MODE)</span>
              <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                {journal.tripleLockStatus.envLiveEnabled ? 'OUVERT' : 'VERROUILLÉ (PAPER)'}
              </span>
            </div>
            <div className="py-2.5 flex justify-between">
              <span className="text-slate-600 dark:text-slate-300">2. Confirmation Interface</span>
              <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                VERROUILLÉ (v1)
              </span>
            </div>
            <div className="py-2.5 flex justify-between">
              <span className="text-slate-600 dark:text-slate-300">3. Fichier licence local</span>
              <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                {journal.tripleLockStatus.licenseFilePresent ? 'PRÉSENT' : 'ABSENT (VERROUILLÉ)'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Modale inline de clôture de décision */}
      {closingItem && (
        <form
          onSubmit={handleConfirmClose}
          className="bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-800 rounded-lg p-6 space-y-4"
        >
          <div className="flex items-baseline justify-between">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Clôturer la décision {closingItem.id} ({closingItem.actif} · {closingItem.decision})
            </h3>
            <button
              type="button"
              onClick={() => setClosingItem(null)}
              className="text-xs text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
            >
              Annuler
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Prix de sortie réel (entrée : {closingItem.prixEntree})
              </label>
              <input
                type="number"
                step="any"
                required
                value={exitPrice}
                onChange={(e) => setExitPrice(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Observations post-trade
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex. : objectif atteint avant publication CPI…"
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 transition-colors"
          >
            {saving ? 'Enregistrement…' : 'Enregistrer le résultat réel'}
          </button>
        </form>
      )}

      {/* Tableau historique des décisions */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto">
        {journal.decisions.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Aucune décision enregistrée pour le moment. Chaque analyse exécutée est automatiquement consignée ici.
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/40 text-xs text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 text-left font-medium">Date UTC</th>
                <th className="py-3 px-4 text-left font-medium">Actif</th>
                <th className="py-3 px-4 text-left font-medium">Profil</th>
                <th className="py-3 px-4 text-left font-medium">Décision</th>
                <th className="py-3 px-4 text-right font-medium">Entrée</th>
                <th className="py-3 px-4 text-right font-medium">Confiance</th>
                <th className="py-3 px-4 text-right font-medium">Prév. E%</th>
                <th className="py-3 px-4 text-right font-medium">Réel %</th>
                <th className="py-3 px-4 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
              {journal.decisions.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {d.dateUTC.slice(0, 16).replace('T', ' ')}
                  </td>
                  <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">{d.actif}</td>
                  <td className="py-3 px-4 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {d.profilNom ? `${d.profilNom} v${d.profilVersion ?? 1}` : 'Standard v1'}
                  </td>
                  <td
                    className={`py-3 px-4 text-xs font-semibold ${
                      d.decision === 'ACHETER'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : d.decision === 'VENDRE'
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {d.decision}
                  </td>
                  <td className="py-3 px-4 text-right">{d.prixEntree}</td>
                  <td className="py-3 px-4 text-right">{d.confiancePct} %</td>
                  <td className="py-3 px-4 text-right">
                    {d.esperancePrevuePct >= 0 ? '+' : ''}
                    {d.esperancePrevuePct} %
                  </td>
                  <td
                    className={`py-3 px-4 text-right font-semibold ${
                      d.statutCloture === 'CLOTUREE'
                        ? (d.resultatReelPct || 0) >= 0
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                        : 'text-slate-400'
                    }`}
                  >
                    {d.statutCloture === 'CLOTUREE'
                      ? `${(d.resultatReelPct || 0) >= 0 ? '+' : ''}${d.resultatReelPct} %`
                      : 'Ouverte'}
                  </td>
                  <td className="py-3 px-4 text-right space-x-3 whitespace-nowrap">
                    {onReplayDecision && (
                      <button
                        type="button"
                        onClick={() => onReplayDecision(d)}
                        className="text-xs font-sans font-medium text-slate-700 dark:text-slate-300 hover:underline"
                      >
                        Rejouer
                      </button>
                    )}
                    {d.statutCloture === 'OUVERTE' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setClosingItem(d);
                          setExitPrice(String(d.prixEntree));
                        }}
                        className="text-xs font-sans font-medium text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        Clôturer
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400 font-sans">Clôturée</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
};
