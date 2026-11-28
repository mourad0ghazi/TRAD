import {
  ChangementParametre,
  Langue,
  ParametresAnalyse,
  ProfilParametres,
  VersionProfil,
} from '../types.ts';
import { getParamValue, REGISTRE_PARAMETRES } from './registre.ts';
import { createDefaultParametres } from './settings.ts';
import { normaliserAvecGardeFous, validerParametresComplets } from './validation.ts';

export function clonerParametres(p: ParametresAnalyse): ParametresAnalyse {
  return JSON.parse(JSON.stringify(p)) as ParametresAnalyse;
}

export function calculerDiffParametres(
  ancien: ParametresAnalyse,
  nouveau: ParametresAnalyse
): ChangementParametre[] {
  const diffs: ChangementParametre[] = [];
  for (const meta of REGISTRE_PARAMETRES) {
    const a = getParamValue(ancien, meta.id);
    const b = getParamValue(nouveau, meta.id);
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      diffs.push({
        parametreId: meta.id,
        ancienneValeur: a,
        nouvelleValeur: b,
      });
    }
  }
  return diffs;
}

export function creerProfilInitial(
  nom = 'Profil Standard',
  description = 'Configuration équilibrée par défaut (100 000 scénarios, risque 1 %, Mode PAPER).',
  params?: ParametresAnalyse,
  id = 'profil-standard'
): ProfilParametres {
  const now = new Date().toISOString();
  const base = normaliserAvecGardeFous(clonerParametres(params || createDefaultParametres()));
  base.profilId = id;
  base.profilNom = nom;
  base.profilVersion = 1;

  const v1: VersionProfil = {
    version: 1,
    dateUTC: now,
    auteur: base.auteurProfil || 'trader-principal',
    resume: 'Version initiale',
    changements: [],
    snapshot: clonerParametres(base),
  };

  return {
    id,
    nom,
    description,
    statut: 'ACTIF',
    creeLeUTC: now,
    modifieLeUTC: now,
    versionCourante: 1,
    parametres: base,
    historiqueVersions: [v1],
  };
}

export function appliquerModificationProfil(
  profil: ProfilParametres,
  nouveauxParametres: ParametresAnalyse,
  resume = 'Mise à jour des paramètres',
  auteur?: string
): { profil: ProfilParametres; erreur?: string } {
  const normalized = normaliserAvecGardeFous(clonerParametres(nouveauxParametres));
  const check = validerParametresComplets(normalized, 'fr');
  if (!check.valide) {
    return { profil, erreur: check.erreurs[0] };
  }

  const changements = calculerDiffParametres(profil.parametres, normalized);
  const nextVersion = profil.versionCourante + 1;
  const now = new Date().toISOString();
  const resolvedAuthor = auteur || normalized.auteurProfil || 'trader-principal';

  normalized.profilId = profil.id;
  normalized.profilNom = profil.nom;
  normalized.profilVersion = nextVersion;

  const newEntry: VersionProfil = {
    version: nextVersion,
    dateUTC: now,
    auteur: resolvedAuthor,
    resume:
      changements.length > 0
        ? `${resume} (${changements.length} paramètre(s) modifié(s))`
        : resume,
    changements,
    snapshot: clonerParametres(normalized),
  };

  return {
    profil: {
      ...profil,
      modifieLeUTC: now,
      versionCourante: nextVersion,
      parametres: normalized,
      historiqueVersions: [newEntry, ...profil.historiqueVersions],
    },
  };
}

export function restaurerVersionProfil(
  profil: ProfilParametres,
  targetVersion: number,
  auteur?: string
): { profil: ProfilParametres; erreur?: string } {
  const found = profil.historiqueVersions.find((v) => v.version === targetVersion);
  if (!found) {
    return { profil, erreur: `Version v${targetVersion} introuvable dans l’historique.` };
  }
  return appliquerModificationProfil(
    profil,
    found.snapshot,
    `Restauration de la version v${targetVersion}`,
    auteur
  );
}

export function exporterProfilJSON(profil: ProfilParametres): string {
  return JSON.stringify(
    {
      format: 'quantagents-profil-v1',
      exportDateUTC: new Date().toISOString(),
      profil,
    },
    null,
    2
  );
}

export function importerProfilJSON(
  rawJson: string,
  lang: Langue = 'fr'
): { profil?: ProfilParametres; erreur?: string } {
  try {
    const parsed = JSON.parse(rawJson) as {
      format?: string;
      profil?: ProfilParametres;
      parametres?: ParametresAnalyse;
      actif?: string;
    };

    const now = new Date().toISOString();

    if (parsed.profil && parsed.profil.parametres) {
      const p = parsed.profil;
      const merged = normaliserAvecGardeFous({
        ...createDefaultParametres(),
        ...p.parametres,
      });
      const check = validerParametresComplets(merged, lang);
      if (!check.valide) {
        return { erreur: check.erreurs[0] };
      }
      const newId = `prof-${Date.now().toString(36)}`;
      merged.profilId = newId;
      merged.profilNom = p.nom;
      merged.profilVersion = p.versionCourante || 1;
      return {
        profil: {
          ...p,
          id: newId,
          statut: 'ACTIF',
          modifieLeUTC: now,
          parametres: merged,
          historiqueVersions:
            Array.isArray(p.historiqueVersions) && p.historiqueVersions.length > 0
              ? p.historiqueVersions
              : [
                  {
                    version: 1,
                    dateUTC: now,
                    auteur: merged.auteurProfil || 'import',
                    resume: 'Profil importé',
                    changements: [],
                    snapshot: clonerParametres(merged),
                  },
                ],
        },
      };
    }

    // Compatibilité import brut ParametresAnalyse
    const rawParams = parsed.parametres || (parsed.actif ? (parsed as unknown as ParametresAnalyse) : null);
    if (rawParams) {
      const merged = normaliserAvecGardeFous({
        ...createDefaultParametres(),
        ...rawParams,
      });
      const check = validerParametresComplets(merged, lang);
      if (!check.valide) {
        return { erreur: check.erreurs[0] };
      }
      const id = `prof-${Date.now().toString(36)}`;
      return {
        profil: creerProfilInitial(
          merged.profilNom || `Import ${merged.actif}`,
          'Profil importé depuis JSON',
          merged,
          id
        ),
      };
    }

    return {
      erreur:
        lang === 'fr'
          ? 'Format JSON de profil non reconnu.'
          : 'Unrecognized profile JSON format.',
    };
  } catch {
    return {
      erreur: lang === 'fr' ? 'Fichier JSON invalide.' : 'Invalid JSON file.',
    };
  }
}
