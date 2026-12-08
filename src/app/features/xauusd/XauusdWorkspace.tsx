import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Coins,
  Layers,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import {
  fetchXauusdSnapshot,
  type XauusdSizing,
  type XauusdSnapshot,
  type XauusdTimeframe,
} from './xauusd-api';
import { XauusdEquityChart, XauusdKlineChart } from './XauusdCharts';

const TIMEFRAMES: XauusdTimeframe[] = ['1m', '5m', '15m', '30m', '1h', '4h'];
const WINDOW_OPTIONS = [
  { days: 7, label: '近 7 天' },
  { days: 14, label: '近 14 天' },
  { days: 30, label: '近 30 天' },
  { days: 60, label: '近 60 天' },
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
  if (seconds < 60) return `${seconds} 秒前`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟前`;
  return `${(seconds / 3600).toFixed(1)} 小时前`;
}

export function XauusdWorkspace() {
  const [strategyId, setStrategyId] = useState<string>('H_BI_OPT');
  const [sizing, setSizing] = useState<XauusdSizing>('eq25');
  const [timeframe, setTimeframe] = useState<XauusdTimeframe>('15m');
  const [windowDays, setWindowDays] = useState<number>(14);
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [showMarkers, setShowMarkers] = useState<boolean>(true);
  const [ledgerTab, setLedgerTab] = useState<'trades' | 'rules'>('trades');
  const [sideFilter, setSideFilter] = useState<'ALL' | 'LONG' | 'SHORT'>('ALL');
  const [pnlFilter, setPnlFilter] = useState<'ALL' | 'WIN' | 'LOSS'>('ALL');

  const [data, setData] = useState<XauusdSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadSnapshot = useCallback(
    async (silent = false) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading((prev) => prev || !data);
        setRefreshing(true);
      }
      try {
        const snap = await fetchXauusdSnapshot(
          { strategy: strategyId, sizing, timeframe, bars: 260, window_days: windowDays },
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
    [strategyId, sizing, timeframe, windowDays],
  );

  useEffect(() => {
    void loadSnapshot(false);
    return () => {
      abortRef.current?.abort();
    };
  }, [loadSnapshot]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      void loadSnapshot(true);
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [autoRefresh, loadSnapshot]);

  const filteredTrades = useMemo(() => {
    if (!data) return [];
    return data.trades.filter((t) => {
      if (sideFilter !== 'ALL' && t.side !== sideFilter) return false;
      if (pnlFilter === 'WIN' && t.pnl_usd <= 0) return false;
      if (pnlFilter === 'LOSS' && t.pnl_usd >= 0) return false;
      return true;
    });
  }, [data, sideFilter, pnlFilter]);

  if (loading && !data) {
    return (
      <main className="xau-workspace">
        <div className="xau-empty-panel" role="status">
          <span className="loading-pulse" />
          正在接入 XAUUSD 实时行情并计算多周期策略状态…
        </div>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="xau-workspace">
        <div className="xau-empty-panel is-error" role="status">
          <AlertTriangle size={20} />
          <span>{error || '暂无法获取 XAUUSD 实时策略数据'}</span>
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
  const chgTone = quote.change_24h_usd >= 0 ? 'is-up' : 'is-down';
  const pnlTone = metrics.net_pnl >= 0 ? 'is-up' : 'is-down';
  const datasetKey = `${strategyId}:${sizing}:${timeframe}:${windowDays}`;

  return (
    <main className="xau-workspace" data-testid="xauusd-workspace">
      {/* 1. LIVE GOLD TICKER & GLOBAL CONTROL BAR */}
      <section className="xau-hero-bar">
        <div className="xau-ticker-block">
          <div className="xau-symbol-badge">
            <span className="xau-coin-icon"><Coins size={18} /></span>
            <div>
              <div className="xau-symbol-title">
                <strong>XAU / USD</strong>
                <span className="xau-mode-chip">现货黄金 · 实时模拟执行</span>
              </div>
              <div className="xau-freshness">
                <span className={`xau-live-dot ${meta.is_live_fresh ? 'is-live' : 'is-stale'}`} />
                <span>更新 {meta.updated_at_bj} BJ ({meta.updated_at_utc2} UTC+2) · {fmtAge(meta.latest_bar_age_seconds)}</span>
              </div>
            </div>
          </div>

          <div className="xau-price-cluster">
            <div className="xau-mid-price">
              <span className="xau-price-label">最新中间价 (Mid)</span>
              <strong className={chgTone}>{quote.mid.toFixed(2)}</strong>
              <em className={`xau-chg-pill ${chgTone}`}>
                {fmtSigned(quote.change_24h_usd, 2)} ({fmtSigned(quote.change_24h_pct, 2, '%')})
              </em>
            </div>

            <div className="xau-bidask-grid">
              <div className="xau-quote-cell">
                <span>卖价 Bid</span>
                <b>{quote.bid.toFixed(2)}</b>
              </div>
              <div className="xau-quote-cell">
                <span>买价 Ask</span>
                <b>{quote.ask.toFixed(2)}</b>
              </div>
              <div className="xau-quote-cell">
                <span>点差 Spread</span>
                <b>{quote.spread.toFixed(2)}</b>
              </div>
              <div className="xau-quote-cell">
                <span>24H 区间</span>
                <b>{quote.low_24h.toFixed(1)} – {quote.high_24h.toFixed(1)}</b>
              </div>
              <div className="xau-quote-cell">
                <span>M5 ATR14 / M15 ADX</span>
                <b>${quote.m5_atr.toFixed(2)} / {quote.m15_adx.toFixed(1)}</b>
              </div>
            </div>
          </div>
        </div>

        <div className="xau-controls-bar">
          <div className="xau-control-group">
            <span className="xau-control-label">仓位风控</span>
            <div className="xau-segmented" role="group" aria-label="仓位模式">
              <button
                type="button"
                className={sizing === 'eq25' ? 'is-active' : ''}
                onClick={() => setSizing('eq25')}
              >
                等风险 ≤$25
              </button>
              <button
                type="button"
                className={sizing === 'fixed05' ? 'is-active' : ''}
                onClick={() => setSizing('fixed05')}
              >
                固定 0.05 手
              </button>
            </div>
          </div>

          <div className="xau-control-group">
            <span className="xau-control-label">模拟追踪窗口</span>
            <div className="xau-segmented" role="group" aria-label="追踪窗口">
              {WINDOW_OPTIONS.map((opt) => (
                <button
                  type="button"
                  key={opt.days}
                  className={windowDays === opt.days ? 'is-active' : ''}
                  onClick={() => setWindowDays(opt.days)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="xau-control-actions">
            <button
              type="button"
              className={`xau-icon-btn ${autoRefresh ? 'is-on' : ''}`}
              onClick={() => setAutoRefresh((v) => !v)}
              title={autoRefresh ? '已开启 15 秒自动刷新' : '已暂停自动刷新'}
            >
              {autoRefresh ? <Pause size={14} /> : <Play size={14} />}
              <span>{autoRefresh ? '15s 自动' : '已暂停'}</span>
            </button>
            <button
              type="button"
              className="xau-icon-btn"
              onClick={() => void loadSnapshot(true)}
              disabled={refreshing}
              title="立即刷新最新行情与策略状态"
            >
              <RefreshCw size={14} className={refreshing ? 'xau-spin' : ''} />
              <span>刷新</span>
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div className="xau-inline-alert" role="status">
          <AlertTriangle size={15} />
          <span>最近一次刷新异常：{error}（当前保留上一次成功快照）</span>
        </div>
      )}

      {/* 2. STRATEGY SWITCHER RIBBON (4 VERIFIED STRATEGIES) */}
      <section className="xau-strategy-ribbon" aria-label="内置策略切换">
        {strategy_cards.map((card) => {
          const active = card.id === strategyId;
          const sideText =
            card.current_side === 'LONG'
              ? '持多中'
              : card.current_side === 'SHORT'
                ? '持空中'
                : card.current_side === 'PORTFOLIO'
                  ? '组合持仓'
                  : '空仓监控';
          return (
            <button
              type="button"
              key={card.id}
              className={`xau-strategy-card ${active ? 'is-selected' : ''}`}
              onClick={() => setStrategyId(card.id)}
            >
              <div className="xau-sc-top">
                <span className="xau-sc-badge">{card.badge}</span>
                <span className={`xau-sc-status is-${card.current_side.toLowerCase()}`}>
                  {sideText}
                </span>
              </div>
              <div className="xau-sc-name">{card.short_name}</div>
              <div className="xau-sc-bottom">
                <span className={card.window_pnl >= 0 ? 'is-up' : 'is-down'}>
                  窗口 {fmtUsd(card.window_pnl, true)}
                </span>
                <span className="xau-sc-meta">
                  {card.window_trades}笔 · 18M夏普 <b>{card.sharpe_18m.toFixed(2)}</b>
                </span>
              </div>
            </button>
          );
        })}
      </section>

      {/* 3. MAIN SPLIT DESK */}
      <div className="xau-main-grid">
        {/* LEFT COLUMN: K-LINE CHART + EQUITY CURVE + METRICS */}
        <div className="xau-left-col">
          {/* K-LINE CHART PANEL */}
          <section className="xau-panel">
            <div className="xau-panel-head">
              <div>
                <h2 className="xau-panel-title">
                  XAUUSD 实时 K 线与策略执行标记
                  <span className="xau-sub-tag">{strategy.name}</span>
                </h2>
                <p className="xau-panel-desc">{strategy.summary}</p>
              </div>
              <div className="xau-control-actions">
                <button
                  type="button"
                  className={`xau-icon-btn ${showMarkers ? 'is-on' : ''}`}
                  onClick={() => setShowMarkers((v) => !v)}
                >
                  <span>{showMarkers ? '标记: 开' : '标记: 关'}</span>
                </button>
                <div className="xau-segmented" role="group" aria-label="K线周期">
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
              </div>
            </div>

            <XauusdKlineChart
              candles={data.candles}
              markers={data.markers}
              position={pos}
              datasetKey={datasetKey}
              showMarkers={showMarkers}
            />

            <div className="xau-chart-legend">
              <span><i className="dot is-long" />开多 / 多头</span>
              <span><i className="dot is-short" />开空 / 空头</span>
              <span><i className="line is-entry" />实时开仓价</span>
              <span><i className="line is-stop" />ATR 止损 / 动态锁盈保护线</span>
              <span><i className="line is-target" />固定止盈目标</span>
              <span className="xau-legend-right">数据口径：{meta.data_source} · 计算耗时 {meta.compute_ms}ms</span>
            </div>
          </section>

          {/* EQUITY CURVE + LIVE & 18M BENCHMARK METRICS */}
          <section className="xau-panel">
            <div className="xau-panel-head">
              <div>
                <h2 className="xau-panel-title">
                  模拟账户净值曲线 ({meta.window_days} 天窗口)
                </h2>
                <p className="xau-panel-desc">
                  起算区间：{meta.window_start_bj} BJ → {meta.updated_at_bj} BJ · 初始资金 $1,000 · {strategy.sizing_label}
                </p>
              </div>
              <div className="xau-equity-headline">
                <span className="xau-eq-label">当前模拟净值</span>
                <strong className={pnlTone}>${metrics.equity.toFixed(2)}</strong>
                <em className={pnlTone}>
                  {fmtUsd(metrics.net_pnl, true)} ({fmtSigned(metrics.ret_pct, 2, '%')})
                </em>
              </div>
            </div>

            <XauusdEquityChart points={data.equity_curve} datasetKey={datasetKey} />

            <div className="xau-kpi-grid">
              <div className="xau-kpi">
                <span>窗口最大回撤</span>
                <b>{metrics.max_dd_pct.toFixed(2)}%</b>
              </div>
              <div className="xau-kpi">
                <span>年化夏普率</span>
                <b className={metrics.sharpe >= 1 ? 'is-up' : ''}>{metrics.sharpe.toFixed(2)}</b>
              </div>
              <div className="xau-kpi">
                <span>索提诺比率</span>
                <b>{metrics.sortino.toFixed(2)}</b>
              </div>
              <div className="xau-kpi">
                <span>已平仓 / 胜率</span>
                <b>{metrics.trades}笔 · {metrics.win_rate_pct.toFixed(1)}%</b>
              </div>
              <div className="xau-kpi">
                <span>利润因子 (PF)</span>
                <b>{metrics.profit_factor.toFixed(2)}</b>
              </div>
              <div className="xau-kpi">
                <span>单笔期望收益</span>
                <b className={metrics.expectancy_usd >= 0 ? 'is-up' : 'is-down'}>{fmtUsd(metrics.expectancy_usd, true)}</b>
              </div>
              <div className="xau-kpi">
                <span>平均 / 中位持仓</span>
                <b>{metrics.avg_hold_min.toFixed(0)}m / {metrics.med_hold_min.toFixed(0)}m</b>
              </div>
              <div className="xau-kpi">
                <span>最大连续亏损</span>
                <b>{metrics.max_consec_losses} 笔</b>
              </div>
            </div>

            <div className="xau-benchmark-strip">
              <span className="xau-bm-title"><ShieldCheck size={14} /> 18个月牛熊全周期验证基准 (2025.06–2026.12)</span>
              <div className="xau-bm-items">
                <span>净收益 <b>{fmtUsd(strategy.benchmark_18m.net_pnl, true)}</b></span>
                <span>最大回撤 <b>{strategy.benchmark_18m.max_dd_pct.toFixed(1)}%</b></span>
                <span>夏普 <b>{strategy.benchmark_18m.sharpe.toFixed(2)}</b></span>
                <span>索提诺 <b>{strategy.benchmark_18m.sortino.toFixed(2)}</b></span>
                <span>胜率 <b>{strategy.benchmark_18m.win_rate.toFixed(1)}%</b></span>
                <span>平均持仓 <b>{strategy.benchmark_18m.avg_hold_min.toFixed(0)}m</b></span>
                <span>盈利月数 <b>{strategy.benchmark_18m.win_months}</b></span>
              </div>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN: LIVE EXECUTION + CONDITION GATES + 6-TF SIGNAL MATRIX */}
        <div className="xau-right-col">
          {/* LIVE PAPER EXECUTION CARD */}
          <section className="xau-panel">
            <div className="xau-panel-head is-compact">
              <h2 className="xau-panel-title"><Activity size={16} /> 实时模拟执行状态</h2>
              <span className={`xau-exec-pill is-${live_execution.status.toLowerCase()}`}>
                {live_execution.status.startsWith('HOLDING') ? '持仓保护中' : live_execution.status === 'PORTFOLIO_ACTIVE' ? '组合运行' : '实时监控'}
              </span>
            </div>

            <div className={`xau-status-banner is-${live_execution.status.toLowerCase()}`}>
              <strong>{live_execution.status_label}</strong>
            </div>

            {pos ? (
              <div className="xau-pos-box">
                <div className="xau-pos-head">
                  <span className={`xau-side-tag is-${pos.side.toLowerCase()}`}>
                    {pos.side === 'LONG' ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                    {pos.side === 'LONG' ? '做多 LONG' : '做空 SHORT'} · {pos.lots.toFixed(2)} 手 ({pos.qty_oz}oz)
                  </span>
                  <strong className={`xau-pos-pnl ${pos.floating_pnl_usd >= 0 ? 'is-up' : 'is-down'}`}>
                    {fmtUsd(pos.floating_pnl_usd, true)}
                  </strong>
                </div>
                <div className="xau-pos-grid">
                  <div><span>开仓成交价</span><b>{pos.entry_price.toFixed(2)}</b></div>
                  <div><span>当前平仓报价</span><b>{pos.current_exit_quote.toFixed(2)}</b></div>
                  <div><span>初始 ATR 止损</span><b>{pos.initial_stop_price.toFixed(2)}</b></div>
                  <div>
                    <span>{pos.trail_active ? '动态锁盈保护价' : '当前有效止损价'}</span>
                    <b className={pos.trail_active ? 'is-up' : 'is-warn'}>{pos.current_stop_price.toFixed(2)}</b>
                  </div>
                  <div><span>最大有利移动</span><b>+${pos.mfe_usd.toFixed(2)}/oz</b></div>
                  <div><span>已持仓时长</span><b>{pos.holding_minutes.toFixed(0)} 分钟</b></div>
                </div>
                <div className="xau-pos-foot">
                  <span>开仓时间：{pos.entry_time_bj} BJ ({pos.entry_time_utc2} UTC+2)</span>
                  {pos.target_price !== null && <span>硬止盈价：{pos.target_price.toFixed(2)}</span>}
                </div>
              </div>
            ) : strategy.id === 'PORT_ALL_4WAY' ? (
              <div className="xau-sub-list">
                {live_execution.sub_positions.map((sp) => (
                  <div className="xau-sub-row" key={sp.id}>
                    <div className="xau-sub-top">
                      <strong>{sp.name}</strong>
                      <span className="xau-sub-w">{sp.weight_pct}%</span>
                      <span className={sp.window_pnl_usd >= 0 ? 'is-up' : 'is-down'}>
                        {fmtUsd(sp.window_pnl_usd, true)}
                      </span>
                    </div>
                    <div className="xau-sub-detail">
                      {sp.position ? (
                        <span className={sp.position.side === 'LONG' ? 'is-up' : 'is-down'}>
                          持{sp.position.side === 'LONG' ? '多' : '空'} {sp.position.lots}手 @ {sp.position.entry_price.toFixed(2)} → 保护 {sp.position.current_stop_price.toFixed(2)} ({fmtUsd(sp.position.floating_pnl_usd, true)})
                        </span>
                      ) : (
                        <span>
                          空仓等待信号 · {sp.window_trades}笔 (胜率 {sp.window_win_rate.toFixed(0)}%)
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="xau-flat-note">
                当前模拟账户空仓。系统每分钟依据最新已收盘 K 线自动评估共振与过滤门控，满足条件后即刻按 Ask/Bid 报价模拟建仓并挂出动态止损。
              </div>
            )}

            <div className="xau-risk-footer">
              <div>
                <span>下笔计划 ATR 止损</span>
                <b>${risk.planned_next_sl_usd.toFixed(2)}/oz</b>
              </div>
              <div>
                <span>下笔动态手数</span>
                <b>{risk.planned_next_lots.toFixed(2)} 手</b>
              </div>
              <div>
                <span>今日连亏 / 冷却</span>
                <b>
                  {risk.day_consec_losses}/{risk.breaker_limit ?? '∞'} · {risk.cooldown_remaining_min.toFixed(0)}m
                </b>
              </div>
            </div>
          </section>

          {/* LIVE CONDITION GATE CHECKLIST */}
          <section className="xau-panel">
            <div className="xau-panel-head is-compact">
              <h2 className="xau-panel-title"><Layers size={16} /> 实时条件逐项判断</h2>
              <span className="xau-muted-hint">
                {condition_checks.filter((c) => c.passed).length} / {condition_checks.length} 项通过
              </span>
            </div>
            <div className="xau-check-list">
              {condition_checks.map((chk, idx) => (
                <div className={`xau-check-item ${chk.passed ? 'is-pass' : 'is-fail'}`} key={`${chk.name}-${idx}`}>
                  <div className="xau-check-icon">
                    {chk.passed ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
                  </div>
                  <div className="xau-check-body">
                    <div className="xau-check-top">
                      <span className="xau-cat-tag">{chk.category}</span>
                      <strong>{chk.name}</strong>
                      {chk.bias !== 'NEUTRAL' && (
                        <em className={`xau-bias-tag is-${chk.bias.toLowerCase()}`}>
                          {chk.bias === 'LONG' ? '偏多' : '偏空'}
                        </em>
                      )}
                    </div>
                    <p>{chk.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 6-TIMEFRAME SIGNAL MATRIX & REGIME PILLS */}
          <section className="xau-panel">
            <div className="xau-panel-head is-compact">
              <h2 className="xau-panel-title"><Clock size={16} /> 多周期 Q-Trend & MACD 信号矩阵</h2>
            </div>

            <div className="xau-regime-pills">
              {regime_states.map((rg) => (
                <div className={`xau-regime-chip is-${rg.state.toLowerCase()}`} key={rg.name}>
                  <span>{rg.name}</span>
                  <b>{rg.state === 'BULL' ? '多头' : rg.state === 'BEAR' ? '空头' : '中性'}</b>
                </div>
              ))}
            </div>

            <div className="xau-matrix-wrap">
              <table className="xau-matrix-table">
                <thead>
                  <tr>
                    <th>周期</th>
                    <th>Q-Trend</th>
                    <th>MACD DIF</th>
                    <th>收盘价</th>
                    <th>最近翻转 (BJ)</th>
                  </tr>
                </thead>
                <tbody>
                  {signal_matrix.map((row) => (
                    <tr key={row.tf} className={row.tf === timeframe ? 'is-current-tf' : ''}>
                      <td><b>{row.tf}</b></td>
                      <td>
                        <span className={`xau-q-pill is-${row.q_state.toLowerCase()}`}>
                          {row.q_state === 'BUY' ? 'BUY 多' : row.q_state === 'SELL' ? 'SELL 空' : '--'}
                        </span>
                      </td>
                      <td className={row.macd_dif >= 0 ? 'is-up' : 'is-down'}>
                        {fmtSigned(row.macd_dif, 3)}
                      </td>
                      <td>{row.close.toFixed(2)}</td>
                      <td className="xau-td-muted">
                        {row.last_signal} · {row.last_signal_bj.slice(5)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>

      {/* 4. BOTTOM FULL-WIDTH: SIMULATED TRADE LEDGER & STRATEGY RULES */}
      <section className="xau-panel xau-ledger-panel">
        <div className="xau-panel-head">
          <div className="xau-tabs">
            <button
              type="button"
              className={ledgerTab === 'trades' ? 'is-active' : ''}
              onClick={() => setLedgerTab('trades')}
            >
              模拟执行逐笔流水 ({data.trades.length})
            </button>
            <button
              type="button"
              className={ledgerTab === 'rules' ? 'is-active' : ''}
              onClick={() => setLedgerTab('rules')}
            >
              当前策略完整规则与风控口径
            </button>
          </div>

          {ledgerTab === 'trades' && (
            <div className="xau-ledger-filters">
              <div className="xau-segmented">
                <button type="button" className={sideFilter === 'ALL' ? 'is-active' : ''} onClick={() => setSideFilter('ALL')}>全部方向</button>
                <button type="button" className={sideFilter === 'LONG' ? 'is-active' : ''} onClick={() => setSideFilter('LONG')}>只看做多</button>
                <button type="button" className={sideFilter === 'SHORT' ? 'is-active' : ''} onClick={() => setSideFilter('SHORT')}>只看做空</button>
              </div>
              <div className="xau-segmented">
                <button type="button" className={pnlFilter === 'ALL' ? 'is-active' : ''} onClick={() => setPnlFilter('ALL')}>全部盈亏</button>
                <button type="button" className={pnlFilter === 'WIN' ? 'is-active' : ''} onClick={() => setPnlFilter('WIN')}>仅盈利</button>
                <button type="button" className={pnlFilter === 'LOSS' ? 'is-active' : ''} onClick={() => setPnlFilter('LOSS')}>仅亏损</button>
              </div>
            </div>
          )}
        </div>

        {ledgerTab === 'trades' ? (
          filteredTrades.length > 0 ? (
            <div className="xau-table-scroll">
              <table className="xau-ledger-table">
                <thead>
                  <tr>
                    <th>#</th>
                    {strategy.id === 'PORT_ALL_4WAY' && <th>子策略</th>}
                    <th>方向</th>
                    <th>手数</th>
                    <th>开仓时间 (BJ / UTC+2)</th>
                    <th>平仓时间 (BJ / UTC+2)</th>
                    <th>开仓 → 平仓价</th>
                    <th>初始止损 / MFE</th>
                    <th>持仓时长</th>
                    <th>退出原因</th>
                    <th>盈亏 ($)</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTrades.map((tr) => (
                    <tr key={`${tr.id}-${tr.entry_ts}-${tr.sub_strategy}`}>
                      <td className="xau-td-muted">{tr.id}</td>
                      {strategy.id === 'PORT_ALL_4WAY' && <td><span className="xau-sub-mini">{tr.sub_strategy}</span></td>}
                      <td>
                        <span className={`xau-side-mini is-${tr.side.toLowerCase()}`}>
                          {tr.side === 'LONG' ? '做多' : '做空'}
                        </span>
                      </td>
                      <td>{tr.lots.toFixed(2)}</td>
                      <td>
                        <div>{tr.entry_time_bj}</div>
                        <small className="xau-td-muted">{tr.entry_time_utc2} UTC+2</small>
                      </td>
                      <td>
                        <div>{tr.exit_time_bj}</div>
                        <small className="xau-td-muted">{tr.exit_time_utc2} UTC+2</small>
                      </td>
                      <td>
                        <b>{tr.entry_price.toFixed(2)}</b> → <b>{tr.exit_price.toFixed(2)}</b>
                      </td>
                      <td className="xau-td-muted">
                        -${tr.initial_stop_usd.toFixed(2)} / +${tr.mfe_usd.toFixed(2)}
                      </td>
                      <td>{tr.holding_min.toFixed(0)}m</td>
                      <td><span className="xau-reason-pill">{tr.reason}</span></td>
                      <td className={`xau-td-pnl ${tr.pnl_usd >= 0 ? 'is-up' : 'is-down'}`}>
                        {fmtUsd(tr.pnl_usd, true)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="xau-empty-inline">当前筛选条件下暂无已平仓模拟成交记录。</div>
          )
        ) : (
          <div className="xau-rules-box">
            <h3>{strategy.name}（{strategy.mode_label} · {strategy.sizing_label}）</h3>
            <ul>
              {strategy.rules.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
            <p className="xau-rules-disclaimer">
              执行与风控说明：本页面运行严格因果的实时模拟盘（Paper Trading），点差按 0.50 美元/盎司（Bid = Mid - 0.25，Ask = Mid + 0.25）计入，500 倍杠杆，不直接对接实盘券商下单接口；所有动态止损与追踪锁盈在分钟内触价即触发，新保护线于分钟收盘计算并在下一根 K 线生效。
            </p>
          </div>
        )}
      </section>
    </main>
  );
}
