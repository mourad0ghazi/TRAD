# Spécification — Page Paramètres Professionnelle (Registre, Validation, Profils & Comparaison)

## 1. Registre central unique (`src/trading_agents/config/registre.ts`)
- Un fichier unique décrit l'ensemble des **10 catégories** et tous leurs paramètres (`id`, `categorieId`, `type`, `unite`, `plage`, `pas`, `defaut`, `labelKey`, `aideKey`, `explicationKey`, `exemple`, `niveau`, `impactKey`, `dependances`, `gardeFou`, `gardeFouMessageKey`).
- Tous les libellés, aides et messages sont bilingues (`fr` / `en`) via `src/trading_agents/i18n.ts`.

## 2. Modes Simple / Expert & Interface à 3 colonnes
- **Barre supérieure** : sélecteur de profil, `Enregistrer`, `Annuler`, `Réinitialiser`, `Comparer`, `Historique versions`, `Exporter JSON`, `Importer JSON`, et sélecteur `Mode Simple / Mode Expert`.
- **Mode Simple** : masque les catégories `2, 5, 6, 7, 10` et les paramètres experts sans modifier aucune valeur sous-jacente.
- **3 colonnes** : Catégories (gauche) | Réglages détaillés avec `?` et indicateur `modifié` (centre) | Aperçu d'impact en direct `< 300 ms` + Trace Pipeline A0 (droite).

## 3. Contrôles croisés & Garde-fous non désactivables
- **Contrôles croisés** :
  1. `risqueParTradePct <= perteJournaliereMaxPct`
  2. Cohérence `Stop < Entrée < Objectif` (ou inverse short) en mode `MANUEL`
  3. Durée estimée <= `dureeMaxCalculSec` (défaut `300 s`)
  4. `partTrainPct + partValidationPct + partTestPct === 100`
  5. `verrouTestFinal === true`
- **Garde-fous non désactivables** : `modeExecution='PAPER'`, `vetoRisqueActif=true`, `auditObligatoire=true`, `coutsInclusObligatoire=true`, `interditLevier=true`, `interditVenteDecouvert=true`, `seuilConfiancePct >= 40`. Toute tentative de désactivation affiche le message de garde-fou sans modifier la valeur.

## 4. Profils, Versions & Comparaison
- Persistance serveur (`data/profiles.json`) : création, duplication, renommage, archivage, export/import JSON, historique immuable des versions et restauration créant une nouvelle version sans effacer l'historique.
- Traçabilité A10 : chaque décision consigne `profilId`, `profilNom`, `profilVersion` et peut être rejouée.
- Comparaison A/B côte à côte (`POST /api/profiles/compare`) avec mise en évidence des paramètres divergents.
