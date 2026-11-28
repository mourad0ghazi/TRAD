import { DEFAULT_SENTIMENT_CSV } from '../config/settings.ts';
import { JeuDonnees, ParametresAnalyse, RapportAgent, VerdictAgent } from '../types.ts';

export interface ArticleSentiment {
  dateISO: string;
  titre: string;
  source: string;
}

const LEXIQUE_HAUSSIER = [
  'hausse', 'haussier', 'progression', 'rebond', 'croissance', 'soutient', 'reprise',
  'accumulation', 'solide', 'positif', 'record', 'dépasse', 'optimisme', 'expansion',
  'bullish', 'rally', 'surge', 'growth', 'beat', 'outperform', 'upgrade', 'strong', 'gain',
];

const LEXIQUE_BAISSIER = [
  'baisse', 'baissier', 'chute', 'krach', 'récession', 'risque', 'prudence', 'crainte',
  'contraction', 'faible', 'négatif', 'pression', 'dégradation', 'inflation', 'tensions',
  'bearish', 'crash', 'drop', 'miss', 'downgrade', 'recession', 'weak', 'loss', 'selloff',
];

export function parseSentimentCsv(csvText: string): ArticleSentiment[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (lines.length <= 1) return [];

  const articles: ArticleSentiment[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    if (cols.length < 2) continue;
    const ts = Date.parse(cols[0]);
    if (Number.isNaN(ts)) continue;
    articles.push({
      dateISO: new Date(ts).toISOString(),
      titre: cols[1],
      source: cols[2] || 'Source locale',
    });
  }
  return articles;
}

function scoreHeadline(titre: string): number {
  const tokens = titre
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/);
  let pos = 0;
  let neg = 0;
  for (const tok of tokens) {
    if (!tok) continue;
    if (LEXIQUE_HAUSSIER.some((w) => w.normalize('NFD').replace(/[\u0300-\u036f]/g, '') === tok)) {
      pos++;
    }
    if (LEXIQUE_BAISSIER.some((w) => w.normalize('NFD').replace(/[\u0300-\u036f]/g, '') === tok)) {
      neg++;
    }
  }
  if (pos === 0 && neg === 0) return 0;
  return (pos - neg) / (pos + neg);
}

/**
 * Agent A4 — Analyste Sentiment :
 * - Lit les actualités CSV (filtrées <= decisionTimestamp, anti look-ahead)
 * - Lexique bilingue FR/EN avec décroissance exponentielle par ancienneté (demi-vie 24 h)
 * - Signale si le volume d'actualités est insuffisant
 */
export function executerAnalysteSentiment(
  _donnees: JeuDonnees,
  parametres: ParametresAnalyse,
  demiVieHeures = 24
): RapportAgent {
  const t0 = performance.now();
  const csv = parametres.sentimentCsvCustom ?? DEFAULT_SENTIMENT_CSV;
  const allArticles = parseSentimentCsv(csv);
  const decisionMs = Date.parse(parametres.decisionTimestamp);

  // Règle anti look-ahead : exclure tout article publié après decisionTimestamp
  const articlesValides = allArticles.filter((a) => Date.parse(a.dateISO) <= decisionMs);
  const articlesIgnoresFutur = allArticles.length - articlesValides.length;

  if (articlesValides.length === 0) {
    return {
      id: 'A4',
      nom: 'Analyste Sentiment',
      verdict: 'NEUTRE',
      score: 0,
      confiance: 0.15,
      explications: ["Aucune actualité disponible avant l'instant de décision : score neutre par défaut."],
      hypotheses: ["Décroissance exponentielle paramétrée avec demi-vie de 24 h."],
      limites: ["Nombre d'actualités nul (confiance fortement réduite)."],
      metriques: {
        articlesAnalyses: 0,
        articlesIgnoresFutur,
        demiVieHeures,
      },
      dureeMs: Number((performance.now() - t0).toFixed(2)),
      statut: 'DEGRADE',
    };
  }

  let weightedSum = 0;
  let weightTotal = 0;
  const lambda = Math.LN2 / Math.max(1, demiVieHeures);

  for (const art of articlesValides) {
    const ageHeures = Math.max(0, (decisionMs - Date.parse(art.dateISO)) / 3600_000);
    const weight = Math.exp(-lambda * ageHeures);
    const raw = scoreHeadline(art.titre);
    weightedSum += raw * weight;
    weightTotal += weight;
  }

  const score = Math.max(-1, Math.min(1, Number((weightTotal > 0 ? weightedSum / weightTotal : 0).toFixed(4))));
  const insuffisant = articlesValides.length < 3;
  let confiance = insuffisant ? 0.32 : Math.min(0.82, 0.45 + articlesValides.length * 0.06);
  confiance = Number(confiance.toFixed(3));

  const verdict: VerdictAgent = score > 0.15 ? 'HAUSSIER' : score < -0.15 ? 'BAISSIER' : 'NEUTRE';

  const explications = [
    `${articlesValides.length} actualité(s) antérieure(s) à la décision analysée(s) avec pondération exponentielle (demi-vie ${demiVieHeures} h).`,
    insuffisant
      ? `Volume d'actualités insuffisant (< 3 articles) : confiance réduite à ${(confiance * 100).toFixed(0)} %.`
      : `Score lexical bilingue FR/EN pondéré : ${score >= 0 ? '+' : ''}${score.toFixed(2)}.`,
  ];
  if (articlesIgnoresFutur > 0) {
    explications.push(`${articlesIgnoresFutur} article(s) postérieur(s) à l'instant de décision exclu(s) (anti look-ahead).`);
  }

  return {
    id: 'A4',
    nom: 'Analyste Sentiment',
    verdict,
    score,
    confiance,
    explications,
    hypotheses: [
      `Scoring par dictionnaire financier FR/EN (architecture prête pour modèle FinBERT).`,
      `Pondération décroissante selon l'âge des dépêches (demi-vie ${demiVieHeures} h).`,
    ],
    limites: [
      `L'analyse lexicale sur titres seuls ne capte pas toujours l'ironie ni le contexte macro global.`,
      insuffisant ? `Échantillon réduit (< 3 articles).` : `Absence de pondération par audience réelle des médias.`,
    ],
    metriques: {
      articlesAnalyses: articlesValides.length,
      articlesIgnoresFutur,
      demiVieHeures,
      scorePondere: score,
    },
    dureeMs: Number((performance.now() - t0).toFixed(2)),
    statut: insuffisant ? 'DEGRADE' : 'OK',
  };
}
