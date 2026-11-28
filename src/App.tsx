import React, { useEffect, useState } from 'react';
import { Activity, BarChart3, BookOpen, CheckSquare, Menu, Moon, Settings, ShieldCheck, Sun, X } from 'lucide-react';
import { AgentsAuditView } from './components/AgentsAuditView.tsx';
import { ConfigView } from './components/ConfigView.tsx';
import { JournalView } from './components/JournalView.tsx';
import { LiveChartView } from './components/LiveChartView.tsx';
import { ProQuestionsView } from './components/ProQuestionsView.tsx';
import { ResultView } from './components/ResultView.tsx';
import { executerPipelineOrchestrateur } from './trading_agents/agents/orchestrator.ts';
import {
  clonerParametres,
  creerProfilInitial,
  exporterProfilJSON,
} from './trading_agents/config/profiles.ts';
import { createDefaultParametres } from './trading_agents/config/settings.ts';
import { genererDonneesSynthetiques } from './trading_agents/data/agent_a1.ts';
import { t } from './trading_agents/i18n.ts';
import {
  EtapeTrace,
  JournalDecision,
  JournalState,
  Langue,
  OHLCVBar,
  ParametresAnalyse,
  ProfilParametres,
  RapportFinal,
} from './trading_agents/types.ts';

type TabKey = 'config' | 'result' | 'liveChart' | 'agents' | 'questions' | 'journal';

