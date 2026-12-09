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
  fetchXauusdSnapshot,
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
const REFRESH_MS = 15_000;

function fmtUsd(v: number, signed = false): string {
  if (!Number.isFinite(v)) return '--';
  const sign = signed && v > 0 ? '+' : v < 0 ? '-' : '';
  return `${sign}$${Math.abs(v).toFixed(2)}`;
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
  const [strategyId, setStrategyId] = useState<string>('H_BI_OPT');
  const [sizing, setSizing] = useState<XauusdSizing>('eq25');
  const [timeframe, setTimeframe] = useState<XauusdTimeframe>('15m');
  const [period, setPeriod] = useState<XauusdPeriod>('dec_live');
  const [markerMode, setMarkerMode] = useState<MarkerFilterMode>('all');
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [rightTab, setRightTab] = useState<'checks' | 'matrix'>('checks');
  const [bottomTab, setBottomTab] = useState<'trades' | 'equity' | 'rules'>('trades');
  const [sideFilter, setSideFilter] = useState<'ALL' | 'LONG' | 'SHORT'>('ALL');
  const [pnlFilter, setPnlFilter] = useState<'ALL' | 'WIN' | 'LOSS'>('ALL');

  // Selected trade for click-to-jump spotlight
  const [focusedUid, setFocusedUid] = useState<string | null>(null);
  const [focusTs, setFocusTs] = useState<number | null>(null);
  const [focusSeq, setFocusSeq] = useState<number>(0);

  const [data, setData] = useState<XauusdSnapshot | null>(null);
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
            strategy: strategyId,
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
    [strategyId, sizing, timeframe, period, focusTs],
  );

  useEffect(() => {
    void loadSnapshot(false);
    return () => {
      abortRef.current?.abort();
    };
  }, [loadSnapshot]);

  // Pause background 15s auto-refresh only when user is inspecting an old historical window via focusTs
  useEffect(() => {
    if (!autoRefresh || focusTs !== null) return;
    const timer = window.setInterval(() => {
      void loadSnapshot(true, null);
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [autoRefresh, focusTs, loadSnapshot]);

  // Clear focused trade when switching strategy or period
  const handleSelectStrategy = (id: string) => {
    setFocusedUid(null);
    setFocusTs(null);
    setStrategyId(id);
  };
  const handleSelectPeriod = (p: XauusdPeriod) => {
    setFocusedUid(null);
    setFocusTs(null);
    setPeriod(p);
  };

  const filteredTrades = useMemo(() => {
    if (!data) return [];
    return data.trades.filter((t) => {
      if (sideFilter !== 'ALL' && t.side !== sideFilter) return false;
      if (pnlFilter === 'WIN' && t.pnl_usd <= 0) return false;
      if (pnlFilter === 'LOSS' && t.pnl_usd >= 0) return false;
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

      // Check if trade falls outside currently loaded candles (e.g. older 1m trade)
      if (data && data.candles.length > 0) {
        const cMin = data.candles[0].time;
        const cMax = data.candles[data.candles.length - 1].time + 3600;
        if (trade.entry_ts < cMin || trade.exit_ts > cMax) {
          setFocusTs(trade.entry_ts);
        } else if (focusTs !== null) {
          // Already covered
        }
      }
      if (scrollToChart && chartSectionRef.current) {
        chartSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    },
    [data, focusTs, markerMode],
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
          正在加载 XAUUSD 实时行情与多周期策略…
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

  const { meta, quote, strategy, strategy_cards, signal_matrix, regime_states, condition_checks, live_execution, metrics } = data;
  const pos = live_execution.position;
  const risk = live_execution.risk_state;
  // Alpha Desk convention: rise/profit = is-rise (RED), fall/loss = is-fall (GREEN)
  const chgTone = quote.change_24h_usd >= 0 ? 'is-rise' : 'is-fall';
  const pnlTone = metrics.net_pnl >= 0 ? 'is-rise' : 'is-fall';
  const datasetKey = `${strategyId}:${sizing}:${timeframe}:${period}:${focusTs ?? 'live'}`;
  const passCount = condition_checks.filter((c) => c.passed).length;

  return (
    <main className="xau-desk" data-testid="xauusd-workspace">
      {/* 1. COMPACT NATIVE QUOTE & STRATEGY HEADER */}
      <section className="terminal-panel xau-top-card">
        <div className="xau-quote-row">
          <div className="xau-quote-main">
            <div className="xau-title-line">
              <strong>现货黄金</strong>
              <span className="xau-code">XAUUSD</span>
              <span className={`xau-live-badge ${meta.is_live_fresh ? 'is-online' : 'is-delayed'}`}>
                <i /> {meta.is_live_fresh ? '实时行情' : '行情延迟'} · {meta.updated_at_bj.slice(5)} ({fmtAge(meta.latest_bar_age_seconds)})
              </span>
            </div>
            <div className="xau-price-line">
              <span className={`xau-big-price ${chgTone}`}>{quote.mid.toFixed(2)}</span>
              <span className={`xau-delta-tag ${chgTone}`}>
                {fmtSigned(quote.change_24h_usd, 2)} ({fmtSigned(quote.change_24h_pct, 2, '%')})
              </span>
              <div className="xau-kv-strip">
                <span>卖价 Bid <b>{quote.bid.toFixed(2)}</b></span>
                <span>买价 Ask <b>{quote.ask.toFixed(2)}</b></span>
                <span>点差 <b>{quote.spread.toFixed(2)}</b></span>
                <span>24H <b>{quote.low_24h.toFixed(1)}–{quote.high_24h.toFixed(1)}</b></span>
                <span>5m ATR <b>${quote.m5_atr.toFixed(2)}</b></span>
                <span>15m ADX <b>{quote.m15_adx.toFixed(1)}</b></span>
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

            <div className="xau-seg" role="group" aria-label="仓位模式">
              <button type="button" className={sizing === 'eq25' ? 'is-active' : ''} onClick={() => setSizing('eq25')}>
                等风险 ≤$25
              </button>
              <button type="button" className={sizing === 'fixed05' ? 'is-active' : ''} onClick={() => setSizing('fixed05')}>
                固定 0.05 手
              </button>
            </div>

            <button
              type="button"
              className={`xau-btn ${autoRefresh && focusTs === null ? 'is-active' : ''}`}
              onClick={() => setAutoRefresh((v) => !v)}
              title="15 秒自动同步最新 1 分钟行情并刷新当前形成中 K 线"
            >
              {autoRefresh && focusTs === null ? <Pause size={13} /> : <Play size={13} />}
              <span>{focusTs !== null ? '定位暂停刷新' : autoRefresh ? '15s 自动' : '已暂停'}</span>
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

        {/* 4 COMPACT STRATEGY TABS */}
        <div className="xau-strat-strip" role="tablist" aria-label="策略选择">
          {strategy_cards.map((card) => {
            const active = card.id === strategyId;
            const sideLabel =
              card.current_side === 'LONG' ? '持多' :
              card.current_side === 'SHORT' ? '持空' :
              card.current_side === 'PORTFOLIO' ? '子仓持仓' : '空仓';
            return (
              <button
                type="button"
                role="tab"
                aria-selected={active}
                key={card.id}
                className={`xau-strat-tab ${active ? 'is-active' : ''}`}
                onClick={() => handleSelectStrategy(card.id)}
              >
                <div className="xau-st-row1">
                  <strong>{card.short_name}</strong>
                  <span className="xau-st-badge">{card.badge}</span>
                  <span className={`xau-st-pos is-${card.current_side.toLowerCase()}`}>{sideLabel}</span>
                </div>
                <div className="xau-st-row2">
                  <span>
                    区间盈亏 <b className={card.window_pnl >= 0 ? 'is-rise' : 'is-fall'}>{fmtUsd(card.window_pnl, true)}</b>
                  </span>
                  <span>{card.window_trades} 笔 · 18M夏普 {card.sharpe_18m.toFixed(2)}</span>
                </div>
              </button>
            );
          })}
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
        {/* LEFT: K-LINE CHART WITH PROMINENT TRADE LOCATOR */}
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

          {/* FOCUSED TRADE SPOTLIGHT BANNER */}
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
                <span>持仓 {focusedTrade.holding_min.toFixed(0)}m · {focusedTrade.reason}</span>
                <b className={focusedTrade.pnl_usd >= 0 ? 'is-rise' : 'is-fall'}>
                  盈亏 {fmtUsd(focusedTrade.pnl_usd, true)}
                </b>
              </div>
              <button type="button" className="xau-spotlight-close" onClick={clearFocus} aria-label="取消定位">
                <X size={14} />
              </button>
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
              <span><i className="lg-line is-stop" />动态止损 / 锁盈线</span>
            </div>
            <span className="xau-foot-hint">提示：点击下方任意成交记录或图上标记，可直接缩放定位到该笔开平仓 K 线</span>
          </div>
        </section>

        {/* RIGHT: COMPACT SNAPSHOT & SIGNAL SIDEBAR */}
        <aside className="terminal-panel xau-side-panel">
          <div className="xau-side-section">
            <div className="xau-side-head">
              <h3><Activity size={15} /> 实时模拟执行</h3>
              <span className="xau-side-chip">
                净值 <b className={pnlTone}>${metrics.equity.toFixed(2)}</b>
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
                  <strong className={pos.floating_pnl_usd >= 0 ? 'is-rise' : 'is-fall'}>
                    {fmtUsd(pos.floating_pnl_usd, true)}
                  </strong>
                </div>
                <div className="xau-kv-grid">
                  <div><span>开仓成交价</span><b>{pos.entry_price.toFixed(2)}</b></div>
                  <div><span>当前平仓价</span><b>{pos.current_exit_quote.toFixed(2)}</b></div>
                  <div><span>初始止损价</span><b>{pos.initial_stop_price.toFixed(2)}</b></div>
                  <div>
                    <span>{pos.trail_active ? '动态锁盈线' : '有效止损线'}</span>
                    <b className={pos.trail_active ? 'is-rise' : ''}>{pos.current_stop_price.toFixed(2)}</b>
                  </div>
                  <div><span>最大浮盈距离</span><b>+${pos.mfe_usd.toFixed(2)}</b></div>
                  <div><span>持仓时长</span><b>{pos.holding_minutes.toFixed(0)} 分钟</b></div>
                </div>
              </div>
            ) : strategy.id === 'PORT_ALL_4WAY' ? (
              <div className="xau-sub-grid">
                {live_execution.sub_positions.map((sp) => (
                  <div className="xau-sub-item" key={sp.id}>
                    <div className="xau-sub-line1">
                      <strong>{sp.name}</strong>
                      <span className="xau-sub-weight">{sp.weight_pct}%</span>
                      <b className={sp.window_pnl_usd >= 0 ? 'is-rise' : 'is-fall'}>
                        {fmtUsd(sp.window_pnl_usd, true)}
                      </b>
                    </div>
                    <div className="xau-sub-line2">
                      {sp.position
                        ? `持${sp.position.side === 'LONG' ? '多' : '空'} ${sp.position.lots}手 @${sp.position.entry_price.toFixed(1)} · 保护 ${sp.position.current_stop_price.toFixed(1)}`
                        : `空仓待机 · ${sp.window_trades}笔 (胜率 ${sp.window_win_rate.toFixed(0)}%)`}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            <div className="xau-risk-row">
              <div><span>下笔ATR止损</span><b>${risk.planned_next_sl_usd.toFixed(2)}</b></div>
              <div><span>下笔计划手数</span><b>{risk.planned_next_lots.toFixed(2)}手</b></div>
              <div><span>今日连亏/冷却</span><b>{risk.day_consec_losses}/{risk.breaker_limit ?? '∞'} · {risk.cooldown_remaining_min.toFixed(0)}m</b></div>
            </div>
          </div>

          {/* RIGHT SUB-TABS: CONDITION CHECKS vs 6-TF MATRIX */}
          <div className="xau-side-tabs">
            <button
              type="button"
              className={rightTab === 'checks' ? 'is-active' : ''}
              onClick={() => setRightTab('checks')}
            >
              条件判断 ({passCount}/{condition_checks.length})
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
              账户净值与统计指标
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={bottomTab === 'rules'}
              className={bottomTab === 'rules' ? 'is-active' : ''}
              onClick={() => setBottomTab('rules')}
            >
              策略规则说明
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
                <button type="button" className={pnlFilter === 'ALL' ? 'is-active' : ''} onClick={() => setPnlFilter('ALL')}>全部盈亏</button>
                <button type="button" className={pnlFilter === 'WIN' ? 'is-active' : ''} onClick={() => setPnlFilter('WIN')}>盈利</button>
                <button type="button" className={pnlFilter === 'LOSS' ? 'is-active' : ''} onClick={() => setPnlFilter('LOSS')}>亏损</button>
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
                    {strategy.id === 'PORT_ALL_4WAY' && <th>子策略</th>}
                    <th>方向</th>
                    <th>手数</th>
                    <th>开仓时间 (北京时间 / UTC+2)</th>
                    <th>平仓时间 (北京时间 / UTC+2)</th>
                    <th>开仓价 → 平仓价</th>
                    <th>初始止损 / 最大浮盈</th>
                    <th>持仓</th>
                    <th>平仓原因</th>
                    <th>盈亏</th>
                    <th>图上定位</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTrades.map((tr) => {
                    const selected = tr.trade_uid === focusedUid;
                    return (
                      <tr
                        key={tr.trade_uid}
                        className={`xau-trade-row ${selected ? 'is-focused' : ''}`}
                        onClick={() => locateTrade(tr, true)}
                      >
                        <td className="is-muted">{tr.id}</td>
                        {strategy.id === 'PORT_ALL_4WAY' && <td><span className="xau-tag">{tr.sub_strategy}</span></td>}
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
                          -${tr.initial_stop_usd.toFixed(2)} / +${tr.mfe_usd.toFixed(2)}
                        </td>
                        <td>{tr.holding_min.toFixed(0)}m</td>
                        <td><span className="xau-tag">{tr.reason}</span></td>
                        <td className={`xau-pnl-cell ${tr.pnl_usd >= 0 ? 'is-rise' : 'is-fall'}`}>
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
                <span>当前模拟净值</span>
                <b className={pnlTone}>${metrics.equity.toFixed(2)} ({fmtUsd(metrics.net_pnl, true)} / {fmtSigned(metrics.ret_pct, 2, '%')})</b>
              </div>
            </div>

            <XauusdEquityChart points={data.equity_curve} datasetKey={datasetKey} />

            <div className="xau-metrics-grid">
              <div className="xau-metric-card"><span>区间最大回撤</span><b>{metrics.max_dd_pct.toFixed(2)}%</b></div>
              <div className="xau-metric-card">
                <span>区间胜率 / 笔数</span>
                <b>{metrics.win_rate_pct.toFixed(1)}% ({metrics.trades} 笔)</b>
              </div>
              <div className="xau-metric-card"><span>利润因子 (PF)</span><b>{metrics.profit_factor.toFixed(2)}</b></div>
              <div className="xau-metric-card">
                <span>单笔期望收益</span>
                <b className={metrics.expectancy_usd >= 0 ? 'is-rise' : 'is-fall'}>{fmtUsd(metrics.expectancy_usd, true)}</b>
              </div>
              <div className="xau-metric-card">
                <span>平均 / 中位持仓</span>
                <b>{metrics.avg_hold_min.toFixed(0)}m / {metrics.med_hold_min.toFixed(0)}m</b>
              </div>
              <div className="xau-metric-card"><span>最大连续亏损</span><b>{metrics.max_consec_losses} 笔</b></div>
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
                18个月完整牛熊基准 (2025.06–2026.12)：净收益 <b className="is-rise">{fmtUsd(strategy.benchmark_18m.net_pnl, true)}</b> · 最大回撤 <b>{strategy.benchmark_18m.max_dd_pct.toFixed(1)}%</b> · 年化夏普 <b>{strategy.benchmark_18m.sharpe.toFixed(2)}</b> · 索提诺 <b>{strategy.benchmark_18m.sortino.toFixed(2)}</b> · 胜率 <b>{strategy.benchmark_18m.win_rate.toFixed(1)}%</b> · 平均持仓 <b>{strategy.benchmark_18m.avg_hold_min.toFixed(0)}m</b>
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
              实时与因果口径说明：策略信号严格按已收盘 K 线确认（不产生盘中闪烁重绘）；5m 及以上周期图表的最右侧 K 线已接入最新 1 分钟数据实时跳动展示；模拟盘按 0.50 美元/盎司点差（Bid = Mid - 0.25，Ask = Mid + 0.25）及分钟内触价执行保护单。
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
