import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  ColorType,
  createChart,
  createSeriesMarkers,
  HistogramSeries,
  IChartApi,
  IPriceLine,
  ISeriesApi,
  ISeriesMarkersPluginApi,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  SeriesMarker,
  SeriesType,
  Time,
  UTCTimestamp,
} from 'lightweight-charts';
import { formatDisplayTime } from '../trading_agents/data/agent_a1.ts';
import {
  calculerModeDonneesAvecRetard,
  construireCommandeDepuisRapport,
  evaluerStatutsEtapes,
  interpreterDemandeConversation,
} from '../trading_agents/live/commandPipeline.ts';
import {
  AnnotationGraphique,
  ChatMessageGraphique,
  CommandeGraphique,
  ModeGraphique,
  WsOutgoingMessage,
} from '../trading_agents/live/types.ts';
import { ConnectionState, LiveChartWsClient } from '../trading_agents/live/wsClient.ts';
import { Langue, RapportFinal } from '../trading_agents/types.ts';
import {
  calcATRSeries,
  calcBollinger,
  calcEMA,
  calcIchimoku,
  calcMACDSeries,
  calcRSISeries,
  calcSMA,
  calcVWAP,
  calcVWMA,
  CandlePoint,
  toHeikinAshi,
} from '../trading_agents/workspace/indicators.ts';
import {
  createDefaultWorkspacePreferences,
  PRESET_LAYOUTS,
} from '../trading_agents/workspace/presets.ts';
import {
  ChartSeriesType,
  DrawingToolType,
  PanelId,
  PanelLayoutItem,
  PresetLayoutName,
  UserDrawing,
  WorkspacePreferences,
} from '../trading_agents/workspace/types.ts';

interface LiveChartViewProps {
  lang: Langue;
  darkMode: boolean;
  rapport: RapportFinal | null;
  onGoConfig: () => void;
}

interface LiveAuditTestResult {
  total: number;
  reussis: number;
  tests: Array<{ nom: string; passe: boolean; detail: string }>;
}

const LOCAL_PREFS_KEY = 'quantagents_workspace_prefs_v1';

const CHART_TYPE_LABELS: Array<{ id: ChartSeriesType; label: string }> = [
  { id: 'CANDLESTICK', label: 'Chandeliers' },
  { id: 'OHLC', label: 'OHLC' },
  { id: 'LINE', label: 'Ligne' },
  { id: 'AREA', label: 'Aire' },
  { id: 'HEIKIN_ASHI', label: 'Heikin-Ashi' },
];

const DRAWING_TOOLS: Array<{ id: DrawingToolType | 'NONE'; label: string }> = [
  { id: 'NONE', label: 'Curseur' },
  { id: 'TENDANCE', label: 'Tendance' },
  { id: 'NIVEAU', label: 'Niveau' },
  { id: 'CANAL', label: 'Canal' },
  { id: 'ZONE', label: 'Zone' },
  { id: 'FLECHE', label: 'Flèche' },
  { id: 'TEXTE', label: 'Texte' },
  { id: 'MESURE', label: 'Mesure' },
];

