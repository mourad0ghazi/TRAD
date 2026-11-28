import React, { useMemo, useRef, useState } from 'react';
import { formatDisplayTime } from '../trading_agents/data/agent_a1.ts';
import { calculerApercuImpact } from '../trading_agents/config/impact.ts';
import { clonerParametres } from '../trading_agents/config/profiles.ts';
import {
  CATEGORIES_PARAMETRES,
  getParamValue,
  REGISTRE_PARAMETRES,
} from '../trading_agents/config/registre.ts';
import { createDefaultParametres, PRESET_ASSETS } from '../trading_agents/config/settings.ts';
import {
  tenterModificationParametre,
  validerParametresComplets,
} from '../trading_agents/config/validation.ts';
import { t, tCategory, tField } from '../trading_agents/i18n.ts';
import {
  ComparisonResult,
  EtapeTrace,
  Langue,
  NiveauParametre,
  ParametreMeta,
  ParametresAnalyse,
  ProfilParametres,
  SourceAnalyse,
} from '../trading_agents/types.ts';

interface ConfigViewProps {
  lang: Langue;
  parametres: ParametresAnalyse;
  onChange: (next: ParametresAnalyse) => void;
  onRun: () => void;
  isRunning: boolean;
  trace: EtapeTrace[];
  errorMsg: string | null;
  profiles: ProfilParametres[];
  activeProfileId: string;
  onSelectProfile: (id: string) => void;
  onSaveProfile: (resume?: string) => Promise<{ ok: boolean; error?: string }>;
  onCreateOrDuplicateProfile: (
    nom: string,
    sourceProfileId?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onRenameProfile: (id: string, nom: string) => Promise<{ ok: boolean; error?: string }>;
  onToggleArchiveProfile: (
    id: string,
    statut: 'ACTIF' | 'ARCHIVE'
  ) => Promise<{ ok: boolean; error?: string }>;
  onRestoreVersion: (profileId: string, version: number) => Promise<{ ok: boolean; error?: string }>;
  onImportProfileJson: (rawJson: string) => Promise<{ ok: boolean; error?: string }>;
  onExportProfileJson: () => void;
}

interface ParamsAuditResult {
  total: number;
  reussis: number;
  tests: Array<{ nom: string; passe: boolean; detail: string }>;
}

export const ConfigView: React.FC<ConfigViewProps> = ({
  lang,
  parametres,
  onChange,
  onRun,
  isRunning,
  trace,
  errorMsg,
  profiles,
  activeProfileId,
  onSelectProfile,
  onSaveProfile,
  onCreateOrDuplicateProfile,
  onRenameProfile,
  onToggleArchiveProfile,
  onRestoreVersion,
  onImportProfileJson,
  onExportProfileJson,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dict = t(lang).proParams;

  const [niveauMode, setNiveauMode] = useState<NiveauParametre>('SIMPLE');
  const [activeCatId, setActiveCatId] = useState<number>(1);
  const [openHelpIds, setOpenHelpIds] = useState<Record<string, boolean>>({});
  const [guardrailAlert, setGuardrailAlert] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const [showHistoryDrawer, setShowHistoryDrawer] = useState(false);
  const [showCompareDrawer, setShowCompareDrawer] = useState(false);
  const [profileDialogMode, setProfileDialogMode] = useState<
    null | 'NEW' | 'DUPLICATE' | 'RENAME'
  >(null);
  const [profileDialogName, setProfileDialogName] = useState('');

  const [compareLeftId, setCompareLeftId] = useState<string>(activeProfileId || profiles[0]?.id || '');
  const [compareLeftVer, setCompareLeftVer] = useState<number | ''>('');
  const [compareRightId, setCompareRightId] = useState<string>(
    profiles[1]?.id || profiles[0]?.id || ''
  );
  const [compareRightVer, setCompareRightVer] = useState<number | ''>('');
  const [compareResult, setCompareResult] = useState<ComparisonResult | null>(null);
  const [comparing, setComparing] = useState(false);

  const [paramsTests, setParamsTests] = useState<ParamsAuditResult | null>(null);
  const [runningParamsTests, setRunningParamsTests] = useState(false);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) || profiles[0] || null,
    [profiles, activeProfileId]
  );

  const defaultsSnapshot = useMemo(() => createDefaultParametres(), []);
  const validation = useMemo(() => validerParametresComplets(parametres, lang), [parametres, lang]);
  const impact = useMemo(() => calculerApercuImpact(parametres, lang), [parametres, lang]);

