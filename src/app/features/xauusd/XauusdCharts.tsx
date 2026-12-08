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
import type { XauusdCandle, XauusdEquityPoint, XauusdMarker, XauusdPosition } from './xauusd-api';

function formatBjTime(unixSec: number, withDate = true): string {
  const d = new Date((unixSec + 8 * 3600) * 1000);
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  return withDate ? `${mm}-${dd} ${hh}:${mi}` : `${hh}:${mi}`;
}

function getPalette(dark: boolean) {
  return dark
    ? {
        bg: '#1c1e23',
        text: '#9ca6b8',
        grid: '#272b34',
        border: '#323742',
        up: '#22c55e',
        down: '#ef4444',
        gold: '#e2b45a',
        entry: '#60a5fa',
        stop: '#f59e0b',
        stopLocked: '#34d399',
        target: '#22c55e',
        areaTop: 'rgba(226, 180, 90, 0.34)',
        areaBottom: 'rgba(226, 180, 90, 0.02)',
        baseline: '#64748b',
      }
    : {
        bg: '#ffffff',
        text: '#586478',
        grid: '#edf0f5',
        border: '#dfe4ec',
        up: '#15803d',
        down: '#dc2626',
        gold: '#b87d14',
        entry: '#2563eb',
        stop: '#d97706',
        stopLocked: '#059669',
        target: '#15803d',
        areaTop: 'rgba(184, 125, 20, 0.24)',
        areaBottom: 'rgba(184, 125, 20, 0.01)',
        baseline: '#94a3b8',
      };
}

