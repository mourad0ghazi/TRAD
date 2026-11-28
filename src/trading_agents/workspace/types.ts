/**
 * Modèle de données pour l'espace graphique personnalisable :
 * profil utilisateur, mises en page prédéfinies/personnalisées,
 * modèles d'indicateurs et dessins par (actif, unité de temps).
 */

export type ChartSeriesType = 'CANDLESTICK' | 'OHLC' | 'LINE' | 'AREA' | 'HEIKIN_ASHI';
export type PriceScaleKind = 'LINEAR' | 'LOG';
export type PresetLayoutName = 'Trader' | 'Analyse' | 'Décision' | 'Mobile';

export type PanelId = 'chart' | 'steps' | 'chat' | 'simulation';

export interface PanelLayoutItem {
  id: PanelId;
  titre: string;
  visible: boolean;
  order: number;
  colSpan: number; // sur 12 colonnes (desktop)
  heightPx: number;
}

export interface CustomThemeColors {
  upColor: string;
  downColor: string;
  lineColor: string;
  entryColor: string;
  stopColor: string;
  targetColor: string;
}

export interface IndicatorConfig {
  id: string;
  type: 'SMA' | 'EMA' | 'VWMA' | 'BOLLINGER' | 'RSI' | 'MACD' | 'ATR' | 'VOLUME' | 'VWAP' | 'ICHIMOKU';
  enabled: boolean;
  period: number;
  period2?: number;
  period3?: number;
  stdDev?: number;
  color: string;
  pane: 'MAIN' | 'SUB_RSI' | 'SUB_MACD' | 'SUB_ATR';
}

export interface IndicatorTemplate {
  name: string;
  indicators: IndicatorConfig[];
}

export type DrawingToolType = 'TENDANCE' | 'NIVEAU' | 'CANAL' | 'ZONE' | 'FLECHE' | 'TEXTE' | 'MESURE';

export interface UserDrawing {
  id: string;
  actif: string;
  uniteTemps: '1h' | '4h' | '1d';
  type: DrawingToolType;
  p1: { timeSec: number; price: number };
  p2?: { timeSec: number; price: number };
  label?: string;
  color: string;
  locked: boolean;
  createdAtUTC: string;
}

export interface SavedLayoutProfile {
  name: string;
  panels: PanelLayoutItem[];
  chartType: ChartSeriesType;
  scaleKind: PriceScaleKind;
}

export interface WorkspacePreferences {
  userId: string;
  activeLayoutName: string;
  panels: PanelLayoutItem[];
  savedLayouts: SavedLayoutProfile[];
  chartType: ChartSeriesType;
  scaleKind: PriceScaleKind;
  favoriteTimeframes: Array<'1h' | '4h' | '1d'>;
  colors: CustomThemeColors;
  indicators: IndicatorConfig[];
  indicatorTemplates: IndicatorTemplate[];
  drawingsByKey: Record<string, UserDrawing[]>; // clé = `${actif}::${uniteTemps}`
}
