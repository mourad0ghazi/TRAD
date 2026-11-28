export interface CandlePoint {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface LinePoint {
  time: number;
  value: number;
}

export function toHeikinAshi(bars: CandlePoint[]): CandlePoint[] {
  if (bars.length === 0) return [];
  const res: CandlePoint[] = [];
  let prevHaOpen = (bars[0].open + bars[0].close) / 2;
  let prevHaClose = (bars[0].open + bars[0].high + bars[0].low + bars[0].close) / 4;

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const haClose = (b.open + b.high + b.low + b.close) / 4;
    const haOpen = i === 0 ? prevHaOpen : (prevHaOpen + prevHaClose) / 2;
    const haHigh = Math.max(b.high, haOpen, haClose);
    const haLow = Math.min(b.low, haOpen, haClose);
    res.push({
      time: b.time,
      open: Number(haOpen.toFixed(5)),
      high: Number(haHigh.toFixed(5)),
      low: Number(haLow.toFixed(5)),
      close: Number(haClose.toFixed(5)),
      volume: b.volume,
    });
    prevHaOpen = haOpen;
    prevHaClose = haClose;
  }
  return res;
}

export function calcSMA(bars: CandlePoint[], period: number): LinePoint[] {
  const out: LinePoint[] = [];
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    sum += bars[i].close;
    if (i >= period) sum -= bars[i - period].close;
    if (i >= period - 1) {
      out.push({ time: bars[i].time, value: Number((sum / period).toFixed(5)) });
    }
  }
  return out;
}

export function calcEMA(bars: CandlePoint[], period: number): LinePoint[] {
  if (bars.length === 0) return [];
  const k = 2 / (period + 1);
  const out: LinePoint[] = [{ time: bars[0].time, value: bars[0].close }];
  let prev = bars[0].close;
  for (let i = 1; i < bars.length; i++) {
    const val = bars[i].close * k + prev * (1 - k);
    out.push({ time: bars[i].time, value: Number(val.toFixed(5)) });
    prev = val;
  }
  return out;
}

export function calcVWMA(bars: CandlePoint[], period: number): LinePoint[] {
  const out: LinePoint[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    let pv = 0;
    let vol = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const v = Math.max(1, bars[j].volume);
      pv += bars[j].close * v;
      vol += v;
    }
    out.push({ time: bars[i].time, value: Number((pv / vol).toFixed(5)) });
  }
  return out;
}

export function calcBollinger(
  bars: CandlePoint[],
  period = 20,
  mult = 2
): { upper: LinePoint[]; mid: LinePoint[]; lower: LinePoint[] } {
  const upper: LinePoint[] = [];
  const mid: LinePoint[] = [];
  const lower: LinePoint[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += bars[j].close;
    const mean = sum / period;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) sq += (bars[j].close - mean) ** 2;
    const sd = Math.sqrt(sq / period);
    const t = bars[i].time;
    mid.push({ time: t, value: Number(mean.toFixed(5)) });
    upper.push({ time: t, value: Number((mean + mult * sd).toFixed(5)) });
    lower.push({ time: t, value: Number((mean - mult * sd).toFixed(5)) });
  }
  return { upper, mid, lower };
}

export function calcVWAP(bars: CandlePoint[]): LinePoint[] {
  const out: LinePoint[] = [];
  let cumPV = 0;
  let cumV = 0;
  for (const b of bars) {
    const typical = (b.high + b.low + b.close) / 3;
    const v = Math.max(1, b.volume);
    cumPV += typical * v;
    cumV += v;
    out.push({ time: b.time, value: Number((cumPV / cumV).toFixed(5)) });
  }
  return out;
}

