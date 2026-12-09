import { useEffect, useRef, useState } from 'react';
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import { useAppearance } from '../../hooks/useAppearance';
import type {
  XauusdCandle,
  XauusdEquityPoint,
  XauusdMarker,
  XauusdPosition,
  XauusdTimeframe,
  XauusdTrade,
} from './xauusd-api';

const TF_SECONDS: Record<XauusdTimeframe, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '4h': 14400,
};

function formatBjTime(unixSec: number, withDate = true): string {
  const d = new Date((unixSec + 8 * 3600) * 1000);
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  return withDate ? `${mm}-${dd} ${hh}:${mi}` : `${hh}:${mi}`;
}

/** Match Alpha Desk global convention: RED = rise/profit, GREEN = fall/loss, Slate-Blue = accent. */
function getPalette(dark: boolean) {
  return dark
    ? {
        bg: '#1c1e23',
        text: '#929baa',
        grid: '#292d36',
        border: '#323742',
        rise: '#f07b87',      // Alpha Desk dark --terminal-rise
        fall: '#57bc9f',      // Alpha Desk dark --terminal-fall
        accent: '#8daaff',    // Alpha Desk dark --terminal-accent
        longEntry: '#f07b87',
        shortEntry: '#60a5fa',
        stop: '#dab36b',
        areaLine: '#8daaff',
        areaTop: 'rgba(141, 170, 255, 0.28)',
        areaBottom: 'rgba(141, 170, 255, 0.02)',
        baseline: '#64748b',
      }
    : {
        bg: '#ffffff',
        text: '#606d80',
        grid: '#edf0f5',
        border: '#e1e5ee',
        rise: '#cb3e51',      // Alpha Desk light --terminal-rise
        fall: '#15816a',      // Alpha Desk light --terminal-fall
        accent: '#315ed5',    // Alpha Desk light --terminal-accent
        longEntry: '#cb3e51',
        shortEntry: '#2563eb',
        stop: '#b4690e',
        areaLine: '#315ed5',
        areaTop: 'rgba(49, 94, 213, 0.20)',
        areaBottom: 'rgba(49, 94, 213, 0.01)',
        baseline: '#94a3b8',
      };
}

export type MarkerFilterMode = 'all' | 'entry' | 'exit' | 'none';

