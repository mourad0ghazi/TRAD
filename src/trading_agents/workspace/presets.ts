import {
  IndicatorConfig,
  IndicatorTemplate,
  PanelLayoutItem,
  PresetLayoutName,
  WorkspacePreferences,
} from './types.ts';

export const PRESET_LAYOUTS: Record<PresetLayoutName, PanelLayoutItem[]> = {
  Trader: [
    { id: 'chart', titre: 'Graphique & Dessins', visible: true, order: 0, colSpan: 8, heightPx: 460 },
    { id: 'chat', titre: 'Assistant Graphique', visible: true, order: 1, colSpan: 4, heightPx: 460 },
    { id: 'steps', titre: 'Que faire sur ce graphique', visible: true, order: 2, colSpan: 8, heightPx: 280 },
    { id: 'simulation', titre: 'Faisceau & Arbre de scénarios', visible: true, order: 3, colSpan: 4, heightPx: 280 },
  ],
  Analyse: [
    { id: 'chart', titre: 'Graphique & Dessins', visible: true, order: 0, colSpan: 12, heightPx: 520 },
    { id: 'simulation', titre: 'Faisceau & Arbre de scénarios', visible: true, order: 1, colSpan: 6, heightPx: 300 },
    { id: 'steps', titre: 'Que faire sur ce graphique', visible: true, order: 2, colSpan: 6, heightPx: 300 },
    { id: 'chat', titre: 'Assistant Graphique', visible: false, order: 3, colSpan: 4, heightPx: 420 },
  ],
  Décision: [
    { id: 'simulation', titre: 'Faisceau & Arbre de scénarios', visible: true, order: 0, colSpan: 6, heightPx: 320 },
    { id: 'steps', titre: 'Que faire sur ce graphique', visible: true, order: 1, colSpan: 6, heightPx: 320 },
    { id: 'chart', titre: 'Graphique & Dessins', visible: true, order: 2, colSpan: 8, heightPx: 420 },
    { id: 'chat', titre: 'Assistant Graphique', visible: true, order: 3, colSpan: 4, heightPx: 420 },
  ],
  Mobile: [
    { id: 'chart', titre: 'Graphique & Dessins', visible: true, order: 0, colSpan: 12, heightPx: 360 },
    { id: 'steps', titre: 'Que faire sur ce graphique', visible: true, order: 1, colSpan: 12, heightPx: 260 },
    { id: 'simulation', titre: 'Faisceau & Arbre de scénarios', visible: true, order: 2, colSpan: 12, heightPx: 260 },
    { id: 'chat', titre: 'Assistant Graphique', visible: true, order: 3, colSpan: 12, heightPx: 360 },
  ],
};

export const DEFAULT_INDICATORS: IndicatorConfig[] = [
  { id: 'ind-sma20', type: 'SMA', enabled: true, period: 20, color: '#2962ff', pane: 'MAIN' },
  { id: 'ind-ema50', type: 'EMA', enabled: false, period: 50, color: '#f59e0b', pane: 'MAIN' },
  { id: 'ind-vwma20', type: 'VWMA', enabled: false, period: 20, color: '#8b5cf6', pane: 'MAIN' },
  { id: 'ind-bb20', type: 'BOLLINGER', enabled: false, period: 20, stdDev: 2, color: '#0ea5e9', pane: 'MAIN' },
  { id: 'ind-vwap', type: 'VWAP', enabled: false, period: 14, color: '#ec4899', pane: 'MAIN' },
  { id: 'ind-ichi', type: 'ICHIMOKU', enabled: false, period: 9, period2: 26, period3: 52, color: '#14b8a6', pane: 'MAIN' },
  { id: 'ind-vol', type: 'VOLUME', enabled: true, period: 1, color: '#64748b', pane: 'MAIN' },
  { id: 'ind-rsi14', type: 'RSI', enabled: false, period: 14, color: '#6366f1', pane: 'SUB_RSI' },
  { id: 'ind-macd', type: 'MACD', enabled: false, period: 12, period2: 26, period3: 9, color: '#2563eb', pane: 'SUB_MACD' },
  { id: 'ind-atr14', type: 'ATR', enabled: false, period: 14, color: '#f97316', pane: 'SUB_ATR' },
];

export const DEFAULT_INDICATOR_TEMPLATES: IndicatorTemplate[] = [
  {
    name: 'Tendance Classique (SMA20 + Volume)',
    indicators: DEFAULT_INDICATORS,
  },
  {
    name: 'Momentum & Volatilité (EMA50 + BB + RSI + ATR)',
    indicators: DEFAULT_INDICATORS.map((ind) => ({
      ...ind,
      enabled: ['EMA', 'BOLLINGER', 'RSI', 'ATR', 'VOLUME'].includes(ind.type),
    })),
  },
  {
    name: 'Ichimoku & MACD',
    indicators: DEFAULT_INDICATORS.map((ind) => ({
      ...ind,
      enabled: ['ICHIMOKU', 'MACD', 'VOLUME'].includes(ind.type),
    })),
  },
];

export function createDefaultWorkspacePreferences(): WorkspacePreferences {
  return {
    userId: 'default-trader',
    activeLayoutName: 'Trader',
    panels: PRESET_LAYOUTS.Trader.map((p) => ({ ...p })),
    savedLayouts: [],
    chartType: 'CANDLESTICK',
    scaleKind: 'LINEAR',
    favoriteTimeframes: ['1h', '4h', '1d'],
    colors: {
      upColor: '#26a69a',
      downColor: '#ef5350',
      lineColor: '#2962ff',
      entryColor: '#2962ff',
      stopColor: '#ef5350',
      targetColor: '#26a69a',
    },
    indicators: DEFAULT_INDICATORS.map((i) => ({ ...i })),
    indicatorTemplates: DEFAULT_INDICATOR_TEMPLATES.map((t) => ({
      ...t,
      indicators: t.indicators.map((i) => ({ ...i })),
    })),
    drawingsByKey: {},
  };
}