export function XauusdKlineChart({
  candles,
  markers,
  position,
  datasetKey,
  showMarkers = true,
}: {
  candles: XauusdCandle[];
  markers: XauusdMarker[];
  position: XauusdPosition | null;
  datasetKey: string;
  showMarkers?: boolean;
}) {
  const { appearance } = useAppearance();
  const dark = appearance === 'dark';
  const hostRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const markersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const lastDatasetKeyRef = useRef<string>('');
  const [hoverBar, setHoverBar] = useState<XauusdCandle | null>(null);
  const candlesMapRef = useRef<Map<number, XauusdCandle>>(new Map());

  useEffect(() => {
    const map = new Map<number, XauusdCandle>();
    for (const c of candles) map.set(c.time, c);
    candlesMapRef.current = map;
  }, [candles]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const pal = getPalette(dark);
    const chart = createChart(el, {
      width: el.clientWidth || 720,
      height: 390,
      layout: {
        background: { type: ColorType.Solid, color: pal.bg },
        textColor: pal.text,
        fontFamily: "'Geist Mono Variable', Consolas, monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: pal.grid },
        horzLines: { color: pal.grid },
      },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: {
        borderColor: pal.border,
        scaleMargins: { top: 0.1, bottom: 0.1 },
      },
      timeScale: {
        borderColor: pal.border,
        timeVisible: true,
        secondsVisible: false,
        tickMarkFormatter: (t: Time) => formatBjTime(Number(t), true),
      },
      localization: {
        timeFormatter: (t: Time) => `${formatBjTime(Number(t), true)} BJ`,
        priceFormatter: (p: number) => p.toFixed(2),
      },
    });

    const series = chart.addSeries(CandlestickSeries, {
      upColor: pal.up,
      downColor: pal.down,
      borderVisible: false,
      wickUpColor: pal.up,
      wickDownColor: pal.down,
    });
    const markersPlugin = createSeriesMarkers(series, []);

    chart.subscribeCrosshairMove((param) => {
      if (!param.time) {
        setHoverBar(null);
        return;
      }
      const bar = candlesMapRef.current.get(Number(param.time)) ?? null;
      setHoverBar(bar);
    });

    chartRef.current = chart;
    seriesRef.current = series;
    markersPluginRef.current = markersPlugin;
    lastDatasetKeyRef.current = '';

    const ro = new ResizeObserver((entries) => {
      const width = Math.floor(entries[0]?.contentRect.width ?? 0);
      if (width > 100 && chartRef.current) {
        chartRef.current.applyOptions({ width });
      }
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

  useEffect(() => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    if (!series || !chart) return;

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
      const visibleMarkers = showMarkers ? markers.slice(-36) : [];
      const compact = visibleMarkers.length > 18;
      const mList: SeriesMarker<Time>[] = visibleMarkers.map((m) => {
        const isEntry = m.kind === 'ENTRY';
        const isLong = m.side === 'LONG';
        const isWin = (m.pnl_usd ?? 0) >= 0;
        const shortText = compact
          ? (isEntry ? (isLong ? 'B' : 'S') : '')
          : (isEntry ? (isLong ? '开多' : '开空') : `${(m.pnl_usd ?? 0) >= 0 ? '+' : ''}${(m.pnl_usd ?? 0).toFixed(0)}$`);
        return {
          time: m.time as UTCTimestamp,
          position: isEntry ? (isLong ? 'belowBar' : 'aboveBar') : isLong ? 'aboveBar' : 'belowBar',
          shape: isEntry ? (isLong ? 'arrowUp' : 'arrowDown') : 'circle',
          color: isEntry ? (isLong ? '#16a34a' : '#dc2626') : isWin ? '#059669' : '#d97706',
          text: shortText,
        };
      });
      markersPluginRef.current.setMarkers(mList);
    }

    // Clear old price lines & draw live position entry / dynamic stop / target lines
    for (const pl of priceLinesRef.current) {
      try {
        series.removePriceLine(pl);
      } catch {
        // ignore
      }
    }
    priceLinesRef.current = [];

    if (position) {
      const pal = getPalette(dark);
      const nextLines: IPriceLine[] = [];
      nextLines.push(
        series.createPriceLine({
          price: position.entry_price,
          color: pal.entry,
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: `${position.side === 'LONG' ? '多单开仓' : '空单开仓'} ${position.entry_price.toFixed(2)}`,
        }),
      );
      nextLines.push(
        series.createPriceLine({
          price: position.current_stop_price,
          color: position.trail_active ? pal.stopLocked : pal.stop,
          lineWidth: 2,
          lineStyle: LineStyle.Solid,
          axisLabelVisible: true,
          title: `${position.trail_active ? '动态锁盈线' : 'ATR止损线'} ${position.current_stop_price.toFixed(2)}`,
        }),
      );
      if (position.target_price !== null) {
        nextLines.push(
          series.createPriceLine({
            price: position.target_price,
            color: pal.target,
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: true,
            title: `止盈目标 ${position.target_price.toFixed(2)}`,
          }),
        );
      }
      priceLinesRef.current = nextLines;
    }

    if (lastDatasetKeyRef.current !== datasetKey) {
      chart.timeScale().fitContent();
      lastDatasetKeyRef.current = datasetKey;
    }
  }, [candles, markers, position, datasetKey, dark, showMarkers]);

  const activeBar = hoverBar ?? (candles.length ? candles[candles.length - 1] : null);

  return (
    <div className="xau-chart-wrap">
      <div className="xau-chart-ohlc">
        {activeBar ? (
          <>
            <span className="xau-ohlc-time">{formatBjTime(activeBar.time, true)} BJ</span>
            <span>开 <b>{activeBar.open.toFixed(2)}</b></span>
            <span>高 <b>{activeBar.high.toFixed(2)}</b></span>
            <span>低 <b>{activeBar.low.toFixed(2)}</b></span>
            <span>收 <b>{activeBar.close.toFixed(2)}</b></span>
            <span className={`xau-q-pill is-${activeBar.q_state.toLowerCase()}`}>
              Q-Trend: {activeBar.q_state === 'BUY' ? 'BUY 多' : activeBar.q_state === 'SELL' ? 'SELL 空' : '--'}
            </span>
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
      height: 190,
      layout: {
        background: { type: ColorType.Solid, color: pal.bg },
        textColor: pal.text,
        fontFamily: "'Geist Mono Variable', Consolas, monospace",
        fontSize: 11,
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
      lineColor: pal.gold,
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
      title: '初始 $1,000',
    });

    chartRef.current = chart;
    seriesRef.current = area;
    lastKeyRef.current = '';

    const ro = new ResizeObserver((entries) => {
      const width = Math.floor(entries[0]?.contentRect.width ?? 0);
      if (width > 100 && chartRef.current) chartRef.current.applyOptions({ width });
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