export function XauusdKlineChart({
  candles,
  markers,
  position,
  focusedTrade,
  focusSeq,
  timeframe,
  markerMode,
  datasetKey,
  onSelectTradeUid,
}: {
  candles: XauusdCandle[];
  markers: XauusdMarker[];
  position: XauusdPosition | null;
  focusedTrade: XauusdTrade | null;
  focusSeq: number;
  timeframe: XauusdTimeframe;
  markerMode: MarkerFilterMode;
  datasetKey: string;
  onSelectTradeUid?: (uid: string) => void;
}) {
  const { appearance } = useAppearance();
  const dark = appearance === 'dark';
  const hostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const markersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const lastDatasetKeyRef = useRef<string>('');
  const lastFocusKeyRef = useRef<string>('');
  const [hoverBar, setHoverBar] = useState<XauusdCandle | null>(null);
  const candlesMapRef = useRef<Map<number, XauusdCandle>>(new Map());
  const markersByTimeRef = useRef<Map<number, XauusdMarker[]>>(new Map());
  const onSelectRef = useRef(onSelectTradeUid);
  onSelectRef.current = onSelectTradeUid;

  useEffect(() => {
    const map = new Map<number, XauusdCandle>();
    for (const c of candles) map.set(c.time, c);
    candlesMapRef.current = map;
  }, [candles]);

  useEffect(() => {
    const mMap = new Map<number, XauusdMarker[]>();
    for (const m of markers) {
      const list = mMap.get(m.time) ?? [];
      list.push(m);
      mMap.set(m.time, list);
    }
    markersByTimeRef.current = mMap;
  }, [markers]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const pal = getPalette(dark);
    const chart = createChart(el, {
      width: el.clientWidth || 760,
      height: 440,
      layout: {
        background: { type: ColorType.Solid, color: pal.bg },
        textColor: pal.text,
        fontFamily: "'Geist Mono Variable', Consolas, monospace",
        fontSize: 11,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: pal.grid },
        horzLines: { color: pal.grid },
      },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: {
        borderColor: pal.border,
        scaleMargins: { top: 0.11, bottom: 0.11 },
      },
      timeScale: {
        borderColor: pal.border,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 6,
        tickMarkFormatter: (t: Time) => formatBjTime(Number(t), true),
      },
      localization: {
        timeFormatter: (t: Time) => `${formatBjTime(Number(t), true)} BJ`,
        priceFormatter: (p: number) => p.toFixed(2),
      },
    });

    const series = chart.addSeries(CandlestickSeries, {
      upColor: pal.rise,
      downColor: pal.fall,
      borderVisible: false,
      wickUpColor: pal.rise,
      wickDownColor: pal.fall,
    });
    const markersPlugin = createSeriesMarkers(series, []);

    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        setHoverBar(null);
        return;
      }
      setHoverBar(candlesMapRef.current.get(Number(param.time)) ?? null);
    });

    chart.subscribeClick((param) => {
      if (!param.time || !onSelectRef.current) return;
      const list = markersByTimeRef.current.get(Number(param.time));
      if (list && list.length > 0 && list[0].trade_uid !== 'OPEN_POS') {
        onSelectRef.current(list[0].trade_uid);
      }
    });

    chartRef.current = chart;
    seriesRef.current = series;
    markersPluginRef.current = markersPlugin;
    lastDatasetKeyRef.current = '';
    lastFocusKeyRef.current = '';

    const ro = new ResizeObserver((entries) => {
      const width = Math.floor(entries[0]?.contentRect.width ?? 0);
      if (width > 120 && chartRef.current) chartRef.current.applyOptions({ width });
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      markersPluginRef.current = null;
      priceLinesRef.current = [];
      seriesRef.current = null;
      chart.remove();
      chartRef.current = null;
    };
  }, [dark]);

  // Update candles, markers & price lines without flickering
  useEffect(() => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart) return;
    const pal = getPalette(dark);

    series.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      })),
    );

    if (markersPluginRef.current) {
      const focusUid = focusedTrade?.trade_uid ?? null;
      let filtered = markers.filter((m) => {
        if (focusUid && m.trade_uid === focusUid) return true;
        if (markerMode === 'none') return false;
        if (markerMode === 'entry') return m.kind === 'ENTRY';
        if (markerMode === 'exit') return m.kind === 'EXIT';
        return true;
      });
      // Keep chart readable while ALWAYS keeping focused trade markers
      if (filtered.length > 48) {
        const focusOnes = focusUid ? filtered.filter((m) => m.trade_uid === focusUid) : [];
        const tailOnes = filtered.slice(-44).filter((m) => m.trade_uid !== focusUid);
        filtered = [...focusOnes, ...tailOnes].sort((a, b) => a.time - b.time);
      }
      const dense = filtered.length > 22;

      const mList: SeriesMarker<Time>[] = filtered.map((m) => {
        const isFocused = focusUid !== null && m.trade_uid === focusUid;
        const isEntry = m.kind === 'ENTRY';
        const isLong = m.side === 'LONG';
        const pnl = m.pnl_usd ?? 0;
        const isProfit = pnl >= 0;

        let color = isEntry
          ? (isLong ? pal.longEntry : pal.shortEntry)
          : (isProfit ? pal.rise : pal.fall);

        let text = '';
        if (isFocused) {
          text = isEntry
            ? `★ #${m.trade_id} ${isLong ? '开多' : '开空'} @${m.price.toFixed(2)}`
            : `★ #${m.trade_id} 平${isLong ? '多' : '空'} ${pnl >= 0 ? '+' : ''}${pnl.toFixed(2)}$`;
        } else if (!dense) {
          text = isEntry
            ? `${isLong ? '开多' : '开空'} ${m.price.toFixed(1)}`
            : `平 ${pnl >= 0 ? '+' : ''}${pnl.toFixed(0)}$`;
        } else {
          text = isEntry ? (isLong ? '多' : '空') : `${pnl >= 0 ? '+' : ''}${pnl.toFixed(0)}$`;
        }

        return {
          time: m.time as UTCTimestamp,
          position: isEntry ? (isLong ? 'belowBar' : 'aboveBar') : isLong ? 'aboveBar' : 'belowBar',
          shape: isEntry ? (isLong ? 'arrowUp' : 'arrowDown') : isFocused ? 'square' : 'circle',
          color,
          size: isFocused ? 2 : 1,
          text,
        };
      });
      markersPluginRef.current.setMarkers(mList);
    }

    // Clear old price lines
    for (const pl of priceLinesRef.current) {
      try {
        series.removePriceLine(pl);
      } catch {
        // ignore
      }
    }
    priceLinesRef.current = [];
    const nextLines: IPriceLine[] = [];

    // 1. Live open position price lines
    if (position) {
      nextLines.push(
        series.createPriceLine({
          price: position.entry_price,
          color: pal.accent,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: `当前${position.side === 'LONG' ? '多单' : '空单'} ${position.entry_price.toFixed(2)}`,
        }),
      );
      nextLines.push(
        series.createPriceLine({
          price: position.current_stop_price,
          color: position.trail_active ? pal.rise : pal.stop,
          lineWidth: 2,
          lineStyle: LineStyle.Solid,
          axisLabelVisible: true,
          title: `${position.trail_active ? '动态锁盈' : 'ATR止损'} ${position.current_stop_price.toFixed(2)}`,
        }),
      );
      if (position.target_price !== null) {
        nextLines.push(
          series.createPriceLine({
            price: position.target_price,
            color: pal.rise,
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: true,
            title: `目标止盈 ${position.target_price.toFixed(2)}`,
          }),
        );
      }
    }

    // 2. Focused historical trade spotlight lines (Entry, Exit, Initial SL)
    if (focusedTrade) {
      nextLines.push(
        series.createPriceLine({
          price: focusedTrade.entry_price,
          color: pal.accent,
          lineWidth: 2,
          lineStyle: LineStyle.Solid,
          axisLabelVisible: true,
          title: `#${focusedTrade.id} 开仓 ${focusedTrade.entry_price.toFixed(2)}`,
        }),
      );
      nextLines.push(
        series.createPriceLine({
          price: focusedTrade.exit_price,
          color: focusedTrade.pnl_usd >= 0 ? pal.rise : pal.fall,
          lineWidth: 2,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: `#${focusedTrade.id} 平仓 ${focusedTrade.exit_price.toFixed(2)} (${focusedTrade.pnl_usd >= 0 ? '+' : ''}${focusedTrade.pnl_usd.toFixed(1)}$)`,
        }),
      );
      if (typeof focusedTrade.initial_stop_price === 'number') {
        nextLines.push(
          series.createPriceLine({
            price: focusedTrade.initial_stop_price,
            color: pal.stop,
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: true,
            title: `#${focusedTrade.id} 初始止损 ${focusedTrade.initial_stop_price.toFixed(2)}`,
          }),
        );
      }
    }
    priceLinesRef.current = nextLines;

    // Initial viewport fit (last ~110 candles so candlesticks are big & clear, not squished!)
    if (lastDatasetKeyRef.current !== datasetKey && !focusedTrade) {
      if (candles.length > 110) {
        const fromTs = candles[candles.length - 110].time;
        const toTs = candles[candles.length - 1].time + TF_SECONDS[timeframe] * 4;
        chart.timeScale().setVisibleRange({ from: fromTs as UTCTimestamp, to: toTs as UTCTimestamp });
      } else {
        chart.timeScale().fitContent();
      }
      lastDatasetKeyRef.current = datasetKey;
    }
  }, [candles, markers, position, focusedTrade, markerMode, datasetKey, timeframe, dark]);

  // Smooth zoom-to-trade whenever focusedTrade or focusSeq changes!
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !focusedTrade || candles.length === 0) return;
    const focusKey = `${focusedTrade.trade_uid}:${focusSeq}:${timeframe}:${candles[0].time}`;
    if (lastFocusKeyRef.current === focusKey) return;

    const tfSec = TF_SECONDS[timeframe];
    const offset = tfSec === 14400 ? 7200 : 0;
    const align = (ts: number) => Math.floor((ts + offset) / tfSec) * tfSec - offset;
    const eBar = align(focusedTrade.entry_ts);
    const xBar = align(focusedTrade.exit_ts);

    const cMin = candles[0].time;
    const cMax = candles[candles.length - 1].time;
    if (xBar >= cMin && eBar <= cMax) {
      const spanBars = Math.max(1, Math.round((xBar - eBar) / tfSec));
      const padBars = Math.max(18, Math.min(60, Math.round(spanBars * 0.8)));
      const fromTs = Math.max(cMin, eBar - padBars * tfSec);
      const toTs = Math.min(cMax + tfSec * 5, xBar + padBars * tfSec);
      try {
        chart.timeScale().setVisibleRange({
          from: fromTs as UTCTimestamp,
          to: Math.max(fromTs + tfSec * 10, toTs) as UTCTimestamp,
        });
        lastFocusKeyRef.current = focusKey;
      } catch {
        chart.timeScale().fitContent();
      }
    }
  }, [focusedTrade, focusSeq, candles, timeframe]);

  const lastBar = candles.length ? candles[candles.length - 1] : null;
  const activeBar = hoverBar ?? lastBar;
  const barTone = activeBar ? (activeBar.close >= activeBar.open ? 'is-rise' : 'is-fall') : '';

  return (
    <div className="xau-chart-wrap">
      <div className="xau-chart-ohlc">
        {activeBar ? (
          <>
            <span className="xau-ohlc-time">{formatBjTime(activeBar.time, true)} BJ</span>
            <span>开 <b>{activeBar.open.toFixed(2)}</b></span>
            <span>高 <b className="is-rise">{activeBar.high.toFixed(2)}</b></span>
            <span>低 <b className="is-fall">{activeBar.low.toFixed(2)}</b></span>
            <span>收 <b className={barTone}>{activeBar.close.toFixed(2)}</b></span>
            <span className={`xau-q-pill is-${activeBar.q_state.toLowerCase()}`}>
              Q: {activeBar.q_state === 'BUY' ? 'BUY 多' : activeBar.q_state === 'SELL' ? 'SELL 空' : '--'}
            </span>
            {activeBar.is_forming && (
              <span className="xau-forming-badge">
                实时形成中 ({activeBar.minute_count ?? 1}/{TF_SECONDS[timeframe] / 60}m)
              </span>
            )}
          </>
        ) : (
          <span>暂无 K 线数据</span>
        )}
      </div>
      <div ref={hostRef} className="xau-chart-canvas" />
    </div>
  );
}