  // En mode Simple, masque les catégories 2, 5, 6, 7 et 10 sans modifier aucune valeur
  const visibleCategories = useMemo(() => {
    const list =
      niveauMode === 'SIMPLE'
        ? CATEGORIES_PARAMETRES.filter((c) => ![2, 5, 6, 7, 10].includes(c.id))
        : CATEGORIES_PARAMETRES;
    return list;
  }, [niveauMode]);

  const effectiveCatId = useMemo(() => {
    if (visibleCategories.some((c) => c.id === activeCatId)) return activeCatId;
    return visibleCategories[0]?.id || 1;
  }, [visibleCategories, activeCatId]);

  const activeCategoryParams = useMemo(() => {
    return REGISTRE_PARAMETRES.filter((p) => {
      if (p.categorieId !== effectiveCatId) return false;
      if (niveauMode === 'SIMPLE' && p.niveau === 'EXPERT') return false;
      return true;
    });
  }, [effectiveCatId, niveauMode]);

  const isFieldModified = (meta: ParametreMeta): boolean => {
    if (meta.id === 'decisionTimestamp') return false;
    const curVal = getParamValue(parametres, meta.id);
    const refVal = activeProfile
      ? getParamValue(activeProfile.parametres, meta.id)
      : getParamValue(defaultsSnapshot, meta.id);
    const defVal = getParamValue(defaultsSnapshot, meta.id);
    return JSON.stringify(curVal) !== JSON.stringify(refVal) || JSON.stringify(curVal) !== JSON.stringify(defVal);
  };

  const hasUnsavedChanges = useMemo(() => {
    if (!activeProfile) return false;
    return REGISTRE_PARAMETRES.some((m) => {
      if (m.id === 'decisionTimestamp') return false;
      return (
        JSON.stringify(getParamValue(parametres, m.id)) !==
        JSON.stringify(getParamValue(activeProfile.parametres, m.id))
      );
    });
  }, [parametres, activeProfile]);

  const handleFieldChange = (id: string, nextValue: unknown) => {
    setGuardrailAlert(null);
    const attempt = tenterModificationParametre(parametres, id, nextValue, lang);
    if (attempt.gardeFouBloque) {
      setGuardrailAlert(attempt.message);
      return;
    }
    onChange(attempt.parametres);
  };

  const handleCancelEdits = () => {
    setGuardrailAlert(null);
    if (activeProfile) {
      onChange(clonerParametres(activeProfile.parametres));
      setActionFeedback(
        lang === 'fr'
          ? `Modifications annulées (retour à ${activeProfile.nom} v${activeProfile.versionCourante}).`
          : `Changes discarded (reverted to ${activeProfile.nom} v${activeProfile.versionCourante}).`
      );
    }
  };

  const handleResetDefaults = () => {
    setGuardrailAlert(null);
    const def = createDefaultParametres();
    onChange({
      ...def,
      profilId: activeProfile?.id || def.profilId,
      profilNom: activeProfile?.nom || def.profilNom,
      profilVersion: activeProfile?.versionCourante || 1,
    });
    setActionFeedback(
      lang === 'fr'
        ? 'Paramètres réinitialisés aux valeurs par défaut du registre.'
        : 'Parameters reset to central registry defaults.'
    );
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const res = await onImportProfileJson(String(reader.result));
      setActionFeedback(
        res.ok
          ? lang === 'fr'
            ? 'Profil JSON importé et validé avec succès.'
            : 'JSON profile imported and validated.'
          : res.error || 'Import error'
      );
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleRunCompare = async () => {
    if (!compareLeftId || !compareRightId) return;
    setComparing(true);
    try {
      const resp = await fetch('/api/profiles/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leftId: compareLeftId,
          leftVersion: compareLeftVer === '' ? undefined : Number(compareLeftVer),
          rightId: compareRightId,
          rightVersion: compareRightVer === '' ? undefined : Number(compareRightVer),
        }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as ComparisonResult;
        setCompareResult(data);
      }
    } finally {
      setComparing(false);
    }
  };

  const handleRunParamsTests = async () => {
    setRunningParamsTests(true);
    try {
      const resp = await fetch('/api/tests/run-params-suite', { method: 'POST' });
      if (resp.ok) {
        setParamsTests(await resp.json());
      }
    } finally {
      setRunningParamsTests(false);
    }
  };

  const visibleProfilesList = useMemo(
    () => profiles.filter((p) => (showArchived ? true : p.statut === 'ACTIF' || p.id === activeProfileId)),
    [profiles, showArchived, activeProfileId]
  );