export default function App() {
  const [lang, setLang] = useState<Langue>('fr');
  const [darkMode, setDarkMode] = useState(false);
  const [activeTab, setActiveTab] = useState<TabKey>('config');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Authentification optionnelle (APP_PASSWORD dans .env)
  const [authChecking, setAuthChecking] = useState(true);
  const [authRequired, setAuthRequired] = useState(false);
  const [authLocked, setAuthLocked] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  // État métier principal & profils versionnés
  const [profiles, setProfiles] = useState<ProfilParametres[]>(() => [creerProfilInitial()]);
  const [activeProfileId, setActiveProfileId] = useState<string>('profil-standard');
  const [parametres, setParametres] = useState<ParametresAnalyse>(() => createDefaultParametres());
  const [isRunning, setIsRunning] = useState(false);
  const [trace, setTrace] = useState<EtapeTrace[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [rapport, setRapport] = useState<RapportFinal | null>(null);

  const [journal, setJournal] = useState<JournalState>({
    totalTrials: 0,
    decisions: [],
    perteJournalierePct: 0,
    tripleLockStatus: {
      mode: 'PAPER',
      envLiveEnabled: false,
      uiConfirmed: false,
      licenseFilePresent: false,
    },
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    const init = async () => {
      try {
        const [authRes, journalRes, profRes] = await Promise.all([
          fetch('/api/auth/status').then((r) => r.json()),
          fetch('/api/journal').then((r) => r.json()),
          fetch('/api/profiles').then((r) => r.json()),
        ]);
        setAuthRequired(Boolean(authRes.passwordRequired));
        setAuthLocked(Boolean(authRes.locked));
        if (journalRes && Array.isArray(journalRes.decisions)) {
          setJournal(journalRes);
        }
        if (profRes && Array.isArray(profRes.profiles) && profRes.profiles.length > 0) {
          setProfiles(profRes.profiles);
          const targetId = profRes.activeProfileId || profRes.profiles[0].id;
          setActiveProfileId(targetId);
          const activeP = profRes.profiles.find((p: ProfilParametres) => p.id === targetId) || profRes.profiles[0];
          setParametres(clonerParametres(activeP.parametres));
        }
      } catch {
        // Continuer en mode local si serveur non prêt
      } finally {
        setAuthChecking(false);
      }
    };
    init();
  }, []);

  const handleVerifyPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const resp = await fetch('/api/auth/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: passwordInput }),
    });
    const data = await resp.json();
    if (data.ok) {
      setAuthRequired(false);
      setPasswordInput('');
    } else {
      setAuthLocked(Boolean(data.locked));
      setAuthError(data.error || 'Mot de passe incorrect.');
    }
  };

  const handleRunAnalysis = async () => {
    setErrorMsg(null);
    setTrace([]);
    setIsRunning(true);

    try {
      let rawBars: OHLCVBar[] = [];
      let rawBenchmarkBars: OHLCVBar[] = [];
      let sourceLabel = '';

      if (parametres.utiliserDonneesSynthetiques) {
        rawBars = genererDonneesSynthetiques(
          parametres.actif,
          parametres.intervalle,
          parametres.decisionTimestamp,
          parametres.seed,
          320
        );
        rawBenchmarkBars = genererDonneesSynthetiques(
          parametres.benchmarkActif,
          parametres.intervalle,
          parametres.decisionTimestamp,
          parametres.seed + 7,
          320
        );
        sourceLabel = 'Synthétique déterministe (hors-ligne)';
      } else {
        const res = await fetch(
          `/api/market-data?symbol=${encodeURIComponent(parametres.actif)}&benchmark=${encodeURIComponent(
            parametres.benchmarkActif
          )}&interval=${parametres.intervalle}`
        );
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(
            `${errData.error || 'Impossible de joindre Yahoo Finance.'} Activez « Jeu synthétique hors-ligne » si vous travaillez sans accès Internet.`
          );
        }
        const marketData = await res.json();
        rawBars = marketData.bars;
        rawBenchmarkBars = marketData.benchmarkBars || [];
        sourceLabel = marketData.source || 'Yahoo Finance';
      }

      const nextTrialsCount = journal.totalTrials + 1;
      const finalReport = await executerPipelineOrchestrateur({
        parametres,
        rawBars,
        rawBenchmarkBars,
        sourceLabel,
        nombreEssaisTotal: nextTrialsCount,
        perteJournaliereActuellePct: journal.perteJournalierePct,
        onProgress: (step) => {
          setTrace((prev) => [...prev, step]);
        },
      });

      setRapport(finalReport);

      // Enregistrement automatique dans le journal A10 avec profil & version
      const entry: JournalDecision = {
        id: finalReport.id,
        dateUTC: finalReport.dateGenerationUTC,
        actif: parametres.actif,
        intervalle: parametres.intervalle,
        horizon: parametres.horizon,
        decision: finalReport.decision,
        prixEntree: finalReport.prixEntree,
        stopLoss: finalReport.stopLoss,
        objectif: finalReport.objectif,
        taillePositionUnites: finalReport.taillePositionUnites,
        capital: parametres.capital,
        confiancePct: finalReport.confianceGlobalePct,
        esperancePrevuePct: finalReport.simulation.esperanceNettePct,
        deflatedSharpe: finalReport.simulation.deflatedSharpe,
        hashDonnees: finalReport.donnees.qualite.hashDonnees,
        seed: parametres.seed,
        profilId: finalReport.profilId || activeProfileId,
        profilNom: finalReport.profilNom || profiles.find((p) => p.id === activeProfileId)?.nom,
        profilVersion: finalReport.profilVersion || profiles.find((p) => p.id === activeProfileId)?.versionCourante,
        parametresSnapshot: clonerParametres(parametres),
        statutCloture: 'OUVERTE',
      };

      const jRes = await fetch('/api/journal/record', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: entry }),
      });
      if (jRes.ok) {
        const updatedJournal = await jRes.json();
        setJournal(updatedJournal);
      }

      setActiveTab('result');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur inattendue lors de l’analyse.');
    } finally {
      setIsRunning(false);
    }
  };

  const handleSelectProfile = (id: string) => {
    const found = profiles.find((p) => p.id === id);
    if (!found) return;
    setActiveProfileId(found.id);
    setParametres(clonerParametres(found.parametres));
    fetch(`/api/profiles/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ setActive: true }),
    }).catch(() => {});
  };

  const handleSaveProfile = async (resume?: string) => {
    const resp = await fetch(`/api/profiles/${encodeURIComponent(activeProfileId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ parametres, resume, setActive: true }),
    });
    const data = await resp.json();
    if (!resp.ok) return { ok: false, error: data.error };
    if (data.store?.profiles) setProfiles(data.store.profiles);
    if (data.profile?.parametres) setParametres(clonerParametres(data.profile.parametres));
    return { ok: true };
  };

  const handleCreateOrDuplicateProfile = async (nom: string, sourceProfileId?: string) => {
    const resp = await fetch('/api/profiles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nom,
        sourceProfileId,
        parametres: sourceProfileId ? undefined : parametres,
      }),
    });
    const data = await resp.json();
    if (!resp.ok) return { ok: false, error: data.error };
    if (data.store?.profiles) setProfiles(data.store.profiles);
    if (data.created) {
      setActiveProfileId(data.created.id);
      setParametres(clonerParametres(data.created.parametres));
    }
    return { ok: true };
  };

  const handleRenameProfile = async (id: string, nom: string) => {
    const resp = await fetch(`/api/profiles/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nom }),
    });
    const data = await resp.json();
    if (!resp.ok) return { ok: false, error: data.error };
    if (data.store?.profiles) setProfiles(data.store.profiles);
    if (id === activeProfileId && data.profile?.parametres) {
      setParametres(clonerParametres(data.profile.parametres));
    }
    return { ok: true };
  };

  const handleToggleArchiveProfile = async (id: string, statut: 'ACTIF' | 'ARCHIVE') => {
    const resp = await fetch(`/api/profiles/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ statut }),
    });
    const data = await resp.json();
    if (!resp.ok) return { ok: false, error: data.error };
    if (data.store?.profiles) setProfiles(data.store.profiles);
    return { ok: true };
  };

  const handleRestoreVersion = async (profileId: string, version: number) => {
    const resp = await fetch(`/api/profiles/${encodeURIComponent(profileId)}/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version, auteur: parametres.auteurProfil }),
    });
    const data = await resp.json();
    if (!resp.ok) return { ok: false, error: data.error };
    if (data.store?.profiles) setProfiles(data.store.profiles);
    if (data.profile?.parametres) setParametres(clonerParametres(data.profile.parametres));
    return { ok: true };
  };

  const handleImportProfileJson = async (rawJson: string) => {
    const resp = await fetch('/api/profiles/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawJson }),
    });
    const data = await resp.json();
    if (!resp.ok) return { ok: false, error: data.error };
    if (data.store?.profiles) setProfiles(data.store.profiles);
    if (data.profile) {
      setActiveProfileId(data.profile.id);
      setParametres(clonerParametres(data.profile.parametres));
    }
    return { ok: true };
  };

  const handleExportProfileJson = () => {
    const active = profiles.find((p) => p.id === activeProfileId);
    const toExport: ProfilParametres = active
      ? { ...active, parametres: clonerParametres(parametres) }
      : creerProfilInitial('Export', 'Export courant', parametres);
    const blob = new Blob([exporterProfilJSON(toExport)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `profil_${toExport.nom.replace(/[^a-zA-Z0-9]/g, '_')}_v${toExport.versionCourante}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleReplayDecision = (decision: JournalDecision) => {
    if (decision.parametresSnapshot) {
      setParametres(clonerParametres(decision.parametresSnapshot));
      if (decision.profilId) setActiveProfileId(decision.profilId);
    } else if (decision.profilId) {
      const prof = profiles.find((p) => p.id === decision.profilId);
      const ver = prof?.historiqueVersions.find((v) => v.version === decision.profilVersion);
      if (prof) {
        setActiveProfileId(prof.id);
        setParametres(clonerParametres(ver ? ver.snapshot : prof.parametres));
      }
    }
    setActiveTab('config');
  };

  const handleCloseDecision = async (id: string, prixSortieReel: number, notes: string) => {
    const resp = await fetch(`/api/journal/${encodeURIComponent(id)}/close`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prixSortieReel, notes }),
    });
    if (resp.ok) {
      const updated = await resp.json();
      setJournal(updated);
    }
  };

  const dict = t(lang);

  if (authChecking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Initialisation du poste de décision…
      </div>
    );
  }

  if (authRequired) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 px-4">
        <form
          onSubmit={handleVerifyPassword}
          className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4"
        >
          <div>
            <h1 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              QuantAgents A0–A10
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Accès protégé par mot de passe (APP_PASSWORD). Mode PAPER uniquement.
            </p>
          </div>
          {authError && (
            <div className="p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded text-xs text-red-700 dark:text-red-300">
              {authError}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Mot de passe
            </label>
            <input
              type="password"
              disabled={authLocked}
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md"
              required
            />
          </div>
          <button
            type="submit"
            disabled={authLocked}
            className="w-full py-2 px-4 text-sm font-semibold rounded-md bg-slate-900 dark:bg-blue-600 text-white disabled:opacity-50"
          >
            {authLocked ? 'Compte bloqué (5 échecs)' : 'Déverrouiller'}
          </button>
        </form>
      </div>
    );
  }

  const navItems: Array<{ key: TabKey; label: string; icon: React.ReactNode }> = [
    { key: 'config', label: dict.nav.config, icon: <Settings className="w-4 h-4 shrink-0" /> },
    { key: 'result', label: dict.nav.result, icon: <BarChart3 className="w-4 h-4 shrink-0" /> },
    { key: 'liveChart', label: dict.nav.liveChart, icon: <Activity className="w-4 h-4 shrink-0" /> },
    { key: 'agents', label: dict.nav.agents, icon: <ShieldCheck className="w-4 h-4 shrink-0" /> },
    { key: 'questions', label: dict.nav.questions, icon: <CheckSquare className="w-4 h-4 shrink-0" /> },
    { key: 'journal', label: dict.nav.journal, icon: <BookOpen className="w-4 h-4 shrink-0" /> },
  ];

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Barre latérale fixe (desktop) / tiroir (mobile) */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-40 w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-6 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0">
            {dict.brand}
          </span>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
            aria-label="Fermer le menu"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-4 space-y-1">
          {navItems.map((item) => {
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setActiveTab(item.key);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm rounded-md transition-colors text-left whitespace-nowrap ${
                  active
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Contrôles de l'espace de travail (Langue + Thème + Rappel Mode PAPER) */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
              {(['fr', 'en'] as Langue[]).map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setLang(l)}
                  className={`px-2.5 py-1 text-xs font-medium rounded transition-colors ${
                    lang === l
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {l.toUpperCase()}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              className="p-2 rounded-md border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              aria-label="Basculer le thème clair/sombre"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
          <div className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
            Mode {journal.tripleLockStatus.mode} · {journal.totalTrials} essai(s)
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
            {dict.disclaimer}
          </div>
        </div>
      </aside>

      {/* Conteneur principal */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Barre supérieure épurée (Contrat 3 zones) */}
        <header className="no-print h-16 px-4 sm:px-8 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 dark:text-slate-300"
              aria-label="Ouvrir le menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm text-slate-500 dark:text-slate-400 truncate font-mono">
              {parametres.actif} · {parametres.horizon} · {parametres.nombreScenarios.toLocaleString('fr-FR')} scénarios · Seed {parametres.seed}
            </div>
          </div>

          <button
            type="button"
            disabled={isRunning}
            onClick={handleRunAnalysis}
            className="px-4 py-2 text-xs font-semibold rounded-md bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {isRunning ? dict.actions.running : dict.actions.runAnalysis}
          </button>
        </header>

        {/* Bandeau réglementaire permanent (Mode PAPER & Non-Conseil) */}
        <div className="px-4 sm:px-8 py-2 bg-slate-100 dark:bg-slate-900/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <span>{dict.paperModeNotice}</span>
          <span className="font-semibold text-slate-800 dark:text-slate-200">{dict.disclaimer}</span>
        </div>

        <main className="flex-1 p-4 sm:p-8 max-w-[1320px] w-full mx-auto">
          {activeTab === 'config' && (
            <ConfigView
              lang={lang}
              parametres={parametres}
              onChange={setParametres}
              onRun={handleRunAnalysis}
              isRunning={isRunning}
              trace={trace}
              errorMsg={errorMsg}
              profiles={profiles}
              activeProfileId={activeProfileId}
              onSelectProfile={handleSelectProfile}
              onSaveProfile={handleSaveProfile}
              onCreateOrDuplicateProfile={handleCreateOrDuplicateProfile}
              onRenameProfile={handleRenameProfile}
              onToggleArchiveProfile={handleToggleArchiveProfile}
              onRestoreVersion={handleRestoreVersion}
              onImportProfileJson={handleImportProfileJson}
              onExportProfileJson={handleExportProfileJson}
            />
          )}
          {activeTab === 'result' && (
            <ResultView
              lang={lang}
              rapport={rapport}
              onGoConfig={() => setActiveTab('config')}
            />
          )}
          {activeTab === 'liveChart' && (
            <LiveChartView
              lang={lang}
              darkMode={darkMode}
              rapport={rapport}
              onGoConfig={() => setActiveTab('config')}
            />
          )}
          {activeTab === 'agents' && <AgentsAuditView lang={lang} rapport={rapport} />}
          {activeTab === 'questions' && <ProQuestionsView lang={lang} rapport={rapport} />}
          {activeTab === 'journal' && (
            <JournalView
              lang={lang}
              journal={journal}
              onCloseDecision={handleCloseDecision}
              onReplayDecision={handleReplayDecision}
            />
          )}
        </main>
      </div>
    </div>
  );
}