export function XauusdEquityChart({ points, datasetKey }: { points: XauusdEquityPoint[]; datasetKey: string }) {
  const { appearance } = useAppearance();
  const dark = appearance === 'dark';
  const hostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Area'> | null>(null);
  const lastKeyRef = useRef<string>('');

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const pal = getPalette(dark);
    const chart = createChart(el, {
      width: el.clientWidth || 720,
      height: 220,
      layout: {
        background: { type: ColorType.Solid, color: pal.bg },
        textColor: pal.text,
        fontFamily: "'Geist Mono Variable', Consolas, monospace",
        fontSize: 11,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: pal.grid },
        horzLines: { color: pal.grid },
      },
      rightPriceScale: {
        borderColor: pal.border,
        scaleMargins: { top: 0.14, bottom: 0.14 },
      },
      timeScale: {
        borderColor: pal.border,
        timeVisible: true,
        secondsVisible: false,
        tickMarkFormatter: (t: Time) => formatBjTime(Number(t), true),
      },
      localization: {
        timeFormatter: (t: Time) => `${formatBjTime(Number(t), true)} BJ`,
        priceFormatter: (p: number) => `$${p.toFixed(2)}`,
      },
    });
    const area = chart.addSeries(AreaSeries, {
      lineColor: pal.areaLine,
      topColor: pal.areaTop,
      bottomColor: pal.areaBottom,
      lineWidth: 2,
    });
    area.createPriceLine({
      price: 1000,
      color: pal.baseline,
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      axisLabelVisible: true,
      title: '初始本金 $1,000',
    });

    chartRef.current = chart;
    seriesRef.current = area;
    lastKeyRef.current = '';

    const ro = new ResizeObserver((entries) => {
      const width = Math.floor(entries[0]?.contentRect.width ?? 0);
      if (width > 120 && chartRef.current) chartRef.current.applyOptions({ width });
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      seriesRef.current = null;
      chart.remove();
      chartRef.current = null;
    };
  }, [dark]);

  useEffect(() => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart) return;
    series.setData(
      points.map((p) => ({
        time: p.time as UTCTimestamp,
        value: p.equity,
      })),
    );
    if (lastKeyRef.current !== datasetKey) {
      chart.timeScale().fitContent();
      lastKeyRef.current = datasetKey;
    }
  }, [points, datasetKey]);

  return <div ref={hostRef} className="xau-equity-canvas" />;
}