export function calcIchimoku(
  bars: CandlePoint[],
  tenkanP = 9,
  kijunP = 26,
  senkouBP = 52
): {
  tenkan: LinePoint[];
  kijun: LinePoint[];
  senkouA: LinePoint[];
  senkouB: LinePoint[];
} {
  const midHL = (endIdx: number, len: number) => {
    const start = Math.max(0, endIdx - len + 1);
    let hi = -Infinity;
    let lo = Infinity;
    for (let i = start; i <= endIdx; i++) {
      if (bars[i].high > hi) hi = bars[i].high;
      if (bars[i].low < lo) lo = bars[i].low;
    }
    return (hi + lo) / 2;
  };
  const tenkan: LinePoint[] = [];
  const kijun: LinePoint[] = [];
  const senkouA: LinePoint[] = [];
  const senkouB: LinePoint[] = [];

  for (let i = 0; i < bars.length; i++) {
    const t = bars[i].time;
    if (i >= tenkanP - 1) tenkan.push({ time: t, value: Number(midHL(i, tenkanP).toFixed(5)) });
    if (i >= kijunP - 1) {
      const tk = midHL(i, tenkanP);
      const kj = midHL(i, kijunP);
      kijun.push({ time: t, value: Number(kj.toFixed(5)) });
      senkouA.push({ time: t, value: Number(((tk + kj) / 2).toFixed(5)) });
    }
    if (i >= senkouBP - 1) {
      senkouB.push({ time: t, value: Number(midHL(i, senkouBP).toFixed(5)) });
    }
  }
  return { tenkan, kijun, senkouA, senkouB };
}

export function calcRSISeries(bars: CandlePoint[], period = 14): LinePoint[] {
  if (bars.length <= period) return [];
  const out: LinePoint[] = [];
  for (let i = period; i < bars.length; i++) {
    let gains = 0;
    let losses = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = bars[j].close - bars[j - 1].close;
      if (d >= 0) gains += d;
      else losses -= d;
    }
    const rsi = losses === 0 ? (gains === 0 ? 50 : 100) : 100 - 100 / (1 + gains / losses);
    out.push({ time: bars[i].time, value: Number(rsi.toFixed(2)) });
  }
  return out;
}

export function calcMACDSeries(
  bars: CandlePoint[],
  fast = 12,
  slow = 26,
  signalP = 9
): { macd: LinePoint[]; signal: LinePoint[]; hist: Array<{ time: number; value: number; color: string }> } {
  const emaF = calcEMA(bars, fast);
  const emaS = calcEMA(bars, slow);
  const macd: LinePoint[] = bars.map((b, i) => ({
    time: b.time,
    value: Number(((emaF[i]?.value ?? b.close) - (emaS[i]?.value ?? b.close)).toFixed(5)),
  }));
  const k = 2 / (signalP + 1);
  const signal: LinePoint[] = [];
  let prevSig = macd[0]?.value ?? 0;
  for (let i = 0; i < macd.length; i++) {
    const s = i === 0 ? prevSig : macd[i].value * k + prevSig * (1 - k);
    prevSig = s;
    signal.push({ time: macd[i].time, value: Number(s.toFixed(5)) });
  }
  const hist = macd.map((m, i) => {
    const diff = m.value - signal[i].value;
    return {
      time: m.time,
      value: Number(diff.toFixed(5)),
      color: diff >= 0 ? 'rgba(38, 166, 154, 0.7)' : 'rgba(239, 83, 80, 0.7)',
    };
  });
  return { macd, signal, hist };
}

export function calcATRSeries(bars: CandlePoint[], period = 14): LinePoint[] {
  if (bars.length < 2) return [];
  const trs: number[] = [bars[0].high - bars[0].low];
  for (let i = 1; i < bars.length; i++) {
    trs.push(
      Math.max(
        bars[i].high - bars[i].low,
        Math.abs(bars[i].high - bars[i - 1].close),
        Math.abs(bars[i].low - bars[i - 1].close)
      )
    );
  }
  const out: LinePoint[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += trs[j];
    out.push({ time: bars[i].time, value: Number((sum / period).toFixed(5)) });
  }
  return out;
}