  const inputClass =
    'w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600';

  const renderControl = (meta: ParametreMeta) => {
    const val = getParamValue(parametres, meta.id);

    if (meta.id === 'actif') {
      return (
        <div className="space-y-1.5">
          <input
            type="text"
            aria-label={tField(lang, meta.labelKey).label}
            value={String(val ?? '')}
            onChange={(e) => handleFieldChange('actif', e.target.value.toUpperCase())}
            className={`${inputClass} font-mono`}
          />
          <div className="flex flex-wrap gap-x-2.5 gap-y-1 text-xs">
            {PRESET_ASSETS.slice(0, 5).map((a) => (
              <button
                key={a.symbol}
                type="button"
                onClick={() =>
                  onChange({
                    ...parametres,
                    actif: a.symbol,
                    benchmarkActif: a.benchmark,
                  })
                }
                className={`font-mono underline-offset-2 hover:underline ${
                  parametres.actif === a.symbol
                    ? 'text-blue-600 dark:text-blue-400 font-semibold'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {a.symbol}
              </button>
            ))}
          </div>
        </div>
      );
    }

    if (meta.type === 'select') {
      const options = meta.plage.options || [];
      return (
        <div className="space-y-1.5">
          <select
            aria-label={tField(lang, meta.labelKey).label}
            value={String(val ?? meta.defaut)}
            onChange={(e) => handleFieldChange(meta.id, e.target.value)}
            className={`${inputClass} font-mono`}
          >
            {options.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
          {meta.id === 'modeExecution' && (
            <button
              type="button"
              onClick={() => handleFieldChange('modeExecution', 'LIVE')}
              className="text-[11px] font-mono text-slate-500 hover:text-amber-600 underline underline-offset-2"
            >
              {lang === 'fr' ? 'Tester déverrouillage LIVE (garde-fou)' : 'Test LIVE unlock (guardrail)'}
            </button>
          )}
        </div>
      );
    }

    if (meta.type === 'multiselect') {
      const arr = Array.isArray(val) ? (val as SourceAnalyse[]) : [];
      const opts = (meta.plage.options || []) as SourceAnalyse[];
      return (
        <div className="flex flex-wrap gap-4 pt-1">
          {opts.map((opt) => {
            const checked = arr.includes(opt);
            return (
              <label key={opt} className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => {
                    const next = checked ? arr.filter((x) => x !== opt) : [...arr, opt];
                    handleFieldChange(meta.id, next);
                  }}
                  className="rounded border-slate-300 dark:border-slate-700 text-blue-600"
                />
                <span className="font-mono text-xs">{opt}</span>
              </label>
            );
          })}
        </div>
      );
    }

    if (meta.type === 'boolean') {
      return (
        <label className="flex items-center gap-2.5 text-sm cursor-pointer py-1">
          <input
            type="checkbox"
            aria-label={tField(lang, meta.labelKey).label}
            checked={Boolean(val)}
            onChange={(e) => handleFieldChange(meta.id, e.target.checked)}
            className="rounded border-slate-300 dark:border-slate-700 text-blue-600"
          />
          <span className="font-mono text-xs">
            {Boolean(val)
              ? lang === 'fr'
                ? 'Activé (true)'
                : 'Enabled (true)'
              : lang === 'fr'
              ? 'Désactivé (false)'
              : 'Disabled (false)'}
          </span>
        </label>
      );
    }

    if (meta.type === 'datetime') {
      const str = typeof val === 'string' ? val : new Date().toISOString();
      return (
        <input
          type="datetime-local"
          aria-label={tField(lang, meta.labelKey).label}
          value={str.slice(0, 16)}
          onChange={(e) => {
            const parsed = Date.parse(e.target.value);
            if (!Number.isNaN(parsed)) {
              handleFieldChange(meta.id, new Date(parsed).toISOString());
            }
          }}
          className={`${inputClass} font-mono`}
        />
      );
    }

    if (meta.type === 'csv') {
      return (
        <textarea
          rows={4}
          aria-label={tField(lang, meta.labelKey).label}
          value={String(val ?? '')}
          onChange={(e) => handleFieldChange(meta.id, e.target.value)}
          className={`${inputClass} font-mono text-xs`}
        />
      );
    }

    if (meta.type === 'number' || meta.type === 'integer') {
      return (
        <input
          type="number"
          aria-label={tField(lang, meta.labelKey).label}
          step={meta.pas ?? 'any'}
          value={Number(val ?? 0)}
          onChange={(e) => {
            const parsed = Number(e.target.value);
            handleFieldChange(
              meta.id,
              meta.type === 'integer' && Number.isFinite(parsed) ? Math.round(parsed) : parsed
            );
          }}
          className={`${inputClass} font-mono tabular-nums`}
        />
      );
    }

    return (
      <input
        type="text"
        aria-label={tField(lang, meta.labelKey).label}
        value={String(val ?? '')}
        onChange={(e) => handleFieldChange(meta.id, e.target.value)}
        className={inputClass}
      />
    );
  };

  return (
    <div className="space-y-6">
      {/* Barre supérieure : Profil, Enregistrer, Annuler, Réinitialiser, Comparer, Simple / Expert */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              {dict.pageTitle}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{dict.pageDesc}</p>
          </div>

          {/* Mode Simple / Expert (ne modifie jamais aucune valeur) */}
          <div className="flex items-center gap-3 shrink-0">
            <div
              role="group"
              aria-label="Niveau de configuration"
              className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-md"
            >
              {(['SIMPLE', 'EXPERT'] as NiveauParametre[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  data-testid={`mode-${mode.toLowerCase()}`}
                  onClick={() => setNiveauMode(mode)}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    niveauMode === mode
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {mode === 'SIMPLE' ? dict.modeSimple : dict.modeExpert}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Ligne gestion profil + actions Enregistrer / Annuler / Réinitialiser / Comparer */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Profil actif"
              value={activeProfileId}
              onChange={(e) => onSelectProfile(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-800 rounded-md bg-white dark:bg-slate-950 font-medium"
            >
              {visibleProfilesList.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nom} (v{p.versionCourante}){p.statut === 'ARCHIVE' ? ' [Archivé]' : ''}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                setProfileDialogMode('NEW');
                setProfileDialogName('');
              }}
              className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {dict.newProfileBtn}
            </button>
            <button
              type="button"
              onClick={() => {
                setProfileDialogMode('DUPLICATE');
                setProfileDialogName(`${activeProfile?.nom || 'Profil'} (copie)`);
              }}
              className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {dict.duplicateBtn}
            </button>
            <button
              type="button"
              onClick={() => {
                setProfileDialogMode('RENAME');
                setProfileDialogName(activeProfile?.nom || '');
              }}
              className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {dict.renameBtn}
            </button>
            {activeProfile && (
              <button
                type="button"
                onClick={() =>
                  onToggleArchiveProfile(
                    activeProfile.id,
                    activeProfile.statut === 'ARCHIVE' ? 'ACTIF' : 'ARCHIVE'
                  )
                }
                className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                {activeProfile.statut === 'ARCHIVE' ? dict.unarchiveBtn : dict.archiveBtn}
              </button>
            )}
            <label className="flex items-center gap-1.5 text-slate-500 cursor-pointer ml-1">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
              />
              <span>{lang === 'fr' ? 'Voir archivés' : 'Show archived'}</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="save-profile-btn"
              disabled={!validation.valide}
              onClick={async () => {
                const res = await onSaveProfile();
                setActionFeedback(
                  res.ok
                    ? lang === 'fr'
                      ? 'Nouvelle version enregistrée dans l’historique du profil.'
                      : 'New version saved to profile history.'
                    : res.error || 'Error'
                );
              }}
              className="px-3 py-1.5 rounded-md bg-slate-900 dark:bg-blue-600 text-white font-semibold hover:bg-slate-800 disabled:opacity-45 whitespace-nowrap shrink-0"
            >
              {dict.saveBtn}
              {hasUnsavedChanges ? ' *' : ''}
            </button>
            <button
              type="button"
              onClick={handleCancelEdits}
              className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {dict.cancelBtn}
            </button>
            <button
              type="button"
              onClick={handleResetDefaults}
              className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {dict.resetBtn}
            </button>
            <button
              type="button"
              data-testid="history-versions-btn"
              onClick={() => setShowHistoryDrawer((v) => !v)}
              className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {dict.historyBtn} ({activeProfile?.historiqueVersions.length || 0})
            </button>
            <button
              type="button"
              data-testid="compare-profiles-btn"
              onClick={() => setShowCompareDrawer((v) => !v)}
              className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {dict.compareBtn}
            </button>
            <button
              type="button"
              onClick={onExportProfileJson}
              className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {dict.exportBtn}
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {dict.importBtn}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={handleImportFile}
              className="hidden"
            />
          </div>
        </div>

        {/* Formulaire inline Nouveau / Dupliquer / Renommer profil */}
        {profileDialogMode && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!profileDialogName.trim()) return;
              if (profileDialogMode === 'NEW') {
                await onCreateOrDuplicateProfile(profileDialogName.trim());
              } else if (profileDialogMode === 'DUPLICATE' && activeProfile) {
                await onCreateOrDuplicateProfile(profileDialogName.trim(), activeProfile.id);
              } else if (profileDialogMode === 'RENAME' && activeProfile) {
                await onRenameProfile(activeProfile.id, profileDialogName.trim());
              }
              setProfileDialogMode(null);
            }}
            className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs"
          >
            <span className="font-semibold">
              {profileDialogMode === 'NEW'
                ? dict.newProfileBtn
                : profileDialogMode === 'DUPLICATE'
                ? dict.duplicateBtn
                : dict.renameBtn}
              :
            </span>
            <input
              type="text"
              value={profileDialogName}
              onChange={(e) => setProfileDialogName(e.target.value)}
              placeholder="Nom du profil…"
              className="px-2.5 py-1 border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-950"
              required
            />
            <button
              type="submit"
              className="px-3 py-1 rounded bg-slate-900 dark:bg-blue-600 text-white font-medium"
            >
              OK
            </button>
            <button
              type="button"
              onClick={() => setProfileDialogMode(null)}
              className="px-2.5 py-1 border border-slate-200 dark:border-slate-800 rounded"
            >
              {dict.cancelBtn}
            </button>
          </form>
        )}

        {/* Alertes garde-fou ou retour d'action */}
        {guardrailAlert && (
          <div
            data-testid="guardrail-alert"
            className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 rounded text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2"
          >
            <span>{guardrailAlert}</span>
            <button
              type="button"
              onClick={() => setGuardrailAlert(null)}
              className="font-mono underline"
            >
              OK
            </button>
          </div>
        )}
        {actionFeedback && (
          <div className="p-2.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded text-xs text-slate-700 dark:text-slate-300 flex items-center justify-between">
            <span>{actionFeedback}</span>
            <button
              type="button"
              onClick={() => setActionFeedback(null)}
              className="font-mono text-slate-400 hover:text-slate-700"
            >
              ×
            </button>
          </div>
        )}
      </div>

      {/* Tiroir Historique des Versions & Restauration sans effacer l'historique */}
      {showHistoryDrawer && activeProfile && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {dict.historyBtn} — {activeProfile.nom}
            </h3>
            <button
              type="button"
              onClick={() => setShowHistoryDrawer(false)}
              className="text-xs text-slate-500 hover:text-slate-900"
            >
              Fermer
            </button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs max-h-72 overflow-y-auto">
            {activeProfile.historiqueVersions.map((ver) => (
              <div
                key={ver.version}
                className="py-3 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    v{ver.version} · {formatDisplayTime(ver.dateUTC, 'Africa/Casablanca')} · {ver.auteur}
                  </div>
                  <div className="text-slate-600 dark:text-slate-300">{ver.resume}</div>
                  {ver.changements.length > 0 && (
                    <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 space-y-0.5">
                      {ver.changements.map((c) => (
                        <div key={c.parametreId}>
                          {c.parametreId} : {JSON.stringify(c.ancienneValeur)} →{' '}
                          {JSON.stringify(c.nouvelleValeur)}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  data-testid={`restore-version-${ver.version}`}
                  onClick={async () => {
                    const res = await onRestoreVersion(activeProfile.id, ver.version);
                    if (res.ok) {
                      setActionFeedback(
                        lang === 'fr'
                          ? `Version v${ver.version} restaurée dans une nouvelle version (historique conservé).`
                          : `Version v${ver.version} restored as a new version (history preserved).`
                      );
                    }
                  }}
                  className="px-2.5 py-1 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0 font-medium"
                >
                  {dict.restoreBtn}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Tiroir Comparaison côte à côte (B6) */}
      {showCompareDrawer && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {dict.compareTitle}
            </h3>
            <button
              type="button"
              onClick={() => setShowCompareDrawer(false)}
              className="text-xs text-slate-500 hover:text-slate-900"
            >
              Fermer
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end text-xs">
            <div>
              <label className="block text-slate-500 mb-1">Profil A</label>
              <select
                value={compareLeftId}
                onChange={(e) => {
                  setCompareLeftId(e.target.value);
                  setCompareLeftVer('');
                }}
                className={inputClass}
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nom}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Version A</label>
              <select
                value={compareLeftVer}
                onChange={(e) => setCompareLeftVer(e.target.value === '' ? '' : Number(e.target.value))}
                className={inputClass}
              >
                <option value="">Courante</option>
                {(profiles.find((p) => p.id === compareLeftId)?.historiqueVersions || []).map((v) => (
                  <option key={v.version} value={v.version}>
                    v{v.version}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Profil B</label>
              <select
                value={compareRightId}
                onChange={(e) => {
                  setCompareRightId(e.target.value);
                  setCompareRightVer('');
                }}
                className={inputClass}
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nom}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-500 mb-1">Version B</label>
              <select
                value={compareRightVer}
                onChange={(e) =>
                  setCompareRightVer(e.target.value === '' ? '' : Number(e.target.value))
                }
                className={inputClass}
              >
                <option value="">Courante</option>
                {(profiles.find((p) => p.id === compareRightId)?.historiqueVersions || []).map((v) => (
                  <option key={v.version} value={v.version}>
                    v{v.version}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              data-testid="run-compare-btn"
              disabled={comparing}
              onClick={handleRunCompare}
              className="px-3 py-2 rounded-md bg-slate-900 dark:bg-blue-600 text-white font-semibold hover:bg-slate-800 disabled:opacity-50"
            >
              {comparing ? 'Comparaison…' : dict.runCompareBtn}
            </button>
          </div>

          {compareResult && (
            <div className="space-y-4 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="py-2 px-3 text-left">Métrique</th>
                      <th className="py-2 px-3 text-right">{compareResult.gauche.label}</th>
                      <th className="py-2 px-3 text-right">{compareResult.droite.label}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                    <tr>
                      <td className="py-2 px-3 font-sans">Décision</td>
                      <td className="py-2 px-3 text-right font-semibold">{compareResult.gauche.decision}</td>
                      <td className="py-2 px-3 text-right font-semibold">{compareResult.droite.decision}</td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 font-sans">Confiance</td>
                      <td className="py-2 px-3 text-right">{compareResult.gauche.confiancePct} %</td>
                      <td className="py-2 px-3 text-right">{compareResult.droite.confiancePct} %</td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 font-sans">Espérance nette</td>
                      <td className="py-2 px-3 text-right">{compareResult.gauche.esperanceNettePct} %</td>
                      <td className="py-2 px-3 text-right">{compareResult.droite.esperanceNettePct} %</td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 font-sans">Probabilité de perte</td>
                      <td className="py-2 px-3 text-right">{compareResult.gauche.probabilitePertePct} %</td>
                      <td className="py-2 px-3 text-right">{compareResult.droite.probabilitePertePct} %</td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 font-sans">Drawdown P95</td>
                      <td className="py-2 px-3 text-right">-{compareResult.gauche.drawdownMaxP95Pct} %</td>
                      <td className="py-2 px-3 text-right">-{compareResult.droite.drawdownMaxP95Pct} %</td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 font-sans">Ratio R/R</td>
                      <td className="py-2 px-3 text-right">{compareResult.gauche.ratioRR}</td>
                      <td className="py-2 px-3 text-right">{compareResult.droite.ratioRR}</td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="text-xs space-y-1.5">
                <div className="font-semibold text-slate-800 dark:text-slate-200">
                  {dict.diffTitle} ({compareResult.differences.length})
                </div>
                {compareResult.differences.length === 0 ? (
                  <p className="text-slate-500">Aucun paramètre ne diffère.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px]">
                    {compareResult.differences.map((d) => (
                      <div
                        key={d.parametreId}
                        className="p-2 border border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20 rounded flex justify-between gap-2"
                      >
                        <span className="font-semibold">{d.parametreId}</span>
                        <span>
                          {JSON.stringify(d.valeurGauche)} vs {JSON.stringify(d.valeurDroite)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* B2 : Grille à 3 colonnes (Catégories | Réglages | Aperçu d'impact + Pipeline) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Colonne 1 : Catégories (3 col) */}
        <nav
          aria-label="Catégories de paramètres"
          className="xl:col-span-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-2 space-y-1"
        >
          {visibleCategories.map((cat) => {
            const cText = tCategory(lang, cat.id);
            const catParams = REGISTRE_PARAMETRES.filter(
              (p) => p.categorieId === cat.id && (niveauMode === 'EXPERT' || p.niveau === 'SIMPLE')
            );
            const modCount = catParams.filter(isFieldModified).length;
            const hasErr = catParams.some((p) => Boolean(validation.erreursParChamp[p.id]));
            const active = effectiveCatId === cat.id;

            return (
              <button
                key={cat.id}
                type="button"
                data-testid={`cat-btn-${cat.id}`}
                onClick={() => setActiveCatId(cat.id)}
                className={`w-full text-left px-3 py-2.5 rounded-md transition-colors flex items-center justify-between gap-2 text-xs ${
                  active
                    ? 'bg-slate-900 text-white dark:bg-blue-600 font-semibold'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                <span className="truncate">{cText.titre}</span>
                <span className="font-mono text-[11px] shrink-0">
                  {hasErr ? '!' : modCount > 0 ? `*${modCount}` : ''}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Colonne 2 : Réglages de la catégorie active (5 col) */}
        <section className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-5">
          <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {tCategory(lang, effectiveCatId).titre}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {tCategory(lang, effectiveCatId).description}
            </p>
          </div>

          <div className="space-y-5">
            {activeCategoryParams.map((meta) => {
              const txt = tField(lang, meta.labelKey);
              const modified = isFieldModified(meta);
              const fieldErr = validation.erreursParChamp[meta.id];
              const helpOpen = Boolean(openHelpIds[meta.id]);
              const rangeText =
                meta.plage.options && meta.plage.options.length > 0
                  ? meta.plage.options.join(' / ')
                  : `${meta.plage.min ?? '—'} .. ${meta.plage.max ?? '—'}`;

              return (
                <div
                  key={meta.id}
                  data-testid={`param-field-${meta.id}`}
                  className="pb-4 border-b border-slate-100 dark:border-slate-800 last:border-b-0 last:pb-0 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-900 dark:text-slate-100">
                        <span>{txt.label}</span>
                        <span className="font-mono text-slate-400">({meta.unite})</span>
                        {modified && (
                          <span className="font-mono text-amber-600 dark:text-amber-400">
                            · {dict.modifiedBadge}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {dict.rangeLabel} : {rangeText} · {dict.defaultLabel} :{' '}
                        {Array.isArray(meta.defaut)
                          ? meta.defaut.join(', ')
                          : String(meta.defaut).slice(0, 28)}
                      </div>
                    </div>

                    <button
                      type="button"
                      aria-label={`Aide ${txt.label}`}
                      onClick={() =>
                        setOpenHelpIds((prev) => ({ ...prev, [meta.id]: !prev[meta.id] }))
                      }
                      className="w-6 h-6 text-xs font-mono border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                    >
                      ?
                    </button>
                  </div>

                  {renderControl(meta)}

                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {txt.aide} · <span className="font-mono">{dict.exampleLabel} : {meta.exemple}</span>
                  </div>

                  {meta.gardeFou && (
                    <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                      {dict.guardrailLabel} : {txt.gardeFou}
                    </div>
                  )}

                  {fieldErr && (
                    <div className="text-xs text-red-600 dark:text-red-400 font-medium">
                      {fieldErr}
                    </div>
                  )}

                  {helpOpen && (
                    <div className="p-3 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded text-xs space-y-1 text-slate-600 dark:text-slate-300">
                      <p>{txt.explication}</p>
                      <p>
                        <span className="font-semibold">{dict.impactLabel} :</span> {txt.impact}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {dict.depsLabel} : {meta.dependances.join(', ')}
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Colonne 3 : Aperçu d'impact en direct (<300 ms) + Exécution A0–A10 (4 col) */}
        <aside className="xl:col-span-4 space-y-5 xl:sticky xl:top-6">
          {/* Aperçu d'impact */}
          <section
            data-testid="impact-preview-panel"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4"
          >
            <div className="flex items-baseline justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {dict.impactTitle}
              </h3>
              <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                {impact.calculDureeMs} ms
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs font-mono tabular-nums">
              <div className="p-2.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded">
                <div className="text-[11px] font-sans text-slate-500">{dict.estCompute}</div>
                <div className="font-semibold mt-0.5">
                  {impact.tempsCalculEstimeMs} ms ({impact.tempsCalculEstimeSec} s)
                </div>
              </div>
              <div className="p-2.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded">
                <div className="text-[11px] font-sans text-slate-500">{dict.lossesBeforePause}</div>
                <div className="font-semibold mt-0.5">{impact.pertesAvantPause} trade(s)</div>
              </div>
              <div className="p-2.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded">
                <div className="text-[11px] font-sans text-slate-500">{dict.maxTradeRisk}</div>
                <div className="font-semibold mt-0.5">
                  {impact.risqueMaxTradeMontant} ({impact.risqueMaxTradePct}%)
                </div>
              </div>
              <div className="p-2.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded">
                <div className="text-[11px] font-sans text-slate-500">{dict.maxDailyRisk}</div>
                <div className="font-semibold mt-0.5">
                  {impact.risqueMaxJourMontant} ({impact.risqueMaxJourPct}%)
                </div>
              </div>
            </div>

            <div className="text-xs font-mono flex justify-between pt-1 border-t border-slate-100 dark:border-slate-800">
              <span className="font-sans text-slate-500">{dict.estRoundTripCost}</span>
              <span className="font-semibold tabular-nums">{impact.coutAllerRetourEstimePct} %</span>
            </div>

            {/* Avertissements rouge (bloquants) et orange */}
            {impact.avertissementsRouge.length > 0 && (
              <div
                data-testid="red-warnings"
                className="p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded text-xs text-red-700 dark:text-red-300 space-y-1"
              >
                <div className="font-semibold">{dict.redBlocking}</div>
                {impact.avertissementsRouge.map((w, i) => (
                  <div key={i}>• {w}</div>
                ))}
              </div>
            )}

            {impact.avertissementsOrange.length > 0 && (
              <div
                data-testid="orange-warnings"
                className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded text-xs text-amber-800 dark:text-amber-200 space-y-1"
              >
                <div className="font-semibold">{dict.orangeWarnings}</div>
                {impact.avertissementsOrange.map((w, i) => (
                  <div key={i}>• {w}</div>
                ))}
              </div>
            )}

            {impact.avertissementsRouge.length === 0 && impact.avertissementsOrange.length === 0 && (
              <p className="text-xs text-emerald-700 dark:text-emerald-400">{dict.noWarnings}</p>
            )}

            {errorMsg && (
              <div className="p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded text-xs text-red-700 dark:text-red-300">
                {errorMsg}
              </div>
            )}

            <button
              type="button"
              disabled={impact.blocageAnalyse || isRunning}
              onClick={onRun}
              className="w-full py-2.5 px-4 text-sm font-semibold rounded-md bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-500 disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
            >
              {isRunning
                ? lang === 'fr'
                  ? 'Simulation & Audit en cours…'
                  : 'Running Simulation & Audit…'
                : lang === 'fr'
                ? 'Lancer l’analyse complète'
                : 'Run Full Analysis'}
            </button>
          </section>

          {/* Trace Orchestrateur A0 + Suite de tests B7 sans réseau */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Orchestrateur A0 — Pipeline
              </h3>
              <button
                type="button"
                disabled={runningParamsTests}
                onClick={handleRunParamsTests}
                className="px-2 py-1 text-[11px] font-mono border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {runningParamsTests ? 'Tests B7…' : dict.runTestsBtn}
              </button>
            </div>

            {paramsTests && (
              <div className="p-2.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded text-[11px] space-y-1">
                <div className="font-semibold flex justify-between">
                  <span>Suite Paramètres B7</span>
                  <span className="font-mono text-emerald-700 dark:text-emerald-400">
                    {paramsTests.reussis} / {paramsTests.total}
                  </span>
                </div>
                {paramsTests.tests.map((ti, idx) => (
                  <div key={idx} className="flex justify-between gap-2">
                    <span className="truncate text-slate-600 dark:text-slate-300">{ti.nom}</span>
                    <span className={ti.passe ? 'font-mono text-emerald-600' : 'font-mono text-red-600'}>
                      {ti.passe ? 'PASS' : 'FAIL'}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {trace.length === 0 ? (
                <div className="py-4 text-xs text-slate-500 dark:text-slate-400 text-center">
                  {lang === 'fr'
                    ? 'Aucune exécution lancée dans cette session.'
                    : 'No execution yet in this session.'}
                </div>
              ) : (
                trace.map((step, idx) => (
                  <div key={`${step.agent}-${idx}`} className="py-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs font-medium text-slate-900 dark:text-slate-100">
                        <span className="font-mono font-semibold">{step.agent}</span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{step.libelle}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {step.detail}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span
                        className={`text-xs font-mono font-semibold ${
                          step.statut === 'OK'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : step.statut === 'AVERTISSEMENT'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {step.statut}
                      </span>
                      <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                        {step.dureeMs} ms
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
};
