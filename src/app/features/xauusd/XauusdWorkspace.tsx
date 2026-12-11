import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  X,
  XCircle,
} from 'lucide-react';
import {
  fetchXauusdLiveTick,
  fetchXauusdSnapshot,
  type XauusdCandle,
  type XauusdPeriod,
  type XauusdSizing,
  type XauusdSnapshot,
  type XauusdTimeframe,
  type XauusdTrade,
} from './xauusd-api';
import { XauusdEquityChart, XauusdKlineChart, type MarkerFilterMode } from './XauusdCharts';

const TIMEFRAMES: XauusdTimeframe[] = ['1m', '5m', '15m', '30m', '1h', '4h'];
const PERIOD_OPTIONS: Array<{ id: XauusdPeriod; label: string }> = [
  { id: 'dec_live', label: '12月实盘 (12.01起)' },
  { id: 'nov_valid', label: '11月至今' },
  { id: 'oct_oos', label: '10月至今' },
  { id: 'h2_2026', label: '下半年 (07.01起)' },
];
const SIZING_OPTIONS: Array<{ id: XauusdSizing; label: string; tip: string }> = [
  { id: 'lot001', label: '0.01手 ($1/点)', tip: '1 盎司：黄金每波动 1 点 = 账户盈亏 $1' },
  { id: 'lot005', label: '0.05手 ($5/点)', tip: '5 盎司（回测标准手数）：黄金每波动 1 点 = 账户盈亏 $5' },
  { id: 'lot010', label: '0.10手 ($10/点)', tip: '10 盎司：黄金每波动 1 点 = 账户盈亏 $10' },
];
const REFRESH_MS = 15_000;
const TICK_REFRESH_MS = 1_500;

function fmtUsd(v: number, signed = false): string {
  if (!Number.isFinite(v)) return '--';
  const sign = signed && v > 0 ? '+' : v < 0 ? '-' : '';
  return `${sign}$${Math.abs(v).toFixed(2)}`;
}

function fmtPts(v: number, digits = 2, signed = true): string {
  if (!Number.isFinite(v)) return '--';
  const sign = signed && v > 0 ? '+' : '';
  return `${sign}${v.toFixed(digits)}点`;
}

function fmtSigned(v: number, digits = 2, suffix = ''): string {
  if (!Number.isFinite(v)) return '--';
  return `${v > 0 ? '+' : ''}${v.toFixed(digits)}${suffix}`;
}

