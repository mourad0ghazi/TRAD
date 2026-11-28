# Spécification — Espace graphique personnalisable & Moteur de décision finale

## 1. Architecture de l'espace graphique personnalisable

- **Panneaux modulaires** : grille flexible avec panneaux déplaçables (réordonnancement haut/bas/gauche/droite), redimensionnables par poignées ou curseur de largeur/hauteur, masquables/affichables, agrandissement et **mode plein écran (touche `F`)**.
- **Mises en page prédéfinies** :
  - `Trader` : graphique principal large (75 %) + panneau conversation/étapes latéral (25 %).
  - `Analyse` : graphique + sous-panneaux indicateurs (RSI, MACD, ATR, Volume) + panneau outils de dessin.
  - `Décision` : graphique + faisceau de 100 trajectoires + arbre de scénarios + synthèse A8.
  - `Mobile` : empilement vertical pleine largeur optimisé tactile.
- **Persistance utilisateur** : profils de mise en page nommés, modèles d'indicateurs nommés, thème clair/sombre et palette personnalisée sauvegardés côté serveur (`/api/workspace/prefs`) et synchronisés localement, avec bouton **« Réinitialiser »**.
- **Calque de dessins séparé** : outils (`tendance`, `niveau`, `canal`, `zone`, `flèche`, `texte`, `mesure`) stockés par couple `(actif, uniteTemps)` avec verrouillage et suppression, **strictement isolés** des annotations système (`A2–A5`).

## 2. Honnêteté statistique : ce que signifie « analyser toutes les possibilités »

« Analyser toutes les possibilités » ne signifie **jamais** énumérer exhaustivement tous les futurs possibles ni garantir un résultat certain. Cela signifie explorer **100 000 trajectoires stochastiques** (Bootstrap par blocs, GBM ou GARCH) issues de la distribution empirique historique afin d'estimer des **probabilités conditionnelles**, des **percentiles** (`P5`, `P25`, `P50`, `P75`, `P95`) et une **espérance nette après coûts**, tout en corrigeant le biais d'essais multiples via le *Deflated Sharpe Ratio*.

## 3. Organisation du moteur de décision finale (A5 → A7 → A9 → A8 → A10)

1. **Simulation A5** : 100 000 trajectoires, faisceau visuel de 100 trajectoires + bande des percentiles, drawdown médian et P95, durée médiane, espérance nette après coûts.
2. **Arbre de scénarios** : 3 branches (`HAUSSIER`, `NEUTRE`, `BAISSIER`) dont les probabilités sont dérivées directement de la simulation A5.
3. **Questions Pro A7** : 36 questions sourcées (`agent + donnée`) avec niveau de certitude ou mention *« Donnée insuffisante »*.
4. **Règles de décision A8 (ordre strict)** : `Audit BLOQUÉ` → `Veto Risque A6` → `Confiance < seuil` → `Espérance > 0 & P(perte) < 50 % & accord agents` → sinon `ATTENDRE`.
5. **Journalisation immuable A10** : ajout uniquement (aucun écrasement d'une décision antérieure).

## 4. Risques & Hypothèses

- Les modèles reposent sur la stationnarité locale des rendements passés et ne prévoient pas les chocs exogènes imprévus.
- Un lag réseau > 60 s bascule l'affichage en `DIFFÉRÉ` (gris) sans jamais figer de fausses cotes comme « LIVE ».