export const LiveChartView: React.FC<LiveChartViewProps> = ({
  lang,
  darkMode,
  rapport,
  onGoConfig,
}) => {
  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const markersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const scenarioSeriesRef = useRef<ISeriesApi<'Line'>[]>([]);
  const indicatorSeriesRef = useRef<ISeriesApi<SeriesType>[]>([]);
  const wsClientRef = useRef<LiveChartWsClient | null>(null);
  const barsRef = useRef<CandlePoint[]>([]);
  const lastBarTimeSecRef = useRef<number>(0);

  const [prefs, setPrefs] = useState<WorkspacePreferences>(() => createDefaultWorkspacePreferences());
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [maximizedPanel, setMaximizedPanel] = useState<PanelId | null>(null);
  const [customLayoutName, setCustomLayoutName] = useState('');
  const [newTemplateName, setNewTemplateName] = useState('');
  const [showIndicatorsDrawer, setShowIndicatorsDrawer] = useState(false);
  const [showColorsDrawer, setShowColorsDrawer] = useState(false);
  const [showBeam100, setShowBeam100] = useState(true);

  const [activeTool, setActiveTool] = useState<DrawingToolType | 'NONE'>('NONE');
  const [pendingAnchor, setPendingAnchor] = useState<{ timeSec: number; price: number } | null>(null);
  const [textPromptValue, setTextPromptValue] = useState('Note');
  const [svgTick, setSvgTick] = useState(0);

  const [commande, setCommande] = useState<CommandeGraphique | null>(null);
  const [connState, setConnState] = useState<ConnectionState>('DECONNECTE');
  const [reconnectInfo, setReconnectInfo] = useState<{ attempt: number; delayMs: number | null }>({
    attempt: 0,
    delayMs: null,
  });
  const [modeDonnees, setModeDonnees] = useState<ModeGraphique>('LIVE');
  const [lagSeconds, setLagSeconds] = useState<number>(0);
  const [dataTimestampUTC, setDataTimestampUTC] = useState<string>('');
  const [currentPrice, setCurrentPrice] = useState<number>(0);
  const [barsCount, setBarsCount] = useState<number>(0);

  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
  const [hoveredAnnotation, setHoveredAnnotation] = useState<AnnotationGraphique | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{ timeStr: string; close: number } | null>(null);

  const [chatMessages, setChatMessages] = useState<ChatMessageGraphique[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [expandedCmdIds, setExpandedCmdIds] = useState<Record<string, boolean>>({});
  const [liveTests, setLiveTests] = useState<LiveAuditTestResult | null>(null);
  const [runningLiveTests, setRunningLiveTests] = useState(false);

  // Chargement initial des préférences utilisateur (serveur + fallback localStorage)
  useEffect(() => {
    let active = true;
    const loadPrefs = async () => {
      const defaults = createDefaultWorkspacePreferences();
      try {
        const res = await fetch('/api/workspace/prefs');
        if (res.ok) {
          const data = (await res.json()) as Partial<WorkspacePreferences>;
          if (active && data && Array.isArray(data.panels)) {
            setPrefs({
              ...defaults,
              ...data,
              colors: { ...defaults.colors, ...(data.colors || {}) },
              panels: data.panels.length > 0 ? data.panels : defaults.panels,
              indicators:
                data.indicators && data.indicators.length > 0 ? data.indicators : defaults.indicators,
              indicatorTemplates:
                data.indicatorTemplates && data.indicatorTemplates.length > 0
                  ? data.indicatorTemplates
                  : defaults.indicatorTemplates,
              drawingsByKey: data.drawingsByKey || {},
              savedLayouts: data.savedLayouts || [],
            });
            setPrefsLoaded(true);
            return;
          }
        }
      } catch {
        // Fallback local
      }
      try {
        const raw = localStorage.getItem(LOCAL_PREFS_KEY);
        if (raw && active) {
          const parsed = JSON.parse(raw) as Partial<WorkspacePreferences>;
          setPrefs({ ...defaults, ...parsed });
        }
      } catch {
        // Ignore parse error
      }
      if (active) setPrefsLoaded(true);
    };
    loadPrefs();
    return () => {
      active = false;
    };
  }, []);

  // Persistance automatique (debounced) vers /api/workspace/prefs + localStorage
  useEffect(() => {
    if (!prefsLoaded) return;
    try {
      localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage quota
    }
    const timer = window.setTimeout(() => {
      fetch('/api/workspace/prefs', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(prefs),
      }).catch(() => {});
    }, 300);
    return () => window.clearTimeout(timer);
  }, [prefs, prefsLoaded]);

  // Raccourci clavier Plein Écran (touche F)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        setIsFullscreen((prev) => !prev);
      } else if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  // Initialisation automatique d'une commande validée à partir du rapport A0–A8
  useEffect(() => {
    if (!rapport) return;
    const initCmd = construireCommandeDepuisRapport(rapport);
    setCommande(initCmd);
    setCurrentPrice(rapport.prixEntree);
    setChatMessages([
      {
        id: 'msg-init',
        role: 'assistant',
        texte: initCmd.explicationAssistant,
        horodatageUTC: initCmd.horodatageUTC,
        commande: initCmd,
      },
    ]);
  }, [rapport]);

  const activeActif = commande?.actif || rapport?.parametres.actif || 'BTC-USD';
  const activeTimeframe = (commande?.uniteTemps || rapport?.parametres.intervalle || '1d') as
    | '1h'
    | '4h'
    | '1d';
  const drawingKey = `${activeActif}::${activeTimeframe}`;
  const currentDrawings = prefs.drawingsByKey[drawingKey] || [];

  const chartPanelHeight = useMemo(() => {
    const panel = prefs.panels.find((p) => p.id === 'chart');
    if (maximizedPanel === 'chart' || isFullscreen) return 540;
    return panel?.heightPx ?? 460;
  }, [prefs.panels, maximizedPanel, isFullscreen]);

  // Alimente le graphique avec les barres courantes + les 10 indicateurs sélectionnés
  const renderSeriesAndIndicators = useCallback(() => {
    const chart = chartRef.current;
    const mainSeries = mainSeriesRef.current;
    if (!chart || !mainSeries) return;

    const rawBars = barsRef.current;
    if (rawBars.length === 0) return;

    const sourceBars = prefs.chartType === 'HEIKIN_ASHI' ? toHeikinAshi(rawBars) : rawBars;

    if (
      prefs.chartType === 'CANDLESTICK' ||
      prefs.chartType === 'HEIKIN_ASHI' ||
      prefs.chartType === 'OHLC'
    ) {
      mainSeries.setData(
        sourceBars.map((b) => ({
          time: b.time as UTCTimestamp,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
        })) as never
      );
    } else {
      mainSeries.setData(
        sourceBars.map((b) => ({
          time: b.time as UTCTimestamp,
          value: b.close,
        })) as never
      );
    }

    // Volume
    const volInd = prefs.indicators.find((i) => i.type === 'VOLUME');
    if (volumeSeriesRef.current) {
      if (volInd?.enabled) {
        volumeSeriesRef.current.setData(
          rawBars.map((b) => ({
            time: b.time as UTCTimestamp,
            value: b.volume,
            color:
              b.close >= b.open ? `${prefs.colors.upColor}59` : `${prefs.colors.downColor}59`,
          }))
        );
      } else {
        volumeSeriesRef.current.setData([]);
      }
    }

    // Nettoyer les séries d'indicateurs précédentes
    for (const s of indicatorSeriesRef.current) {
      try {
        chart.removeSeries(s);
      } catch {
        // Ignore if already removed
      }
    }
    indicatorSeriesRef.current = [];

    let nextSubPane = 1;
    for (const ind of prefs.indicators) {
      if (!ind.enabled || ind.type === 'VOLUME') continue;

      if (ind.type === 'SMA') {
        const s = chart.addSeries(LineSeries, {
          color: ind.color,
          lineWidth: 2,
          priceLineVisible: false,
          title: `SMA(${ind.period})`,
        });
        s.setData(calcSMA(rawBars, ind.period).map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
        indicatorSeriesRef.current.push(s);
      } else if (ind.type === 'EMA') {
        const s = chart.addSeries(LineSeries, {
          color: ind.color,
          lineWidth: 2,
          priceLineVisible: false,
          title: `EMA(${ind.period})`,
        });
        s.setData(calcEMA(rawBars, ind.period).map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
        indicatorSeriesRef.current.push(s);
      } else if (ind.type === 'VWMA') {
        const s = chart.addSeries(LineSeries, {
          color: ind.color,
          lineWidth: 2,
          priceLineVisible: false,
          title: `VWMA(${ind.period})`,
        });
        s.setData(calcVWMA(rawBars, ind.period).map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
        indicatorSeriesRef.current.push(s);
      } else if (ind.type === 'VWAP') {
        const s = chart.addSeries(LineSeries, {
          color: ind.color,
          lineWidth: 2,
          lineStyle: LineStyle.Dotted,
          priceLineVisible: false,
          title: 'VWAP',
        });
        s.setData(calcVWAP(rawBars).map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
        indicatorSeriesRef.current.push(s);
      } else if (ind.type === 'BOLLINGER') {
        const bb = calcBollinger(rawBars, ind.period, ind.stdDev ?? 2);
        const sU = chart.addSeries(LineSeries, {
          color: ind.color,
          lineWidth: 1,
          priceLineVisible: false,
          title: `BB Sup`,
        });
        const sL = chart.addSeries(LineSeries, {
          color: ind.color,
          lineWidth: 1,
          priceLineVisible: false,
          title: `BB Inf`,
        });
        sU.setData(bb.upper.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
        sL.setData(bb.lower.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
        indicatorSeriesRef.current.push(sU, sL);
      } else if (ind.type === 'ICHIMOKU') {
        const ich = calcIchimoku(rawBars, ind.period, ind.period2 ?? 26, ind.period3 ?? 52);
        const sT = chart.addSeries(LineSeries, {
          color: '#ef4444',
          lineWidth: 1,
          priceLineVisible: false,
          title: 'Tenkan',
        });
        const sK = chart.addSeries(LineSeries, {
          color: '#3b82f6',
          lineWidth: 1,
          priceLineVisible: false,
          title: 'Kijun',
        });
        const sA = chart.addSeries(LineSeries, {
          color: 'rgba(16,185,129,0.7)',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          priceLineVisible: false,
          title: 'Senkou A',
        });
        const sB = chart.addSeries(LineSeries, {
          color: 'rgba(239,68,68,0.7)',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          priceLineVisible: false,
          title: 'Senkou B',
        });
        sT.setData(ich.tenkan.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
        sK.setData(ich.kijun.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
        sA.setData(ich.senkouA.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
        sB.setData(ich.senkouB.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
        indicatorSeriesRef.current.push(sT, sK, sA, sB);
      } else if (ind.type === 'RSI') {
        const paneIdx = nextSubPane++;
        const s = chart.addSeries(
          LineSeries,
          { color: ind.color, lineWidth: 2, priceLineVisible: false, title: `RSI(${ind.period})` },
          paneIdx
        );
        s.setData(calcRSISeries(rawBars, ind.period).map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
        indicatorSeriesRef.current.push(s);
      } else if (ind.type === 'MACD') {
        const paneIdx = nextSubPane++;
        const macdData = calcMACDSeries(rawBars, ind.period, ind.period2 ?? 26, ind.period3 ?? 9);
        const sH = chart.addSeries(
          HistogramSeries,
          { priceLineVisible: false, title: 'MACD Hist' },
          paneIdx
        );
        const sM = chart.addSeries(
          LineSeries,
          { color: ind.color, lineWidth: 2, priceLineVisible: false, title: 'MACD' },
          paneIdx
        );
        const sS = chart.addSeries(
          LineSeries,
          { color: '#f59e0b', lineWidth: 1, priceLineVisible: false, title: 'Signal' },
          paneIdx
        );
        sH.setData(macdData.hist.map((p) => ({ time: p.time as UTCTimestamp, value: p.value, color: p.color })));
        sM.setData(macdData.macd.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
        sS.setData(macdData.signal.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
        indicatorSeriesRef.current.push(sH, sM, sS);
      } else if (ind.type === 'ATR') {
        const paneIdx = nextSubPane++;
        const s = chart.addSeries(
          LineSeries,
          { color: ind.color, lineWidth: 2, priceLineVisible: false, title: `ATR(${ind.period})` },
          paneIdx
        );
        s.setData(calcATRSeries(rawBars, ind.period).map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
        indicatorSeriesRef.current.push(s);
      }
    }
    setSvgTick((t) => t + 1);
  }, [prefs.chartType, prefs.colors, prefs.indicators]);

  // Initialisation / reconstruction du graphique lightweight-charts v5
  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      width: Math.max(300, container.clientWidth),
      height: chartPanelHeight,
      layout: {
        background: { type: ColorType.Solid, color: darkMode ? '#0f172a' : '#ffffff' },
        textColor: darkMode ? '#cbd5e1' : '#334155',
        fontFamily: "'JetBrains Mono', monospace",
      },
      grid: {
        vertLines: { color: darkMode ? '#1e293b' : '#f1f5f9' },
        horzLines: { color: darkMode ? '#1e293b' : '#f1f5f9' },
      },
      rightPriceScale: {
        borderColor: darkMode ? '#1e293b' : '#e2e8f0',
        mode: prefs.scaleKind === 'LOG' ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
      },
      timeScale: {
        borderColor: darkMode ? '#1e293b' : '#e2e8f0',
        timeVisible: true,
        secondsVisible: false,
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: true,
      },
      handleScale: {
        mouseWheel: true,
        pinch: true,
        axisPressedMouseMove: true,
      },
      crosshair: {
        mode: 0,
      },
    });

    let mainSeries: ISeriesApi<SeriesType>;
    if (prefs.chartType === 'OHLC') {
      mainSeries = chart.addSeries(BarSeries, {
        upColor: prefs.colors.upColor,
        downColor: prefs.colors.downColor,
      });
    } else if (prefs.chartType === 'LINE') {
      mainSeries = chart.addSeries(LineSeries, {
        color: prefs.colors.lineColor,
        lineWidth: 2,
      });
    } else if (prefs.chartType === 'AREA') {
      mainSeries = chart.addSeries(AreaSeries, {
        lineColor: prefs.colors.lineColor,
        topColor: `${prefs.colors.lineColor}44`,
        bottomColor: `${prefs.colors.lineColor}05`,
        lineWidth: 2,
      });
    } else {
      mainSeries = chart.addSeries(CandlestickSeries, {
        upColor: prefs.colors.upColor,
        downColor: prefs.colors.downColor,
        borderVisible: false,
        wickUpColor: prefs.colors.upColor,
        wickDownColor: prefs.colors.downColor,
      });
    }

    const volumeSeries = chart.addSeries(HistogramSeries, {
      color: '#94a3b8',
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });

    const markersPlugin = createSeriesMarkers(mainSeries, []);

    chartRef.current = chart;
    mainSeriesRef.current = mainSeries;
    volumeSeriesRef.current = volumeSeries;
    markersPluginRef.current = markersPlugin;

    const onVisibleChange = () => {
      setSvgTick((t) => t + 1);
    };
    chart.timeScale().subscribeVisibleTimeRangeChange(onVisibleChange);

    const handleResize = () => {
      if (chartContainerRef.current && chartRef.current) {
        chartRef.current.applyOptions({
          width: Math.max(300, chartContainerRef.current.clientWidth),
        });
        setSvgTick((t) => t + 1);
      }
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(container);
    window.addEventListener('resize', handleResize);

    if (barsRef.current.length > 0) {
      renderSeriesAndIndicators();
      chart.timeScale().fitContent();
    }

    return () => {
      window.removeEventListener('resize', handleResize);
      ro.disconnect();
      chart.timeScale().unsubscribeVisibleTimeRangeChange(onVisibleChange);
      chart.remove();
      chartRef.current = null;
      mainSeriesRef.current = null;
      volumeSeriesRef.current = null;
      markersPluginRef.current = null;
      priceLinesRef.current = [];
      scenarioSeriesRef.current = [];
      indicatorSeriesRef.current = [];
    };
  }, [darkMode, prefs.chartType, prefs.colors, chartPanelHeight, prefs.scaleKind, renderSeriesAndIndicators]);

  // Mise à jour directe des indicateurs quand l'utilisateur modifie un indicateur sans recréer le chart
  useEffect(() => {
    renderSeriesAndIndicators();
  }, [renderSeriesAndIndicators]);

  // Gestion du survol curseur sur le graphique pour info-bulle interactive
  useEffect(() => {
    const chart = chartRef.current;
    const mainSeries = mainSeriesRef.current;
    if (!chart || !mainSeries) return;

    const onMove = (param: {
      time?: Time;
      point?: { x: number; y: number };
      seriesData: Map<unknown, unknown>;
    }) => {
      if (!param.time || !param.point) {
        setHoverInfo(null);
        return;
      }
      const data = param.seriesData.get(mainSeries) as { close?: number; value?: number } | undefined;
      const val = typeof data?.close === 'number' ? data.close : data?.value;
      if (typeof val === 'number') {
        const sec = Number(param.time);
        const iso = new Date(sec * 1000).toISOString();
        setHoverInfo({
          timeStr: formatDisplayTime(iso, 'Africa/Casablanca'),
          close: val,
        });
      }
      if (commande && param.point) {
        const hoveredPrice = mainSeries.coordinateToPrice(param.point.y);
        if (typeof hoveredPrice === 'number' && Number.isFinite(hoveredPrice)) {
          let best: AnnotationGraphique | null = null;
          let bestDist = Infinity;
          for (const ann of commande.annotations) {
            if (typeof ann.prix === 'number') {
              const dist = Math.abs(ann.prix - hoveredPrice) / Math.max(1e-9, hoveredPrice);
              if (dist < 0.015 && dist < bestDist) {
                bestDist = dist;
                best = ann;
              }
            }
          }
          setHoveredAnnotation(best);
        }
      }
    };

    chart.subscribeCrosshairMove(onMove as never);
    return () => {
      chart.unsubscribeCrosshairMove(onMove as never);
    };
  }, [commande, prefs.chartType, darkMode]);

  // Connexion WebSocket /ws/live
  useEffect(() => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws/live`;

    const client = new LiveChartWsClient(wsUrl, {
      onConnectionChange: (state, attempt, nextDelayMs) => {
        setConnState(state);
        setReconnectInfo({ attempt, delayMs: nextDelayMs });
        if (state !== 'CONNECTE') {
          setModeDonnees((prev) => (prev === 'FIGE' ? 'FIGE' : 'DIFFERE'));
        }
      },
      onMessage: (msg: WsOutgoingMessage) => {
        if (msg.type === 'init_historique') {
          setModeDonnees(msg.modeDonnees);
          setLagSeconds(msg.lagSeconds);
          setDataTimestampUTC(msg.dataTimestampUTC);
          setBarsCount(msg.bars.length);
          barsRef.current = msg.bars;

          renderSeriesAndIndicators();
          chartRef.current?.timeScale().fitContent();
          if (msg.bars.length > 0) {
            const last = msg.bars[msg.bars.length - 1];
            lastBarTimeSecRef.current = last.time;
            setCurrentPrice(last.close);
          }
        } else if (msg.type === 'bougie') {
          setModeDonnees(msg.modeDonnees);
          setLagSeconds(msg.lagSeconds);
          setDataTimestampUTC(msg.dataTimestampUTC);
          lastBarTimeSecRef.current = msg.bar.time;
          setCurrentPrice(msg.bar.close);

          const arr = [...barsRef.current];
          const idx = arr.findIndex((b) => b.time === msg.bar.time);
          if (idx >= 0) arr[idx] = msg.bar;
          else arr.push(msg.bar);
          barsRef.current = arr;

          if (mainSeriesRef.current && prefs.chartType !== 'HEIKIN_ASHI') {
            if (prefs.chartType === 'LINE' || prefs.chartType === 'AREA') {
              mainSeriesRef.current.update({
                time: msg.bar.time as UTCTimestamp,
                value: msg.bar.close,
              } as never);
            } else {
              mainSeriesRef.current.update({
                time: msg.bar.time as UTCTimestamp,
                open: msg.bar.open,
                high: msg.bar.high,
                low: msg.bar.low,
                close: msg.bar.close,
              } as never);
            }
            if (volumeSeriesRef.current && prefs.indicators.find((i) => i.type === 'VOLUME')?.enabled) {
              volumeSeriesRef.current.update({
                time: msg.bar.time as UTCTimestamp,
                value: msg.bar.volume,
                color:
                  msg.bar.close >= msg.bar.open
                    ? `${prefs.colors.upColor}59`
                    : `${prefs.colors.downColor}59`,
              });
            }
          } else {
            renderSeriesAndIndicators();
          }
          setSvgTick((t) => t + 1);
        } else if (msg.type === 'prix') {
          setModeDonnees(msg.modeDonnees);
          setLagSeconds(msg.lagSeconds);
          setDataTimestampUTC(msg.dataTimestampUTC);
          setCurrentPrice(msg.prix);
        } else if (msg.type === 'statut_etape') {
          setCommande((prev) =>
            prev
              ? {
                  ...prev,
                  etapes: prev.etapes.map((s) =>
                    s.id === msg.etapeId ? { ...s, statut: msg.statut } : s
                  ),
                }
              : prev
          );
        } else if (msg.type === 'erreur') {
          setChatMessages((prev) => [
            ...prev,
            {
              id: `err-${Date.now()}`,
              role: 'system',
              texte: msg.message,
              horodatageUTC: new Date().toISOString(),
              rejets: [msg.message],
            },
          ]);
        }
      },
    });

    wsClientRef.current = client;
    client.connect();

    return () => {
      client.close();
      wsClientRef.current = null;
    };
  }, [renderSeriesAndIndicators, prefs.chartType, prefs.colors, prefs.indicators]);

  // Abonnement automatique quand la commande change actif / unité / mode
  useEffect(() => {
    if (!commande || !wsClientRef.current) return;
    wsClientRef.current.subscribe(
      commande.actif,
      commande.uniteTemps,
      commande.mode,
      commande.dateFigeeUTC
    );
    wsClientRef.current.send({ type: 'commande', commande });
  }, [commande?.id, commande?.actif, commande?.uniteTemps, commande?.mode, commande?.dateFigeeUTC]);

  // Synchronisation des annotations système (calque séparé) + faisceau 100 trajectoires simulation
  useEffect(() => {
    const chart = chartRef.current;
    const mainSeries = mainSeriesRef.current;
    const markersPlugin = markersPluginRef.current;
    if (!chart || !mainSeries || !markersPlugin || !commande) return;

    for (const pl of priceLinesRef.current) {
      try {
        mainSeries.removePriceLine(pl);
      } catch {
        // Ignore
      }
    }
    priceLinesRef.current = [];

    for (const s of scenarioSeriesRef.current) {
      try {
        chart.removeSeries(s);
      } catch {
        // Ignore
      }
    }
    scenarioSeriesRef.current = [];

    // 1. Niveaux horizontaux & zones avec couleurs personnalisables
    for (const ann of commande.annotations) {
      if ((ann.type === 'NIVEAU' || ann.type === 'ZONE') && typeof ann.prix === 'number') {
        const isSelected = selectedAnnotationId === ann.id;
        const customColor =
          ann.id === 'ann-entree'
            ? prefs.colors.entryColor
            : ann.id === 'ann-stop'
            ? prefs.colors.stopColor
            : ann.id === 'ann-objectif'
            ? prefs.colors.targetColor
            : ann.couleur;

        const pl = mainSeries.createPriceLine({
          price: ann.prix,
          color: customColor,
          lineWidth: isSelected ? 3 : 2,
          lineStyle: ann.type === 'ZONE' ? LineStyle.Dotted : LineStyle.Solid,
          axisLabelVisible: true,
          title: `${ann.sourceAgent} · ${ann.label}`,
        });
        priceLinesRef.current.push(pl);
      }
    }

    // 2. Marqueurs
    const stepTime =
      commande.uniteTemps === '1h' ? 3600 : commande.uniteTemps === '4h' ? 4 * 3600 : 86400;
    const anchorTime = (lastBarTimeSecRef.current || Math.floor(Date.now() / 1000)) as UTCTimestamp;

    const markers: SeriesMarker<Time>[] = [];
    commande.annotations.forEach((ann, idx) => {
      if (
        ann.type === 'CONDITION' ||
        ann.type === 'EVENEMENT' ||
        ann.type === 'PASTILLE' ||
        ann.type === 'FLECHE'
      ) {
        const tsSec = ann.timestamp ? Math.floor(Date.parse(ann.timestamp) / 1000) : anchorTime;
        const tVal = (Number.isFinite(tsSec) && tsSec > 0 ? tsSec : anchorTime) as UTCTimestamp;
        markers.push({
          time: tVal,
          position: ann.type === 'EVENEMENT' ? 'aboveBar' : 'belowBar',
          color: ann.couleur,
          shape: ann.type === 'EVENEMENT' ? 'square' : 'circle',
          text: `${ann.sourceAgent} #${idx + 1}`,
        });
      }
    });
    markers.sort((a, b) => Number(a.time) - Number(b.time));
    markersPlugin.setMarkers(markers);

    // 3. Faisceau des 100 trajectoires + bandes P5/P50/P95 étiquetées « simulation »
    if (commande.afficherScenariosSimulation && lastBarTimeSecRef.current > 0) {
      if (showBeam100 && rapport?.simulation?.samplePaths?.length) {
        const subset = rapport.simulation.samplePaths.slice(0, 100);
        // On trace jusqu'à 24 trajectoires individuelles semi-transparentes pour fluidité + les bandes P5/P50/P95
        const stride = Math.max(1, Math.floor(subset.length / 20));
        for (let idx = 0; idx < subset.length; idx += stride) {
          const path = subset[idx];
          const ls = chart.addSeries(LineSeries, {
            color: 'rgba(120, 123, 134, 0.25)',
            lineWidth: 1,
            priceLineVisible: false,
            lastValueVisible: false,
            title: 'simulation',
          });
          ls.setData(
            path.map((prix, sIdx) => ({
              time: (lastBarTimeSecRef.current + sIdx * stepTime) as UTCTimestamp,
              value: prix,
            }))
          );
          scenarioSeriesRef.current.push(ls);
        }
      }

      if (rapport?.simulation?.percentileBands?.length) {
        const bands = rapport.simulation.percentileBands;
        const defs: Array<{ key: 'p5' | 'p50' | 'p95'; color: string; width: 1 | 2 }> = [
          { key: 'p95', color: '#26a69a', width: 1 },
          { key: 'p50', color: '#787b86', width: 2 },
          { key: 'p5', color: '#ef5350', width: 1 },
        ];
        for (const d of defs) {
          const ls = chart.addSeries(LineSeries, {
            color: d.color,
            lineWidth: d.width,
            lineStyle: LineStyle.Dashed,
            priceLineVisible: false,
            lastValueVisible: true,
            title: 'simulation',
          });
          ls.setData(
            bands.map((b) => ({
              time: (lastBarTimeSecRef.current + b.stepIndex * stepTime) as UTCTimestamp,
              value: b[d.key],
            }))
          );
          scenarioSeriesRef.current.push(ls);
        }
      } else {
        for (const ann of commande.annotations) {
          if (ann.type === 'SCENARIO_TIRET' && ann.pointsSimulation && ann.pointsSimulation.length > 1) {
            const lineSeries = chart.addSeries(LineSeries, {
              color: ann.couleur,
              lineWidth: selectedAnnotationId === ann.id ? 2 : 1,
              lineStyle: LineStyle.Dashed,
              priceLineVisible: false,
              lastValueVisible: true,
              title: 'simulation',
            });
            lineSeries.setData(
              ann.pointsSimulation.map((pt) => ({
                time: (lastBarTimeSecRef.current + pt.stepIndex * stepTime) as UTCTimestamp,
                value: pt.prix,
              }))
            );
            scenarioSeriesRef.current.push(lineSeries);
          }
        }
      }
    }
  }, [commande, selectedAnnotationId, barsCount, prefs.colors, prefs.chartType, showBeam100, rapport]);

  // Réévaluation locale immédiate des étapes quand le prix change
  useEffect(() => {
    if (!commande || !rapport || currentPrice <= 0) return;
    const stopAnn = commande.annotations.find((a) => a.id === 'ann-stop');
    const objAnn = commande.annotations.find((a) => a.id === 'ann-objectif');
    const stopVal = stopAnn?.prix ?? rapport.stopLoss;
    const objVal = objAnn?.prix ?? rapport.objectif;
    const nextSteps = evaluerStatutsEtapes(
      commande.etapes,
      currentPrice,
      stopVal,
      objVal,
      rapport.simulation.directionSimulee
    );
    const changed = nextSteps.some((s, i) => s.statut !== commande.etapes[i]?.statut);
    if (changed) {
      setCommande({ ...commande, etapes: nextSteps });
    }
  }, [currentPrice]);

  // Conversion coordonnées SVG <-> (timeSec, price) pour le calque de dessins utilisateur isolé
  const handleOverlayClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (activeTool === 'NONE' || !chartRef.current || !mainSeriesRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const price = mainSeriesRef.current.coordinateToPrice(y);
    if (typeof price !== 'number' || !Number.isFinite(price)) return;

    const rawTime = chartRef.current.timeScale().coordinateToTime(x);
    let timeSec = typeof rawTime === 'number' ? rawTime : lastBarTimeSecRef.current;
    if (!timeSec || !Number.isFinite(timeSec)) {
      timeSec = Math.floor(Date.now() / 1000);
    }

    const pt = { timeSec: Number(timeSec), price: Number(price.toFixed(5)) };

    if (activeTool === 'NIVEAU' || activeTool === 'TEXTE') {
      const drawing: UserDrawing = {
        id: `drw-${Date.now()}`,
        actif: activeActif,
        uniteTemps: activeTimeframe,
        type: activeTool,
        p1: pt,
        label: activeTool === 'TEXTE' ? textPromptValue || 'Note' : `Niveau ${pt.price}`,
        color: '#2563eb',
        locked: false,
        createdAtUTC: new Date().toISOString(),
      };
      setPrefs((prev) => ({
        ...prev,
        drawingsByKey: {
          ...prev.drawingsByKey,
          [drawingKey]: [...(prev.drawingsByKey[drawingKey] || []), drawing],
        },
      }));
      setActiveTool('NONE');
      setPendingAnchor(null);
      return;
    }

    if (!pendingAnchor) {
      setPendingAnchor(pt);
    } else {
      const drawing: UserDrawing = {
        id: `drw-${Date.now()}`,
        actif: activeActif,
        uniteTemps: activeTimeframe,
        type: activeTool,
        p1: pendingAnchor,
        p2: pt,
        color:
          activeTool === 'ZONE'
            ? '#f59e0b'
            : activeTool === 'MESURE'
            ? '#10b981'
            : '#3b82f6',
        locked: false,
        createdAtUTC: new Date().toISOString(),
      };
      setPrefs((prev) => ({
        ...prev,
        drawingsByKey: {
          ...prev.drawingsByKey,
          [drawingKey]: [...(prev.drawingsByKey[drawingKey] || []), drawing],
        },
      }));
      setPendingAnchor(null);
      setActiveTool('NONE');
    }
  };

  const toScreenCoords = (pt: { timeSec: number; price: number }): { x: number; y: number } | null => {
    if (!chartRef.current || !mainSeriesRef.current) return null;
    const x = chartRef.current.timeScale().timeToCoordinate(pt.timeSec as UTCTimestamp);
    const y = mainSeriesRef.current.priceToCoordinate(pt.price);
    if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x, y };
  };

  // Actions sur la mise en page des panneaux
  const applyPreset = (name: PresetLayoutName) => {
    setMaximizedPanel(null);
    setPrefs((prev) => ({
      ...prev,
      activeLayoutName: name,
      panels: PRESET_LAYOUTS[name].map((p) => ({ ...p })),
    }));
  };

  const saveCustomLayout = () => {
    const clean = customLayoutName.trim();
    if (!clean) return;
    setPrefs((prev) => ({
      ...prev,
      activeLayoutName: clean,
      savedLayouts: [
        ...prev.savedLayouts.filter((l) => l.name !== clean),
        {
          name: clean,
          panels: prev.panels.map((p) => ({ ...p })),
          chartType: prev.chartType,
          scaleKind: prev.scaleKind,
        },
      ],
    }));
    setCustomLayoutName('');
  };

  const resetPreferences = () => {
    setMaximizedPanel(null);
    setPrefs(createDefaultWorkspacePreferences());
  };

  const updatePanel = (id: PanelId, patch: Partial<PanelLayoutItem>) => {
    setPrefs((prev) => ({
      ...prev,
      panels: prev.panels.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }));
  };

  const movePanel = (id: PanelId, dir: -1 | 1) => {
    setPrefs((prev) => {
      const sorted = [...prev.panels].sort((a, b) => a.order - b.order);
      const idx = sorted.findIndex((p) => p.id === id);
      const targetIdx = idx + dir;
      if (idx < 0 || targetIdx < 0 || targetIdx >= sorted.length) return prev;
      const a = sorted[idx];
      const b = sorted[targetIdx];
      const next = prev.panels.map((p) => {
        if (p.id === a.id) return { ...p, order: b.order };
        if (p.id === b.id) return { ...p, order: a.order };
        return p;
      });
      return { ...prev, panels: next };
    });
  };

  const handleSendChat = (textToSend?: string) => {
    if (!rapport) return;
    const raw = (textToSend ?? chatInput).trim();
    if (!raw) return;

    const userMsg: ChatMessageGraphique = {
      id: `u-${Date.now()}`,
      role: 'user',
      texte: raw,
      horodatageUTC: new Date().toISOString(),
    };

    const result = interpreterDemandeConversation(raw, rapport, commande);

    const assistantMsg: ChatMessageGraphique = {
      id: `a-${Date.now() + 1}`,
      role: 'assistant',
      texte: result.reponseTexte,
      horodatageUTC: new Date().toISOString(),
      commande: result.commande ?? undefined,
      rejets: result.rejets.length > 0 ? result.rejets : undefined,
    };

    setChatMessages((prev) => [...prev, userMsg, assistantMsg]);
    if (!textToSend) setChatInput('');

    if (result.commande) {
      setCommande(result.commande);
      setModeDonnees(calculerModeDonneesAvecRetard(result.commande.mode, lagSeconds));
    }
  };

  const handleRunLiveTests = async () => {
    setRunningLiveTests(true);
    try {
      const resp = await fetch('/api/tests/run-live-audit', { method: 'POST' });
      const data = await resp.json();
      setLiveTests(data);
    } finally {
      setRunningLiveTests(false);
    }
  };

  const activeInspectionAnnotation = useMemo(() => {
    if (hoveredAnnotation) return hoveredAnnotation;
    if (selectedAnnotationId && commande) {
      return commande.annotations.find((a) => a.id === selectedAnnotationId) || null;
    }
    return commande?.annotations[0] || null;
  }, [hoveredAnnotation, selectedAnnotationId, commande]);

  const orderedPanels = useMemo(() => {
    const visible = [...prefs.panels].filter((p) => p.visible).sort((a, b) => a.order - b.order);
    if (maximizedPanel) {
      return visible.filter((p) => p.id === maximizedPanel);
    }
    return visible;
  }, [prefs.panels, maximizedPanel]);

  if (!rapport) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-12 text-center space-y-4">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          {lang === 'fr'
            ? 'Lancez une analyse pour activer l’espace graphique live personnalisable'
            : 'Run an analysis first to activate the customizable live chart workspace'}
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 max-w-lg mx-auto">
          {lang === 'fr'
            ? 'Les annotations système, l’arbre de scénarios et les 100 000 trajectoires proviennent exclusivement des agents A2–A5.'
            : 'System annotations, scenario tree, and 100,000 simulated paths come strictly from agents A2–A5.'}
        </p>
        <button
          type="button"
          onClick={onGoConfig}
          className="px-4 py-2 text-sm font-medium rounded-md bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 transition-colors"
        >
          {lang === 'fr' ? 'Configurer et lancer A0–A10' : 'Configure & Run A0–A10'}
        </button>
      </div>
    );
  }

  const effectiveMode: ModeGraphique =
    connState !== 'CONNECTE' && modeDonnees !== 'FIGE' ? 'DIFFERE' : modeDonnees;

  const badgeStyles =
    effectiveMode === 'LIVE'
      ? 'text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30'
      : effectiveMode === 'DIFFERE'
      ? 'text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800'
      : 'text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900';

  const displayTimestampCasablanca = dataTimestampUTC
    ? formatDisplayTime(dataTimestampUTC, 'Africa/Casablanca')
    : '—';

  const formatDist = (target?: number) => {
    if (!target || currentPrice <= 0) return '—';
    const diff = target - currentPrice;
    const pct = (diff / currentPrice) * 100;
    const sign = diff >= 0 ? '+' : '';
    return `${sign}${diff > 10 ? diff.toFixed(2) : diff.toFixed(5)} (${sign}${pct.toFixed(2)} %)`;
  };

  const renderPanelToolbar = (panel: PanelLayoutItem) => (
    <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/60 dark:bg-slate-950/40 rounded-t-lg">
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
          {panel.titre}
        </span>
      </div>
      <div className="flex items-center gap-1.5 text-[11px] font-mono">
        <button
          type="button"
          title="Déplacer avant"
          onClick={() => movePanel(panel.id, -1)}
          className="px-1.5 py-0.5 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          ←
        </button>
        <button
          type="button"
          title="Déplacer après"
          onClick={() => movePanel(panel.id, 1)}
          className="px-1.5 py-0.5 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          →
        </button>
        <select
          aria-label={`Largeur panneau ${panel.titre}`}
          value={panel.colSpan}
          onChange={(e) => updatePanel(panel.id, { colSpan: Number(e.target.value) })}
          className="px-1.5 py-0.5 border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900"
        >
          <option value={4}>4 col</option>
          <option value={6}>6 col</option>
          <option value={8}>8 col</option>
          <option value={12}>12 col</option>
        </select>
        <button
          type="button"
          title="Réduire hauteur"
          onClick={() => updatePanel(panel.id, { heightPx: Math.max(220, panel.heightPx - 60) })}
          className="px-1.5 py-0.5 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          H-
        </button>
        <button
          type="button"
          title="Augmenter hauteur"
          onClick={() => updatePanel(panel.id, { heightPx: Math.min(820, panel.heightPx + 60) })}
          className="px-1.5 py-0.5 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          H+
        </button>
        <button
          type="button"
          onClick={() => setMaximizedPanel((m) => (m === panel.id ? null : panel.id))}
          className="px-2 py-0.5 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          {maximizedPanel === panel.id ? 'Restaurer' : 'Agrandir'}
        </button>
        <button
          type="button"
          onClick={() => {
            if (maximizedPanel === panel.id) setMaximizedPanel(null);
            updatePanel(panel.id, { visible: false });
          }}
          className="px-2 py-0.5 border border-slate-200 dark:border-slate-800 rounded text-slate-500 hover:text-red-600"
        >
          Masquer
        </button>
      </div>
    </div>
  );

  const colSpanClass = (span: number) => {
    if (maximizedPanel) return 'xl:col-span-12';
    if (span >= 12) return 'xl:col-span-12';
    if (span >= 8) return 'xl:col-span-8';
    if (span >= 6) return 'xl:col-span-6';
    return 'xl:col-span-4';
  };

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 bg-slate-50 dark:bg-slate-950 p-4 sm:p-6 overflow-y-auto space-y-5'
          : 'space-y-5'
      }
    >
      {/* Mention permanente obligatoire + statut WS */}
      <div className="p-3.5 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md flex flex-wrap items-center justify-between gap-3 text-xs">
        <span className="font-semibold text-slate-800 dark:text-slate-200">
          Visuel d’aide à la décision. Ceci n’est pas un conseil financier. Mode PAPER : aucun ordre n’est envoyé.
        </span>
        <span className="font-mono text-slate-500 dark:text-slate-400">
          {connState === 'RECONNEXION'
            ? `Reconnexion WebSocket (essai ${reconnectInfo.attempt}, délai ${(reconnectInfo.delayMs || 1000) / 1000}s)…`
            : `WebSocket ${connState}`}
        </span>
      </div>

      {/* Barre B1 : Mises en page prédéfinies, personnalisées, affichage panneaux, plein écran (F) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-slate-500 dark:text-slate-400">Mise en page :</span>
          {(['Trader', 'Analyse', 'Décision', 'Mobile'] as PresetLayoutName[]).map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => applyPreset(preset)}
              className={`px-2.5 py-1 rounded border transition-colors ${
                prefs.activeLayoutName === preset
                  ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {preset}
            </button>
          ))}

          {prefs.savedLayouts.map((sl) => (
            <div key={sl.name} className="inline-flex items-center border border-slate-200 dark:border-slate-800 rounded overflow-hidden">
              <button
                type="button"
                onClick={() =>
                  setPrefs((prev) => ({
                    ...prev,
                    activeLayoutName: sl.name,
                    panels: sl.panels.map((p) => ({ ...p })),
                    chartType: sl.chartType,
                    scaleKind: sl.scaleKind,
                  }))
                }
                className={`px-2 py-1 ${
                  prefs.activeLayoutName === sl.name
                    ? 'bg-blue-600 text-white'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {sl.name}
              </button>
              <button
                type="button"
                title="Supprimer cette mise en page"
                onClick={() =>
                  setPrefs((prev) => ({
                    ...prev,
                    savedLayouts: prev.savedLayouts.filter((x) => x.name !== sl.name),
                  }))
                }
                className="px-1.5 py-1 text-slate-400 hover:text-red-500 border-l border-slate-200 dark:border-slate-800"
              >
                ×
              </button>
            </div>
          ))}

          <div className="flex items-center gap-1 ml-1">
            <input
              type="text"
              value={customLayoutName}
              onChange={(e) => setCustomLayoutName(e.target.value)}
              placeholder="Nom layout…"
              className="w-28 px-2 py-1 border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-950"
            />
            <button
              type="button"
              onClick={saveCustomLayout}
              className="px-2 py-1 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Sauver
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-slate-500 dark:text-slate-400">Panneaux :</span>
          {prefs.panels.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => updatePanel(p.id, { visible: !p.visible })}
              className={`px-2 py-1 rounded border text-[11px] ${
                p.visible
                  ? 'border-blue-500/40 bg-blue-50/70 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-400'
              }`}
            >
              {p.visible ? '✓ ' : '+ '}
              {p.id === 'chart'
                ? 'Graphique'
                : p.id === 'chat'
                ? 'Assistant'
                : p.id === 'steps'
                ? 'Étapes'
                : 'Scénarios'}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setIsFullscreen((f) => !f)}
            className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {isFullscreen ? 'Quitter plein écran (Esc)' : 'Plein écran (F)'}
          </button>
          <button
            type="button"
            onClick={resetPreferences}
            className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            Réinitialiser
          </button>
        </div>
      </div>

      {/* Grille dynamique des panneaux déplaçables et redimensionnables */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {orderedPanels.map((panel) => {
          if (panel.id === 'chart') {
            return (
              <section
                key="chart"
                className={`${colSpanClass(panel.colSpan)} bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg`}
              >
                {renderPanelToolbar(panel)}
                <div className="p-4 space-y-3">
                  {/* En-tête actif, prix, timeframes favoris & badge LIVE/DIFFÉRÉ/FIGÉ */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-baseline gap-3">
                      <h2 className="text-lg font-semibold font-mono text-slate-900 dark:text-slate-100">
                        {activeActif} · {activeTimeframe}
                      </h2>
                      <span className="text-base font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {currentPrice > 0
                          ? currentPrice > 100
                            ? currentPrice.toFixed(2)
                            : currentPrice.toFixed(5)
                          : '—'}
                      </span>
                      <div className="flex items-center gap-1 text-xs font-mono">
                        {prefs.favoriteTimeframes.map((tf) => (
                          <button
                            key={tf}
                            type="button"
                            onClick={() => handleSendChat(`Passe en ${tf}`)}
                            className={`px-2 py-0.5 rounded border ${
                              activeTimeframe === tf
                                ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600'
                                : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            {tf}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div
                      data-testid="live-status-badge"
                      className={`px-2.5 py-1 text-xs font-mono font-semibold border rounded ${badgeStyles}`}
                    >
                      {effectiveMode === 'LIVE' ? 'LIVE' : effectiveMode === 'DIFFERE' ? 'DIFFÉRÉ' : 'FIGÉ'} ·{' '}
                      {displayTimestampCasablanca} (Africa/Casablanca)
                      {effectiveMode === 'DIFFERE' && ` · +${lagSeconds}s`}
                    </div>
                  </div>

                  {/* Barre d'outils graphique : type, échelle, recentrer, indicateurs, couleurs, faisceau 100 */}
                  <div className="flex flex-wrap items-center gap-2 text-xs pb-2 border-b border-slate-100 dark:border-slate-800">
                    <select
                      aria-label="Type de graphique"
                      value={prefs.chartType}
                      onChange={(e) =>
                        setPrefs((p) => ({ ...p, chartType: e.target.value as ChartSeriesType }))
                      }
                      className="px-2 py-1 border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-950 font-medium"
                    >
                      {CHART_TYPE_LABELS.map((ct) => (
                        <option key={ct.id} value={ct.id}>
                          {ct.label}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() =>
                        setPrefs((p) => ({
                          ...p,
                          scaleKind: p.scaleKind === 'LINEAR' ? 'LOG' : 'LINEAR',
                        }))
                      }
                      className="px-2.5 py-1 border border-slate-200 dark:border-slate-800 rounded font-mono hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Échelle : {prefs.scaleKind === 'LOG' ? 'Log' : 'Linéaire'}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        chartRef.current?.timeScale().fitContent();
                        chartRef.current?.priceScale('right').applyOptions({ autoScale: true });
                      }}
                      className="px-2.5 py-1 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Recentrer
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowIndicatorsDrawer((v) => !v)}
                      className={`px-2.5 py-1 border rounded ${
                        showIndicatorsDrawer
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      Indicateurs ({prefs.indicators.filter((i) => i.enabled).length}/10)
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowColorsDrawer((v) => !v)}
                      className={`px-2.5 py-1 border rounded ${
                        showColorsDrawer
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      Couleurs
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowBeam100((b) => !b)}
                      className={`px-2.5 py-1 border rounded font-mono ${
                        showBeam100
                          ? 'border-blue-500/50 bg-blue-50/60 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300'
                          : 'border-slate-200 dark:border-slate-800 text-slate-500'
                      }`}
                    >
                      Faisceau 100 + P5/P95
                    </button>
                  </div>

                  {/* Panneau de configuration des 10 indicateurs + modèles nommés */}
                  {showIndicatorsDrawer && (
                    <div className="p-3.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-md space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-600 dark:text-slate-300">Modèles :</span>
                          {prefs.indicatorTemplates.map((tpl) => (
                            <button
                              key={tpl.name}
                              type="button"
                              onClick={() =>
                                setPrefs((p) => ({
                                  ...p,
                                  indicators: tpl.indicators.map((i) => ({ ...i })),
                                }))
                              }
                              className="px-2 py-1 border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              {tpl.name}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            value={newTemplateName}
                            onChange={(e) => setNewTemplateName(e.target.value)}
                            placeholder="Nouveau modèle…"
                            className="w-32 px-2 py-1 border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const name = newTemplateName.trim();
                              if (!name) return;
                              setPrefs((p) => ({
                                ...p,
                                indicatorTemplates: [
                                  ...p.indicatorTemplates.filter((t) => t.name !== name),
                                  { name, indicators: p.indicators.map((i) => ({ ...i })) },
                                ],
                              }));
                              setNewTemplateName('');
                            }}
                            className="px-2 py-1 border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900"
                          >
                            Sauver modèle
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                        {prefs.indicators.map((ind) => (
                          <div
                            key={ind.id}
                            className="p-2 border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-900 flex items-center justify-between gap-2"
                          >
                            <label className="flex items-center gap-1.5 cursor-pointer font-mono font-medium">
                              <input
                                type="checkbox"
                                checked={ind.enabled}
                                onChange={(e) =>
                                  setPrefs((p) => ({
                                    ...p,
                                    indicators: p.indicators.map((x) =>
                                      x.id === ind.id ? { ...x, enabled: e.target.checked } : x
                                    ),
                                  }))
                                }
                              />
                              <span>{ind.type}</span>
                            </label>
                            {ind.type !== 'VOLUME' && ind.type !== 'VWAP' && (
                              <input
                                type="number"
                                min={2}
                                max={200}
                                value={ind.period}
                                onChange={(e) =>
                                  setPrefs((p) => ({
                                    ...p,
                                    indicators: p.indicators.map((x) =>
                                      x.id === ind.id
                                        ? { ...x, period: Math.max(2, Number(e.target.value) || 14) }
                                        : x
                                    ),
                                  }))
                                }
                                className="w-12 px-1 py-0.5 border border-slate-200 dark:border-slate-800 rounded text-right font-mono bg-slate-50 dark:bg-slate-950"
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Panneau de personnalisation des couleurs */}
                  {showColorsDrawer && (
                    <div className="p-3 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-md flex flex-wrap items-center gap-4 text-xs">
                      {(
                        [
                          ['upColor', 'Hausse'],
                          ['downColor', 'Baisse'],
                          ['lineColor', 'Ligne / Aire'],
                          ['entryColor', 'Entrée (A2/A5)'],
                          ['stopColor', 'Stop (A6)'],
                          ['targetColor', 'Objectif (A5)'],
                        ] as const
                      ).map(([field, label]) => (
                        <label key={field} className="flex items-center gap-2">
                          <span>{label}</span>
                          <input
                            type="color"
                            value={prefs.colors[field]}
                            onChange={(e) =>
                              setPrefs((p) => ({
                                ...p,
                                colors: { ...p.colors, [field]: e.target.value },
                              }))
                            }
                            className="w-7 h-6 p-0 border-0 bg-transparent cursor-pointer"
                          />
                        </label>
                      ))}
                    </div>
                  )}

                  {/* Barre d'outils de dessin utilisateur (calque strictement isolé des annotations A2–A5) */}
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-slate-500 dark:text-slate-400 mr-1">Dessins perso :</span>
                    {DRAWING_TOOLS.map((tool) => (
                      <button
                        key={tool.id}
                        type="button"
                        onClick={() => {
                          setPendingAnchor(null);
                          setActiveTool(tool.id);
                        }}
                        className={`px-2 py-1 rounded border transition-colors ${
                          activeTool === tool.id
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        {tool.label}
                      </button>
                    ))}
                    {activeTool === 'TEXTE' && (
                      <input
                        type="text"
                        value={textPromptValue}
                        onChange={(e) => setTextPromptValue(e.target.value)}
                        placeholder="Texte…"
                        className="w-28 px-2 py-1 border border-slate-200 dark:border-slate-800 rounded bg-white dark:bg-slate-950"
                      />
                    )}
                    {activeTool !== 'NONE' && (
                      <span className="font-mono text-blue-600 dark:text-blue-400 ml-1">
                        {pendingAnchor
                          ? 'Cliquez le 2e point sur le graphique…'
                          : activeTool === 'NIVEAU' || activeTool === 'TEXTE'
                          ? 'Cliquez sur le graphique pour placer…'
                          : 'Cliquez le 1er point sur le graphique…'}
                      </span>
                    )}
                  </div>

                  {/* Canvas lightweight-charts + calque SVG de dessins utilisateur */}
                  <div
                    className="relative w-full rounded border border-slate-100 dark:border-slate-800 overflow-hidden"
                    onDoubleClick={() => {
                      chartRef.current?.timeScale().fitContent();
                      chartRef.current?.priceScale('right').applyOptions({ autoScale: true });
                    }}
                  >
                    <div ref={chartContainerRef} className="w-full" />
                    <svg
                      key={svgTick}
                      onClick={handleOverlayClick}
                      className={`absolute inset-0 w-full h-full ${
                        activeTool === 'NONE'
                          ? 'pointer-events-none'
                          : 'pointer-events-auto cursor-crosshair'
                      }`}
                    >
                      {currentDrawings.map((d) => {
                        const c1 = toScreenCoords(d.p1);
                        if (!c1) return null;
                        if (d.type === 'NIVEAU') {
                          return (
                            <g key={d.id}>
                              <line
                                x1={0}
                                y1={c1.y}
                                x2="100%"
                                y2={c1.y}
                                stroke={d.color}
                                strokeWidth={1.5}
                                strokeDasharray="4 4"
                              />
                              <text x={8} y={c1.y - 4} fill={d.color} fontSize={11} fontFamily="monospace">
                                {d.label || d.p1.price}
                              </text>
                            </g>
                          );
                        }
                        if (d.type === 'TEXTE') {
                          return (
                            <text
                              key={d.id}
                              x={c1.x}
                              y={c1.y}
                              fill={d.color}
                              fontSize={12}
                              fontWeight="600"
                            >
                              {d.label || 'Note'}
                            </text>
                          );
                        }
                        const c2 = d.p2 ? toScreenCoords(d.p2) : null;
                        if (!c2) return null;
                        if (d.type === 'ZONE') {
                          const rx = Math.min(c1.x, c2.x);
                          const ry = Math.min(c1.y, c2.y);
                          const rw = Math.max(4, Math.abs(c2.x - c1.x));
                          const rh = Math.max(4, Math.abs(c2.y - c1.y));
                          return (
                            <rect
                              key={d.id}
                              x={rx}
                              y={ry}
                              width={rw}
                              height={rh}
                              fill={`${d.color}26`}
                              stroke={d.color}
                              strokeWidth={1.2}
                            />
                          );
                        }
                        if (d.type === 'CANAL') {
                          const offset = 28;
                          return (
                            <g key={d.id}>
                              <line x1={c1.x} y1={c1.y} x2={c2.x} y2={c2.y} stroke={d.color} strokeWidth={1.5} />
                              <line
                                x1={c1.x}
                                y1={c1.y - offset}
                                x2={c2.x}
                                y2={c2.y - offset}
                                stroke={d.color}
                                strokeWidth={1.2}
                                strokeDasharray="3 3"
                              />
                            </g>
                          );
                        }
                        if (d.type === 'MESURE') {
                          const pct = ((d.p2!.price - d.p1.price) / Math.max(1e-9, d.p1.price)) * 100;
                          return (
                            <g key={d.id}>
                              <line
                                x1={c1.x}
                                y1={c1.y}
                                x2={c2.x}
                                y2={c2.y}
                                stroke={d.color}
                                strokeWidth={1.5}
                                strokeDasharray="3 3"
                              />
                              <text
                                x={(c1.x + c2.x) / 2}
                                y={(c1.y + c2.y) / 2 - 6}
                                fill={d.color}
                                fontSize={11}
                                fontFamily="monospace"
                              >
                                {pct >= 0 ? '+' : ''}
                                {pct.toFixed(2)}%
                              </text>
                            </g>
                          );
                        }
                        // TENDANCE / FLECHE
                        return (
                          <g key={d.id}>
                            <line x1={c1.x} y1={c1.y} x2={c2.x} y2={c2.y} stroke={d.color} strokeWidth={2} />
                            {d.type === 'FLECHE' && (
                              <circle cx={c2.x} cy={c2.y} r={4} fill={d.color} />
                            )}
                          </g>
                        );
                      })}
                    </svg>
                  </div>

                  {/* Liste des dessins utilisateur pour (actif, unité de temps) */}
                  {currentDrawings.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                      <span className="text-slate-500">Calque dessins ({drawingKey}) :</span>
                      {currentDrawings.map((d) => (
                        <span
                          key={d.id}
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-slate-200 dark:border-slate-800 rounded bg-slate-50 dark:bg-slate-950"
                        >
                          <span>
                            {d.type} ({d.p1.price})
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setPrefs((p) => ({
                                ...p,
                                drawingsByKey: {
                                  ...p.drawingsByKey,
                                  [drawingKey]: (p.drawingsByKey[drawingKey] || []).map((x) =>
                                    x.id === d.id ? { ...x, locked: !x.locked } : x
                                  ),
                                },
                              }))
                            }
                            className="text-blue-600 dark:text-blue-400"
                          >
                            {d.locked ? 'Déverrouiller' : 'Verrouiller'}
                          </button>
                          {!d.locked && (
                            <button
                              type="button"
                              onClick={() =>
                                setPrefs((p) => ({
                                  ...p,
                                  drawingsByKey: {
                                    ...p.drawingsByKey,
                                    [drawingKey]: (p.drawingsByKey[drawingKey] || []).filter(
                                      (x) => x.id !== d.id
                                    ),
                                  },
                                }))
                              }
                              className="text-red-600"
                            >
                              Suppr.
                            </button>
                          )}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Info-bulle enrichie au survol / sélection d'annotation */}
                  <div
                    data-testid="annotation-tooltip"
                    className="p-3 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-md flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs"
                  >
                    {activeInspectionAnnotation ? (
                      <>
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900 dark:text-slate-100">
                            <span
                              className="inline-block w-2.5 h-2.5 rounded-xs"
                              style={{ backgroundColor: activeInspectionAnnotation.couleur }}
                            />
                            <span>{activeInspectionAnnotation.label}</span>
                            <span className="font-mono text-slate-500 dark:text-slate-400">
                              · Source {activeInspectionAnnotation.sourceAgent}
                            </span>
                            {activeInspectionAnnotation.estSimulation && (
                              <span className="font-mono text-slate-500 dark:text-slate-400">
                                · simulation
                              </span>
                            )}
                          </div>
                          <p className="text-slate-600 dark:text-slate-300">
                            {activeInspectionAnnotation.explication}
                          </p>
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0 space-y-0.5">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            Valeur : {activeInspectionAnnotation.prix ?? '—'}
                          </div>
                          <div className="text-slate-500 dark:text-slate-400">
                            Distance : {formatDist(activeInspectionAnnotation.prix)}
                          </div>
                          {hoverInfo && (
                            <div className="text-slate-400">
                              Curseur : {hoverInfo.close} ({hoverInfo.timeStr})
                            </div>
                          )}
                        </div>
                      </>
                    ) : (
                      <span className="text-slate-500 dark:text-slate-400">
                        Survolez le graphique ou double-cliquez pour recentrer.
                      </span>
                    )}
                  </div>

                  {/* Barre de vérification interactive B7 */}
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                    <span className="text-slate-500 dark:text-slate-400 mr-1">Vérifications :</span>
                    <button
                      type="button"
                      onClick={() => wsClientRef.current?.send({ type: 'simuler_retard', secondes: 75 })}
                      className="px-2.5 py-1 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Simuler retard &gt; 60s
                    </button>
                    <button
                      type="button"
                      onClick={() => wsClientRef.current?.simulateDisconnect()}
                      className="px-2.5 py-1 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Simuler coupure WS
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const stopVal =
                          rapport.simulation.directionSimulee === 'ACHETER'
                            ? rapport.stopLoss * 0.995
                            : rapport.stopLoss * 1.005;
                        wsClientRef.current?.send({ type: 'simuler_tick_prix', prix: stopVal });
                      }}
                      className="px-2.5 py-1 border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Simuler franchissement Stop
                    </button>
                    <button
                      type="button"
                      disabled={runningLiveTests}
                      onClick={handleRunLiveTests}
                      className="px-2.5 py-1 bg-slate-900 dark:bg-blue-600 text-white rounded hover:bg-slate-800 disabled:opacity-50"
                    >
                      {runningLiveTests ? 'Tests live…' : 'Tests Live B7'}
                    </button>
                  </div>

                  {liveTests && (
                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs space-y-1.5">
                      <div className="flex justify-between font-semibold">
                        <span>Tests Live B7 (sans réseau)</span>
                        <span className="font-mono text-emerald-700 dark:text-emerald-400">
                          {liveTests.reussis} / {liveTests.total}
                        </span>
                      </div>
                      {liveTests.tests.map((tItem, idx) => (
                        <div key={idx} className="flex justify-between gap-2 text-[11px]">
                          <span className="text-slate-600 dark:text-slate-300">{tItem.nom}</span>
                          <span className={tItem.passe ? 'text-emerald-600 font-mono' : 'text-red-600 font-mono'}>
                            {tItem.passe ? 'PASS' : 'FAIL'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            );
          }

          if (panel.id === 'chat') {
            return (
              <aside
                key="chat"
                style={{ minHeight: `${panel.heightPx}px` }}
                className={`${colSpanClass(panel.colSpan)} bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col`}
              >
                {renderPanelToolbar(panel)}
                <div className="p-3 border-b border-slate-200 dark:border-slate-800">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Pilote le graphique par paramètres (A2–A5) sans jamais inventer de prix ni émettre d’ordre direct.
                  </p>
                </div>
                <div className="flex-1 overflow-y-auto p-3.5 space-y-3 max-h-[380px]">
                  {chatMessages.map((m) => (
                    <div
                      key={m.id}
                      className={`p-3 rounded-md text-xs space-y-2 border ${
                        m.role === 'user'
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-blue-600 dark:border-blue-600 ml-6'
                          : m.rejets && m.rejets.length > 0
                          ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200 mr-4'
                          : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200 mr-4'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] opacity-70 font-mono">
                        <span>{m.role === 'user' ? 'Vous' : m.role === 'system' ? 'Validateur' : 'Assistant'}</span>
                        <span>{formatDisplayTime(m.horodatageUTC, 'Africa/Casablanca')}</span>
                      </div>
                      <p className="leading-relaxed text-xs">{m.texte}</p>
                      {m.rejets && m.rejets.length > 0 && (
                        <div className="text-[11px] font-mono text-red-700 dark:text-red-300 space-y-0.5">
                          {m.rejets.map((r, i) => (
                            <div key={i}>• {r}</div>
                          ))}
                        </div>
                      )}
                      {m.commande && (
                        <div className="pt-1 border-t border-slate-200/70 dark:border-slate-800">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCmdIds((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                            }
                            className="text-[11px] font-mono text-blue-600 dark:text-blue-400 hover:underline"
                          >
                            {expandedCmdIds[m.id]
                              ? 'Masquer JSON'
                              : `Voir Commande (${m.commande.annotations.length} ann. · ${m.commande.mode})`}
                          </button>
                          {expandedCmdIds[m.id] && (
                            <pre className="mt-2 p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded text-[10px] font-mono overflow-x-auto max-h-40">
                              {JSON.stringify(
                                {
                                  actif: m.commande.actif,
                                  uniteTemps: m.commande.uniteTemps,
                                  mode: m.commande.mode,
                                  hashCommande: m.commande.hashCommande,
                                },
                                null,
                                2
                              )}
                            </pre>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      'Passe en 4h',
                      'Mode figé',
                      'Reprends le mode LIVE',
                      'Cache les scénarios simulation',
                      'Teste annotation sans source',
                    ].map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => handleSendChat(s)}
                        className="px-2 py-1 text-[11px] border border-slate-200 dark:border-slate-800 rounded hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleSendChat();
                    }}
                    className="flex gap-2"
                  >
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder="Ex. : Passe en 4h et affiche les zones…"
                      className="flex-1 px-3 py-1.5 text-xs bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-md"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 text-xs font-semibold rounded-md bg-slate-900 dark:bg-blue-600 text-white"
                    >
                      Envoyer
                    </button>
                  </form>
                </div>
              </aside>
            );
          }

          if (panel.id === 'steps') {
            return (
              <section
                key="steps"
                style={{ minHeight: `${panel.heightPx}px` }}
                className={`${colSpanClass(panel.colSpan)} bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg`}
              >
                {renderPanelToolbar(panel)}
                <div className="p-4 divide-y divide-slate-100 dark:divide-slate-800">
                  {(commande?.etapes || []).map((etape) => {
                    const isSelected = selectedAnnotationId === etape.annotationId;
                    const statusColor =
                      etape.statut === 'INVALIDE'
                        ? 'text-red-600 dark:text-red-400'
                        : etape.statut === 'ATTEINT'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400';
                    const statusLabel =
                      etape.statut === 'INVALIDE'
                        ? 'invalidé'
                        : etape.statut === 'ATTEINT'
                        ? 'atteint'
                        : 'à venir';

                    return (
                      <button
                        key={etape.id}
                        type="button"
                        data-testid={`step-item-${etape.numero}`}
                        onClick={() => {
                          setSelectedAnnotationId(etape.annotationId);
                          const found =
                            commande?.annotations.find((a) => a.id === etape.annotationId) || null;
                          setHoveredAnnotation(found);
                        }}
                        className={`w-full text-left py-3 px-2.5 rounded transition-colors flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 ${
                          isSelected
                            ? 'bg-slate-100 dark:bg-slate-800/70'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/30'
                        }`}
                      >
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-slate-900 dark:text-slate-100">
                            <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                              {etape.numero}.
                            </span>
                            <span>{etape.actionCondition}</span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400">
                            {etape.raison} · <span className="font-medium">Invalidation :</span>{' '}
                            {etape.conditionInvalidation}
                          </p>
                        </div>

                        <div className="text-right font-mono tabular-nums shrink-0 space-y-0.5 text-xs">
                          <div className={`font-semibold uppercase ${statusColor}`}>{statusLabel}</div>
                          <div className="text-slate-700 dark:text-slate-300">
                            Niveau : {etape.niveau} · {etape.sourceAgent}
                          </div>
                          <div className="text-slate-500 dark:text-slate-400">
                            Dist. : {formatDist(etape.niveau)}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          }

          // panel.id === 'simulation' : Arbre de scénarios (3 branches) + synthèse probabiliste
          return (
            <section
              key="simulation"
              style={{ minHeight: `${panel.heightPx}px` }}
              className={`${colSpanClass(panel.colSpan)} bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg`}
            >
              {renderPanelToolbar(panel)}
              <div className="p-4 space-y-3 text-xs">
                <p className="text-slate-500 dark:text-slate-400">
                  Exploration probabiliste de{' '}
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                    {rapport.simulation.scenariosCount.toLocaleString('fr-FR')}
                  </span>{' '}
                  trajectoires ({rapport.simulation.modele}). Aucun scénario n’est garanti.
                </p>

                <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
                  <div className="p-2.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded">
                    <div className="text-[11px] text-slate-500">Drawdown médian / P95</div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      -{rapport.simulation.drawdownMaxMedianPct.toFixed(2)}% / -
                      {rapport.simulation.drawdownMaxP95Pct.toFixed(2)}%
                    </div>
                  </div>
                  <div className="p-2.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded">
                    <div className="text-[11px] text-slate-500">Durée médiane / Esp. nette</div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {rapport.simulation.dureeMedianeBarres} barres ·{' '}
                      {rapport.simulation.esperanceNettePct >= 0 ? '+' : ''}
                      {rapport.simulation.esperanceNettePct.toFixed(2)}%
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  {rapport.simulation.arbreScenarios.map((br) => (
                    <div
                      key={br.branche}
                      className="p-2.5 border border-slate-200 dark:border-slate-800 rounded bg-slate-50/70 dark:bg-slate-950/40 space-y-1"
                    >
                      <div className="flex items-center justify-between font-mono font-semibold">
                        <span
                          className={
                            br.branche === 'HAUSSIER'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : br.branche === 'BAISSIER'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-slate-700 dark:text-slate-300'
                          }
                        >
                          {br.branche} ({br.sourceAgent})
                        </span>
                        <span className="tabular-nums">{br.probabilitePct.toFixed(1)} %</span>
                      </div>
                      <div className="flex justify-between font-mono text-[11px] text-slate-600 dark:text-slate-400">
                        <span>Cible : {br.ciblePrix}</span>
                        <span>
                          Médian : {br.rendementMedianPct >= 0 ? '+' : ''}
                          {br.rendementMedianPct.toFixed(2)} %
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Invalidation : {br.conditionInvalidation}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};