function fmtAge(seconds: number): string {
  if (seconds < 60) return `${seconds}秒前`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}分钟前`;
  return `${(seconds / 3600).toFixed(1)}小时前`;
}

export function XauusdWorkspace() {
  const STRATEGY_ID = 'A_BI_Q60_ATR';
  const [sizing, setSizing] = useState<XauusdSizing>('lot005');
  const [timeframe, setTimeframe] = useState<XauusdTimeframe>('15m');
  const [period, setPeriod] = useState<XauusdPeriod>('dec_live');
  const [markerMode, setMarkerMode] = useState<MarkerFilterMode>('all');
  const [showQTrend, setShowQTrend] = useState<boolean>(true);
  const [showMacd, setShowMacd] = useState<boolean>(true);
  const [showAtr, setShowAtr] = useState<boolean>(true);
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [rightTab, setRightTab] = useState<'checks' | 'matrix'>('checks');
  const [bottomTab, setBottomTab] = useState<'trades' | 'equity' | 'rules'>('trades');
  const [sideFilter, setSideFilter] = useState<'ALL' | 'LONG' | 'SHORT'>('ALL');
  const [pnlFilter, setPnlFilter] = useState<'ALL' | 'WIN' | 'LOSS'>('ALL');

  const [focusedUid, setFocusedUid] = useState<string | null>(null);
  const [focusTs, setFocusTs] = useState<number | null>(null);
  const [focusSeq, setFocusSeq] = useState<number>(0);

  const [data, setData] = useState<XauusdSnapshot | null>(null);
  const [liveCandle, setLiveCandle] = useState<XauusdCandle | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const chartSectionRef = useRef<HTMLElement | null>(null);

  const loadSnapshot = useCallback(
    async (silent = false, customFocusTs: number | null = focusTs) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading((prev) => prev && !data);
        setRefreshing(true);
      }
      try {
        const snap = await fetchXauusdSnapshot(
          {
            strategy: STRATEGY_ID,
            sizing,
            timeframe,
            bars: 1500,
            period,
            focus_ts: customFocusTs,
          },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setData(snap);
        setLiveCandle(snap.candles.length ? snap.candles[snap.candles.length - 1] : null);
        setError(null);
      } catch (err: unknown) {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : 'XAUUSD 策略接口请求失败');
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [sizing, timeframe, period, focusTs],
  );

  useEffect(() => {
    void loadSnapshot(false);
    return () => {
      abortRef.current?.abort();
    };
  }, [loadSnapshot]);

  useEffect(() => {
    if (!autoRefresh || focusTs !== null) return;
    const timer = window.setInterval(() => {
      void loadSnapshot(true, null);
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [autoRefresh, focusTs, loadSnapshot]);

  useEffect(() => {
    if (!autoRefresh || focusTs !== null) return;
    let active = true;
    const pollTick = async () => {
      try {
        const tick = await fetchXauusdLiveTick({ sizing, timeframe, period });
        if (!active) return;
        if (tick.forming_candle) {
          setLiveCandle(tick.forming_candle);
        }
        setData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            meta: {
              ...prev.meta,
              updated_at_epoch: tick.meta.updated_at_epoch,
              updated_at_bj: tick.meta.updated_at_bj,
              latest_bar_age_seconds: tick.meta.latest_bar_age_seconds,
              is_live_fresh: tick.meta.is_live_fresh,
              is_tick_live: tick.meta.is_tick_live,
              data_source: tick.meta.data_source,
              spread_points: tick.meta.spread_points,
              spread_usd: tick.meta.spread_points,
            },
            quote: tick.quote,
            live_execution: {
              ...prev.live_execution,
              position: tick.position,
            },
            metrics: {
              ...prev.metrics,
              net_points: tick.metrics.net_points,
              net_pnl: tick.metrics.net_pnl,
              equity: tick.metrics.equity,
              ret_pct: tick.metrics.ret_pct,
            },
            signal_proximity: tick.signal_proximity ?? prev.signal_proximity,
          };
        });
      } catch {
        // Keep last quote silently; 15s snapshot loop handles recovery
      }
    };
    const timer = window.setInterval(() => {
      void pollTick();
    }, TICK_REFRESH_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [autoRefresh, focusTs, sizing, timeframe, period]);

  const handleSelectPeriod = (p: XauusdPeriod) => {
    setFocusedUid(null);
    setFocusTs(null);
    setPeriod(p);
  };

  const filteredTrades = useMemo(() => {
    if (!data) return [];
    return data.trades.filter((t) => {
      if (sideFilter !== 'ALL' && t.side !== sideFilter) return false;
      if (pnlFilter === 'WIN' && t.points <= 0) return false;
      if (pnlFilter === 'LOSS' && t.points >= 0) return false;
      return true;
    });
  }, [data, sideFilter, pnlFilter]);

  const focusedTrade: XauusdTrade | null = useMemo(() => {
    if (!data || !focusedUid) return null;
    return data.trades.find((t) => t.trade_uid === focusedUid) ?? null;
  }, [data, focusedUid]);

  const locateTrade = useCallback(
    (trade: XauusdTrade, scrollToChart = true) => {
      setFocusedUid(trade.trade_uid);
      setFocusSeq((s) => s + 1);
      if (markerMode === 'none') setMarkerMode('all');

      if (data && data.candles.length > 0) {
        const cMin = data.candles[0].time;
        const cMax = data.candles[data.candles.length - 1].time + 3600;
        if (trade.entry_ts < cMin || trade.exit_ts > cMax) {
          setFocusTs(trade.entry_ts);
        }
      }
      if (scrollToChart && chartSectionRef.current) {
        chartSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    },
    [data, markerMode],
  );

  const clearFocus = useCallback(() => {
    setFocusedUid(null);
    if (focusTs !== null) {
      setFocusTs(null);
    }
  }, [focusTs]);

  const stepFocusTrade = useCallback(
    (delta: number) => {
      if (!filteredTrades.length) return;
      if (!focusedUid) {
        locateTrade(filteredTrades[0], false);
        return;
      }
      const idx = filteredTrades.findIndex((t) => t.trade_uid === focusedUid);
      const nextIdx = idx < 0 ? 0 : (idx + delta + filteredTrades.length) % filteredTrades.length;
      locateTrade(filteredTrades[nextIdx], false);
    },
    [filteredTrades, focusedUid, locateTrade],
  );

  if (loading && !data) {
    return (
      <main className="xau-desk">
        <div className="terminal-panel xau-state-box" role="status">
          <span className="loading-pulse" />
          正在加载 XAUUSD 实时行情与纯点数动态 ATR 策略…
        </div>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="xau-desk">
        <div className="terminal-panel xau-state-box is-error" role="status">
          <AlertTriangle size={18} />
          <span>{error || '暂无法获取 XAUUSD 策略数据'}</span>
          <button type="button" className="terminal-button" onClick={() => void loadSnapshot(false)}>
            重新加载
          </button>
        </div>
      </main>
    );
  }

  const { meta, quote, strategy, signal_matrix, regime_states, condition_checks, live_execution, metrics } = data;
  const pos = live_execution.position;
  const risk = live_execution.risk_state;
  const chgTone = quote.change_24h_usd >= 0 ? 'is-rise' : 'is-fall';
  const pnlTone = metrics.net_points >= 0 ? 'is-rise' : 'is-fall';
  const datasetKey = `${STRATEGY_ID}:${sizing}:${timeframe}:${period}:${focusTs ?? 'live'}`;
  const passCount = condition_checks.filter((c) => c.passed).length;

  return (
    <main className="xau-desk" data-testid="xauusd-workspace">
      {/* 1. COMPACT NATIVE QUOTE & PURE-POINTS STRATEGY HEADER */}
      <section className="terminal-panel xau-top-card">
        <div className="xau-quote-row">
          <div className="xau-quote-main">
            <div className="xau-title-line">
              <strong>现货黄金</strong>
              <span className="xau-code">XAUUSD</span>
              <span className={`xau-live-badge ${meta.is_live_fresh ? 'is-online' : 'is-delayed'}`}>
                <i /> {meta.is_tick_live ? '秒级实时' : (meta.is_live_fresh ? '1m实时' : '行情延迟')} · {meta.updated_at_bj.slice(5)} ({fmtAge(meta.latest_bar_age_seconds)})
              </span>
            </div>
            <div className="xau-price-line">
              <span className={`xau-big-price ${chgTone}`}>{quote.mid.toFixed(2)}</span>
              <span className={`xau-delta-tag ${chgTone}`}>
                {fmtPts(quote.change_24h_usd, 2)} ({fmtSigned(quote.change_24h_pct, 2, '%')})
              </span>
              <div className="xau-kv-strip">
                <span>卖价 Bid <b>{quote.bid.toFixed(2)}</b></span>
                <span>买价 Ask <b>{quote.ask.toFixed(2)}</b></span>
                <span>点差 <b>{quote.spread.toFixed(2)} 点</b></span>
                <span>24H <b>{quote.low_24h.toFixed(1)}–{quote.high_24h.toFixed(1)}</b></span>
                <span>5m ATR <b>{quote.m5_atr.toFixed(2)} 点</b></span>
                <span>15m ATR <b>{quote.m15_atr.toFixed(2)} 点</b></span>
              </div>
            </div>
          </div>

          <div className="xau-toolbar-controls">
            <div className="xau-seg" role="group" aria-label="统计区间">
              {PERIOD_OPTIONS.map((opt) => (
                <button
                  type="button"
                  key={opt.id}
                  className={period === opt.id ? 'is-active' : ''}
                  onClick={() => handleSelectPeriod(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="xau-seg" role="group" aria-label="开仓手数 (不影响点数信号)">
              {SIZING_OPTIONS.map((opt) => (
                <button
                  type="button"
                  key={opt.id}
                  className={sizing === opt.id ? 'is-active' : ''}
                  title={opt.tip}
                  onClick={() => setSizing(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className={`xau-btn ${autoRefresh && focusTs === null ? 'is-active' : ''}`}
              onClick={() => setAutoRefresh((v) => !v)}
              title="15 秒自动同步最新 1 分钟行情并刷新当前形成中 K 线"
            >
              {autoRefresh && focusTs === null ? <Pause size={13} /> : <Play size={13} />}
              <span>{focusTs !== null ? '定位暂停刷新' : autoRefresh ? '秒级同步' : '已暂停'}</span>
            </button>

            <button
              type="button"
              className="xau-btn"
              onClick={() => void loadSnapshot(true)}
              disabled={refreshing}
            >
              <RefreshCw size={13} className={refreshing ? 'xau-spin' : ''} />
              <span>刷新</span>
            </button>
          </div>
        </div>

        {/* FINALIZED SINGLE-STRATEGY LIVE SUMMARY BAR */}
        <div className="xau-single-bar" data-testid="xauusd-single-bar">
          <div className="xau-single-left">
            <strong>{strategy.short_name}</strong>
            <span className="xau-st-badge">{strategy.badge}</span>
            <span className="xau-params-chip">{strategy.params_tag || 'Q-Trend mult=0.8 · ATR=14 · MACD(8,21,5)'}</span>
            <span className={`xau-st-pos is-${pos ? pos.side.toLowerCase() : 'flat'}`}>
              {pos ? (pos.side === 'LONG' ? '持多中' : '持空中') : '空仓待机'}
            </span>
          </div>
          <div className="xau-single-right">
            <div className="xau-single-stat">
              <span>区间净点数</span>
              <b className={pnlTone}>
                {fmtPts(metrics.net_points, 1)} <small>({fmtUsd(metrics.net_pnl, true)})</small>
              </b>
            </div>
            <div className="xau-single-stat">
              <span>成交 / 胜率</span>
              <b>{metrics.trades} 笔 · {metrics.win_rate_pct.toFixed(1)}%</b>
            </div>
            <div className="xau-single-stat">
              <span>17.4M 全周期基准</span>
              <b className="is-rise">
                +{strategy.benchmark_18m.net_points.toLocaleString('en-US', { maximumFractionDigits: 1 })} 点 · 夏普 {strategy.benchmark_18m.sharpe.toFixed(2)}
              </b>
            </div>
          </div>
        </div>
      </section>

      {error && (
        <div className="xau-notice" role="status">
          <AlertTriangle size={14} />
          <span>刷新提示：{error}（已保留最近一次可用快照）</span>
        </div>
      )}

      {/* 2. PRIMARY WORKSPACE: LEFT K-LINE DESK + RIGHT LIVE SNAPSHOT */}
      <div className="xau-workbench">
        <section className="terminal-panel xau-chart-panel" ref={chartSectionRef}>
          <div className="xau-chart-header">
            <div className="xau-seg" role="group" aria-label="K线周期">
              {TIMEFRAMES.map((tf) => (
                <button
                  type="button"
                  key={tf}
                  className={timeframe === tf ? 'is-active' : ''}
                  onClick={() => setTimeframe(tf)}
                >
                  {tf}
                </button>
              ))}
            </div>

            <div className="xau-chart-tools">
              <div className="xau-seg" role="group" aria-label="买卖标记过滤">
                <button type="button" className={markerMode === 'all' ? 'is-active' : ''} onClick={() => setMarkerMode('all')}>
                  开平标记
                </button>
                <button type="button" className={markerMode === 'entry' ? 'is-active' : ''} onClick={() => setMarkerMode('entry')}>
                  仅开仓
                </button>
                <button type="button" className={markerMode === 'exit' ? 'is-active' : ''} onClick={() => setMarkerMode('exit')}>
                  仅平仓
                </button>
                <button type="button" className={markerMode === 'none' ? 'is-active' : ''} onClick={() => setMarkerMode('none')}>
                  隐藏
                </button>
              </div>

              <div className="xau-seg" role="group" aria-label="图表指标叠加">
                <button
                  type="button"
                  className={showQTrend ? 'is-active' : ''}
                  onClick={() => setShowQTrend((v) => !v)}
                  title="在主图叠加 Q-Trend 趋势中轴与 ±0.8×ATR14 突破通道"
                >
                  Q-Trend通道
                </button>
                <button
                  type="button"
                  className={showMacd ? 'is-active' : ''}
                  onClick={() => setShowMacd((v) => !v)}
                  title="显示下方联动 MACD(8,21,5) 动能副图"
                >
                  MACD
                </button>
                <button
                  type="button"
                  className={showAtr ? 'is-active' : ''}
                  onClick={() => setShowAtr((v) => !v)}
                  title="显示下方联动 Wilder ATR14（纯黄金点数）副图"
                >
                  ATR14
                </button>
              </div>

              {filteredTrades.length > 0 && (
                <div className="xau-trade-stepper">
                  <button
                    type="button"
                    className="xau-btn"
                    onClick={() => stepFocusTrade(1)}
                    title="定位到更早一笔成交"
                  >
                    <ChevronLeft size={14} />
                    <span>上一笔</span>
                  </button>
                  <button
                    type="button"
                    className="xau-btn"
                    onClick={() => stepFocusTrade(-1)}
                    title="定位到更新一笔成交"
                  >
                    <span>下一笔</span>
                    <ChevronRight size={14} />
                  </button>
                  {focusedTrade && (
                    <button type="button" className="xau-btn is-active" onClick={clearFocus}>
                      <span>回到最新</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {focusedTrade && (
            <div className="xau-spotlight-bar">
              <Crosshair size={15} />
              <div className="xau-spotlight-text">
                <strong>已定位第 #{focusedTrade.id} 笔</strong>
                <span className={`xau-pill ${focusedTrade.side === 'LONG' ? 'is-rise' : 'is-short-blue'}`}>
                  {focusedTrade.side === 'LONG' ? '做多' : '做空'} {focusedTrade.lots.toFixed(2)}手
                </span>
                <span>
                  开仓 <b>{focusedTrade.entry_price.toFixed(2)}</b> ({focusedTrade.entry_time_bj.slice(5)}) → 平仓 <b>{focusedTrade.exit_price.toFixed(2)}</b> ({focusedTrade.exit_time_bj.slice(5)})
                </span>
                <span>
                  初始止损 -{focusedTrade.initial_stop_points.toFixed(1)}点 · 最高浮盈 +{focusedTrade.mfe_points.toFixed(1)}点 · 持仓 {focusedTrade.holding_min.toFixed(0)}m · {focusedTrade.reason}
                </span>
                <b className={focusedTrade.points >= 0 ? 'is-rise' : 'is-fall'}>
                  {fmtPts(focusedTrade.points, 2)} ({fmtUsd(focusedTrade.pnl_usd, true)})
                </b>
              </div>
              <button type="button" className="xau-spotlight-close" onClick={clearFocus} aria-label="取消定位">
                <X size={14} />
              </button>
            </div>
          )}

          {data.signal_proximity && (
            <div className={`xau-prox-strip is-${data.signal_proximity.stage.toLowerCase()}`} data-testid="xau-prox-strip">
              <div className="xau-prox-head">
                <span className="xau-prox-badge">
                  {pos ? '持仓保护进度' : `开仓临近度 ${data.signal_proximity.matched}/${data.signal_proximity.total}`}
                </span>
                <strong className="xau-prox-headline">{data.signal_proximity.headline}</strong>
              </div>
              <div className="xau-prox-pills">
                {data.signal_proximity.items.map((item) => (
                  <div key={item.key} className={`xau-prox-pill ${item.passed ? 'is-pass' : 'is-wait'}`}>
                    <span className="xau-prox-pill-top">
                      <i>{item.passed ? '✓' : '○'}</i>
                      <b>{item.label}</b>
                      <em className={item.bias === 'LONG' ? 'is-rise' : item.bias === 'SHORT' ? 'is-fall' : ''}>
                        {item.value}
                      </em>
                    </span>
                    <small>{item.hint}</small>
                  </div>
                ))}
              </div>
            </div>
          )}

          <XauusdKlineChart
            candles={data.candles}
            markers={data.markers}
            position={pos}
            focusedTrade={focusedTrade}
            focusSeq={focusSeq}
            timeframe={timeframe}
            markerMode={markerMode}
            datasetKey={datasetKey}
            liveCandle={focusTs === null ? liveCandle : null}
            showQTrend={showQTrend}
            showMacd={showMacd}
            showAtr={showAtr}
            m5Atr={quote.m5_atr}
            m15Atr={quote.m15_atr}
            onSelectTradeUid={(uid) => {
              const found = data.trades.find((t) => t.trade_uid === uid);
              if (found) locateTrade(found, false);
            }}
          />

          <div className="xau-chart-foot">
            <div className="xau-legend">
              <span><i className="lg-dot is-rise" />阳线 / 开多 / 盈利平仓</span>
              <span><i className="lg-dot is-short" />开空标记</span>
              <span><i className="lg-dot is-fall" />阴线 / 亏损平仓</span>
              <span><i className="lg-line is-accent" />开仓价线</span>
              <span><i className="lg-line is-stop" />3×5mATR止损 / ATR动态锁盈线</span>
            </div>
            <span className="xau-foot-hint">提示：止损与移动止盈仅按纯黄金点数触发（1点=报价波动1.00），点击下方任意成交记录可直接定位 K 线</span>
          </div>
        </section>

        {/* RIGHT: COMPACT SNAPSHOT & SIGNAL SIDEBAR */}
        <aside className="terminal-panel xau-side-panel">
          <div className="xau-side-section">
            <div className="xau-side-head">
              <h3><Activity size={15} /> 实时模拟执行</h3>
              <span className="xau-side-chip">
                点数 <b className={pnlTone}>{fmtPts(metrics.net_points, 1)}</b> · 净值 <b className={pnlTone}>${metrics.equity.toFixed(2)}</b>
              </span>
            </div>

            <div className={`xau-exec-banner is-${live_execution.status.toLowerCase()}`}>
              {live_execution.status_label}
            </div>

            {pos ? (
              <div className="xau-pos-card">
                <div className="xau-pos-top">
                  <span className={`xau-pill ${pos.side === 'LONG' ? 'is-rise' : 'is-short-blue'}`}>
                    {pos.side === 'LONG' ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
                    {pos.side === 'LONG' ? '持多' : '持空'} {pos.lots.toFixed(2)} 手
                  </span>
                  <strong className={pos.floating_points >= 0 ? 'is-rise' : 'is-fall'}>
                    {fmtPts(pos.floating_points, 2)} ({fmtUsd(pos.floating_pnl_usd, true)})
                  </strong>
                </div>
                <div className="xau-kv-grid">
                  <div><span>开仓成交价</span><b>{pos.entry_price.toFixed(2)}</b></div>
                  <div><span>当前平仓价</span><b>{pos.current_exit_quote.toFixed(2)}</b></div>
                  <div><span>初始止损价</span><b>{pos.initial_stop_price.toFixed(2)}</b></div>
                  <div>
                    <span>{pos.trail_active ? 'ATR动态锁盈价' : '有效止损价'}</span>
                    <b className={pos.trail_active ? 'is-rise' : ''}>{pos.current_stop_price.toFixed(2)} ({fmtPts(pos.locked_points, 2)})</b>
                  </div>
                  <div><span>最高浮盈点数</span><b>+{pos.mfe_points.toFixed(2)} 点 (满{pos.act_points.toFixed(0)}点激活)</b></div>
                  <div><span>持仓时长</span><b>{pos.holding_minutes.toFixed(0)} 分钟</b></div>
                </div>
              </div>
            ) : null}

            <div className="xau-risk-row">
              <div><span>下笔3×5mATR止损</span><b>{risk.planned_next_sl_points.toFixed(2)} 点</b></div>
              <div><span>当前ATR追踪回撤</span><b>{risk.current_trail_pullback_points.toFixed(2)} 点</b></div>
              <div><span>当前开仓手数</span><b>{risk.planned_next_lots.toFixed(2)}手 (${strategy.usd_per_point.toFixed(0)}/点)</b></div>
            </div>
          </div>

          <div className="xau-side-tabs">
            <button
              type="button"
              className={rightTab === 'checks' ? 'is-active' : ''}
              onClick={() => setRightTab('checks')}
            >
              实时规则状态 ({passCount}/{condition_checks.length})
            </button>
            <button
              type="button"
              className={rightTab === 'matrix' ? 'is-active' : ''}
              onClick={() => setRightTab('matrix')}
            >
              多周期信号矩阵
            </button>
          </div>

          {rightTab === 'checks' ? (
            <div className="xau-side-scroll">
              {condition_checks.map((chk, idx) => (
                <div className="xau-cond-row" key={`${chk.name}-${idx}`}>
                  <span className={`xau-cond-icon ${chk.passed ? 'is-pass' : 'is-fail'}`}>
                    {chk.passed ? <CheckCircle2 size={14} /> : <XCircle size={14} />}
                  </span>
                  <div className="xau-cond-main">
                    <div className="xau-cond-title">
                      <span className="xau-cond-cat">{chk.category}</span>
                      <strong>{chk.name}</strong>
                      {chk.bias !== 'NEUTRAL' && (
                        <em className={chk.bias === 'LONG' ? 'is-rise' : 'is-fall'}>
                          {chk.bias === 'LONG' ? '多头' : '空头'}
                        </em>
                      )}
                    </div>
                    <p>{chk.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="xau-side-scroll">
              <div className="xau-regimes-grid">
                {regime_states.map((rg) => (
                  <div className="xau-reg-cell" key={rg.name}>
                    <span>{rg.name}</span>
                    <b className={rg.state === 'BULL' ? 'is-rise' : rg.state === 'BEAR' ? 'is-fall' : ''}>
                      {rg.state === 'BULL' ? '多头' : rg.state === 'BEAR' ? '空头' : '中性'}
                    </b>
                  </div>
                ))}
              </div>
              <table className="xau-mini-table">
                <thead>
                  <tr>
                    <th>周期</th>
                    <th>Q方向</th>
                    <th>DIF</th>
                    <th>已收盘</th>
                  </tr>
                </thead>
                <tbody>
                  {signal_matrix.map((row) => (
                    <tr key={row.tf} className={row.tf === timeframe ? 'is-active-row' : ''}>
                      <td><b>{row.tf}</b></td>
                      <td>
                        <span className={`xau-q-pill is-${row.q_state.toLowerCase()}`}>
                          {row.q_state === 'BUY' ? 'BUY 多' : row.q_state === 'SELL' ? 'SELL 空' : '--'}
                        </span>
                      </td>
                      <td className={row.macd_dif >= 0 ? 'is-rise' : 'is-fall'}>{fmtSigned(row.macd_dif, 2)}</td>
                      <td>{row.close.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </aside>
      </div>

      {/* 3. BOTTOM SUB-NAVIGATION PANEL: TRADES (CLICK TO LOCATE) / EQUITY & KPI / RULES */}
      <section className="terminal-panel xau-bottom-panel">
        <div className="xau-bottom-head">
          <div className="xau-subnav" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={bottomTab === 'trades'}
              className={bottomTab === 'trades' ? 'is-active' : ''}
              onClick={() => setBottomTab('trades')}
            >
              模拟成交记录 ({data.trades.length} 笔 · 点击行定位到 K 线)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={bottomTab === 'equity'}
              className={bottomTab === 'equity' ? 'is-active' : ''}
              onClick={() => setBottomTab('equity')}
            >
              纯点数与账户净值指标
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={bottomTab === 'rules'}
              className={bottomTab === 'rules' ? 'is-active' : ''}
              onClick={() => setBottomTab('rules')}
            >
              纯点数策略规则说明
            </button>
          </div>

          {bottomTab === 'trades' && (
            <div className="xau-filter-bar">
              <div className="xau-seg">
                <button type="button" className={sideFilter === 'ALL' ? 'is-active' : ''} onClick={() => setSideFilter('ALL')}>全部</button>
                <button type="button" className={sideFilter === 'LONG' ? 'is-active' : ''} onClick={() => setSideFilter('LONG')}>做多</button>
                <button type="button" className={sideFilter === 'SHORT' ? 'is-active' : ''} onClick={() => setSideFilter('SHORT')}>做空</button>
              </div>
              <div className="xau-seg">
                <button type="button" className={pnlFilter === 'ALL' ? 'is-active' : ''} onClick={() => setPnlFilter('ALL')}>全部点数</button>
                <button type="button" className={pnlFilter === 'WIN' ? 'is-active' : ''} onClick={() => setPnlFilter('WIN')}>正点数</button>
                <button type="button" className={pnlFilter === 'LOSS' ? 'is-active' : ''} onClick={() => setPnlFilter('LOSS')}>负点数</button>
              </div>
            </div>
          )}
        </div>

        {bottomTab === 'trades' && (
          filteredTrades.length > 0 ? (
            <div className="xau-ledger-wrap">
              <table className="xau-ledger">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>方向</th>
                    <th>手数</th>
                    <th>开仓时间 (北京时间 / UTC+2)</th>
                    <th>平仓时间 (北京时间 / UTC+2)</th>
                    <th>开仓价 → 平仓价</th>
                    <th>初始止损 / 最高浮盈 (点)</th>
                    <th>持仓</th>
                    <th>平仓原因</th>
                    <th>本单点数</th>
                    <th>账户盈亏</th>
                    <th>图上定位</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTrades.map((tr) => {
                    const selected = tr.trade_uid === focusedUid;
                    const rowTone = tr.points >= 0 ? 'is-rise' : 'is-fall';
                    return (
                      <tr
                        key={tr.trade_uid}
                        className={`xau-trade-row ${selected ? 'is-focused' : ''}`}
                        onClick={() => locateTrade(tr, true)}
                      >
                        <td className="is-muted">{tr.id}</td>
                        <td>
                          <span className={`xau-pill ${tr.side === 'LONG' ? 'is-rise' : 'is-short-blue'}`}>
                            {tr.side === 'LONG' ? '做多' : '做空'}
                          </span>
                        </td>
                        <td>{tr.lots.toFixed(2)}</td>
                        <td>
                          <div>{tr.entry_time_bj}</div>
                          <small>{tr.entry_time_utc2} UTC+2</small>
                        </td>
                        <td>
                          <div>{tr.exit_time_bj}</div>
                          <small>{tr.exit_time_utc2} UTC+2</small>
                        </td>
                        <td>
                          <b>{tr.entry_price.toFixed(2)}</b> → <b>{tr.exit_price.toFixed(2)}</b>
                        </td>
                        <td className="is-muted">
                          -{tr.initial_stop_points.toFixed(2)}点 / +{tr.mfe_points.toFixed(2)}点
                        </td>
                        <td>{tr.holding_min.toFixed(0)}m</td>
                        <td><span className="xau-tag">{tr.reason}</span></td>
                        <td className={`xau-pnl-cell ${rowTone}`}>
                          {fmtPts(tr.points, 2)}
                        </td>
                        <td className={`xau-pnl-cell ${rowTone}`}>
                          {fmtUsd(tr.pnl_usd, true)}
                        </td>
                        <td>
                          <button
                            type="button"
                            className={`xau-locate-btn ${selected ? 'is-active' : ''}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              locateTrade(tr, true);
                            }}
                          >
                            <Crosshair size={13} />
                            <span>{selected ? '已定位' : '定位'}</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="xau-empty-msg">当前区间或筛选条件下暂无已平仓记录。</div>
          )
        )}

        {bottomTab === 'equity' && (
          <div className="xau-equity-pane">
            <div className="xau-eq-summary">
              <div>
                <span>统计区间 ({meta.period_label})</span>
                <b>{meta.window_start_bj} → {meta.updated_at_bj} BJ ({metrics.trading_days} 个交易日)</b>
              </div>
              <div>
                <span>区间净点数 / 模拟账户净值 ({strategy.sizing_label})</span>
                <b className={pnlTone}>
                  {fmtPts(metrics.net_points, 2)} · 净值 ${metrics.equity.toFixed(2)} ({fmtUsd(metrics.net_pnl, true)} / {fmtSigned(metrics.ret_pct, 2, '%')})
                </b>
              </div>
            </div>

            <XauusdEquityChart points={data.equity_curve} datasetKey={datasetKey} />

            <div className="xau-metrics-grid">
              <div className="xau-metric-card">
                <span>区间累计净点数</span>
                <b className={pnlTone}>{fmtPts(metrics.net_points, 2)}</b>
              </div>
              <div className="xau-metric-card">
                <span>点数最大回撤 / 账户回撤</span>
                <b>{metrics.max_dd_points.toFixed(1)}点 / {metrics.max_dd_pct.toFixed(2)}%</b>
              </div>
              <div className="xau-metric-card">
                <span>区间胜率 / 笔数</span>
                <b>{metrics.win_rate_pct.toFixed(1)}% ({metrics.trades} 笔)</b>
              </div>
              <div className="xau-metric-card"><span>利润因子 (PF)</span><b>{metrics.profit_factor.toFixed(2)}</b></div>
              <div className="xau-metric-card">
                <span>单笔期望点数 / 金额</span>
                <b className={metrics.expectancy_points >= 0 ? 'is-rise' : 'is-fall'}>
                  {fmtPts(metrics.expectancy_points, 2)} ({fmtUsd(metrics.expectancy_usd, true)})
                </b>
              </div>
              <div className="xau-metric-card">
                <span>平均 / 中位持仓</span>
                <b>{metrics.avg_hold_min.toFixed(0)}m / {metrics.med_hold_min.toFixed(0)}m</b>
              </div>
              <div className="xau-metric-card">
                <span>区间夏普率</span>
                <b>{metrics.sharpe_reliable ? metrics.sharpe.toFixed(2) : `${metrics.sharpe.toFixed(2)} (样本<20天)`}</b>
              </div>
              <div className="xau-metric-card">
                <span>18个月全周期夏普</span>
                <b className="is-rise">{strategy.benchmark_18m.sharpe.toFixed(2)} ({strategy.benchmark_18m.win_months}月胜)</b>
              </div>
            </div>

            <div className="xau-bm-bar">
              <ShieldCheck size={15} />
              <span>
                18个月完整牛熊实测基准 (2025.06–2026.12)：累计净赚 <b className="is-rise">+{strategy.benchmark_18m.net_points.toFixed(1)} 点</b>（当前手数折合 <b className="is-rise">{fmtUsd(strategy.benchmark_18m.net_pnl, true)}</b>）· 最大回撤 <b>{strategy.benchmark_18m.max_dd_pct.toFixed(1)}%</b> · 点数夏普 <b>{strategy.benchmark_18m.sharpe.toFixed(2)}</b> · 胜率 <b>{strategy.benchmark_18m.win_rate.toFixed(1)}%</b> · 平均持仓 <b>{strategy.benchmark_18m.avg_hold_min.toFixed(0)}m</b>
              </span>
            </div>
          </div>
        )}

        {bottomTab === 'rules' && (
          <div className="xau-rules-pane">
            <h3>{strategy.name}（{strategy.mode_label} · {strategy.sizing_label}）</h3>
            <p className="xau-rules-lead">{strategy.summary}</p>
            <ul>
              {strategy.rules.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
            <div className="xau-rules-note">
              纯黄金点数与因果口径说明：1 点 = XAUUSD 报价波动 1.00（例如 3500.00 → 3495.00 为 5.00 点），所有初始止损（3.0×5mATR 限 6~18 点）与移动止盈回撤距离完全由黄金点数决定，切换 0.01 / 0.05 / 0.10 手不会改变任何一笔开平仓价格与点数，仅按手数换算账户美元盈亏；5m 及以上周期最右侧 K 线接入最新 1 分钟数据实时跳动，信号确认严格基于已收盘 K 线（零重绘），双边扣 0.50 点点差。
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
