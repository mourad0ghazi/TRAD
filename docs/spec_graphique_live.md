# Spécification — Graphique Live piloté par la conversation (`spec_graphique_live.md`)

## 1. Comparatif technique et choix d'architecture

| Critère | Streamlit + WebSocket | Express/FastAPI + React + `lightweight-charts` |
| :--- | :--- | :--- |
| **Mise à jour temps réel** | Re-rendu complet du script à chaque tick (`st.rerun`) | Mise à jour incrémentale O(1) via `series.update(bougie)` à 60 fps |
| **Synchronisation bidirectionnelle** | Limitée entre graphe et liste d'étapes | Native : clic sur étape ↔ focus sur annotation et survol info-bulle |
| **Protocole WebSocket** | Couche interne Tornado difficile à contrôler finement | Serveur `ws` dédié (`/ws/live`) avec backoff client `1, 2, 5, 10 s` |
| **Charge CPU** | Élevée sur flux continu multi-clients | Faible : seul le delta bougie/prix transite sur le réseau |

**Décision retenue** : **Express (Node.js) + WebSocket (`ws`) + React + TradingView `lightweight-charts` v5**.

## 2. Schéma de la commande graphique (`CommandeGraphique`)

- `id` : identifiant unique de commande
- `horodatageUTC` : horodatage ISO UTC de création
- `actif` : symbole financier (ex. `EURUSD=X`, `BTC-USD`, `^GSPC`)
- `uniteTemps` : `'1h' | '4h' | '1d'`
- `mode` : `'LIVE' | 'DIFFERE' | 'FIGE'` (`DIFFERE` automatique si retard > 60 s)
- `dateFigeeUTC` : date d'instantané obligatoire en mode `FIGE`
- `annotations[]` : liste typée (`NIVEAU`, `ZONE`, `FLECHE`, `PASTILLE`, `SCENARIO_TIRET`, `EVENEMENT`, `CONDITION`) avec **référence agent obligatoire** (`A2`, `A3`, `A4`, `A5`) et couleurs normalisées (`#2962ff`, `#ef5350`, `#26a69a`, `#787b86`, `#f0b90b`)
- `etapes[]` : liste ordonnée sous le graphique avec `actionCondition`, `niveau`, `sourceAgent`, `raison`, `conditionInvalidation` (obligatoire), `statut` (`A_VENIR | ATTEINT | INVALIDE`)
- `hashCommande` : empreinte de traçabilité journalisée côté serveur

## 3. Protocole WebSocket (`/ws/live`)

- **Messages entrants (Client → Serveur)** :
  - `abonnement` : `{ actif, uniteTemps, mode, dateFigeeUTC? }`
  - `desabonnement` : `{ actif }`
  - `commande` : `{ commande: CommandeGraphique }`
  - `ping` / contrôles de test (`simuler_retard`, `simuler_tick_prix`)
- **Messages sortants (Serveur → Client)** :
  - `init_historique` : bougies historiques initiales + hash + décalage
  - `bougie` : mise à jour incrémentale de la dernière bougie OHLCV
  - `prix` : dernier prix + `lagSeconds` + `modeDonnees` (`LIVE` ou `DIFFERE` si > 60 s)
  - `statut_etape` : mise à jour automatique (`A_VENIR`, `ATTEINT`, `INVALIDE`)
  - `commande_appliquee` : accusé de journalisation serveur
  - `erreur` : rejet structuré sans altérer le graphique actif

## 4. Risques identifiés et parades

1. **Coupure réseau** : reconnexion automatique avec backoff `[1, 2, 5, 10] s`, indicateur passé au gris (`DIFFÉRÉ / Hors ligne`).
2. **Données périmées (> 60 s)** : bascule automatique en `DIFFÉRÉ`, badge gris avec heure exacte en `Africa/Casablanca`.
3. **Commande invalide ou hallucination de prix** : l'interpréteur ne choisit que des paramètres et réutilise exclusivement les niveaux calculés par A2–A5 ; toute annotation sans source ou étape sans invalidation est rejetée avant modification du graphique.
4. **Charge CPU** : `series.update()` incrémental pour les ticks au lieu de recharger toute la série, et limitation des trajectoires simulation à un sous-ensemble visuel balisé `"simulation"`.
