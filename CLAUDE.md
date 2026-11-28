# CLAUDE.md — Constitution du projet QuantAgents (A0 à A10)

## 1. MISSION
Construire un système multi-agents (`A0` à `A10`) qui analyse un actif financier, simule `100 000` scénarios de marché par défaut et propose une décision argumentée (`ACHETER` / `VENDRE` / `ATTENDRE`) après réglage explicite des paramètres par l'utilisateur.

## 2. RÈGLES ABSOLUES (non négociables)
1. **Mode PAPER par défaut** : Aucun ordre réel ne peut être envoyé sans un triple verrou explicite (variable d'environnement + confirmation dans l'interface + fichier de licence local).
2. **Anti look-ahead strict** : Aucune donnée postérieure à l'instant de décision ne doit être utilisée. Toute série temporelle est tronquée à `decisionTimestamp` avant transmission aux agents. Un test automatique vérifie cette propriété.
3. **Correction statistique (Deflated Sharpe Ratio)** : Les `100 000` scénarios et les essais successifs comptent comme tests multiples ; toute métrique de Sharpe est corrigée par le *Deflated Sharpe Ratio* en fonction du nombre total d'essais journalisés.
4. **Coûts réels toujours inclus** : Commissions, spread, glissement (slippage) aléatoire et coût de financement journalier sont appliqués à l'entrée et à la sortie.
5. **Secrets protégés** : Les clés API ne sont jamais écrites dans le code ni commitées. Utiliser `.env` et `.env.example`.
6. **Mention obligatoire** : Chaque décision et chaque rapport affiche : *"Ceci n'est pas un conseil financier."*
7. **Priorité absolue au Risque** : Le veto de l'agent Risque (`A6`) ne peut jamais être contourné.
8. **Seuil de confiance** : Si la confiance globale est inférieure à `60 %` (ou au seuil paramétré), la décision est obligatoirement `ATTENDRE`.

## 3. ORGANISATION DU CODE
- `src/trading_agents/types.ts` : Contrats de données partagés.
- `src/trading_agents/config/` : Validation des paramètres et configuration des poids/questions.
- `src/trading_agents/data/` : Agent `A1` (Data Steward), qualité, cache, anti look-ahead.
- `src/trading_agents/agents/` : Un agent = un fichier (`orchestrator.ts` A0, `technical.ts` A2, `macro.ts` A3, `sentiment.ts` A4, `risk.ts` A6, `questioner.ts` A7, `decider.ts` A8, `auditor.ts` A9, `journal.ts` A10). Un agent ne modifie jamais la sortie d'un autre agent.
- `src/trading_agents/engine/` : Agent `A5` Simulateur Monte Carlo vectorisé (Block Bootstrap, GBM, GARCH), moteur de coûts, validation walk-forward & Deflated Sharpe.
- `src/components/` & `src/App.tsx` : Interface web bilingue (FR/EN) séparée de la logique métier.
- `server.ts` : Serveur Express servant les connecteurs de marché, la persistance du journal et l'application Vite.
- `docs/` : Journal des décisions et documentation d'architecture.

## 4. STANDARDS
- Typage strict TypeScript (`tsc --noEmit`), validation stricte des paramètres.
- Docstrings et commentaires métier en français.
- Format de commit : `type: description` (`feat`, `fix`, `docs`, `test`, `refactor`).

## 5. WORKFLOW
1. Lire `CLAUDE.md` et `docs/decisions_log.md`.
2. Planifier en 5 étapes maximum.
3. Valider / exécuter.
4. Coder proprement de manière modulaire.
5. Vérifier compilation, lint et tests automatisés.
6. Mettre à jour `docs/decisions_log.md`.
7. Résumer ce qui a été fait et ce qui reste.

## 6. GLOSSAIRE
- **OHLCV** : Open, High, Low, Close, Volume — données d'une bougie de marché.
- **Drawdown** : Baisse maximale mesurée d'un sommet à un creux sur une courbe de capital.
- **Sharpe Ratio** : Rendement excédentaire divisé par la volatilité des rendements.
- **Deflated Sharpe Ratio (DSR)** : Ratio de Sharpe ajusté du biais de sélection multiple (nombre d'essais), de l'asymétrie et de l'aplatissement.
- **Walk-Forward** : Validation hors échantillon sur fenêtres glissantes (entraînement / validation / test isolé).
- **Slippage** : Écart entre le prix théorique d'exécution et le prix réellement obtenu.
- **Monte Carlo** : Simulation stochastique générant des milliers de trajectoires possibles de prix.
- **Look-ahead bias** : Biais consistant à utiliser involontairement une information postérieure à l'instant de décision.
