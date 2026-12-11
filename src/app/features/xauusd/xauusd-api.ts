import { requestResponse } from '../../lib/api';

export type XauusdSizing = 'lot001' | 'lot005' | 'lot010';
export type XauusdTimeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '4h';
export type XauusdPeriod = 'dec_live' | 'nov_valid' | 'oct_oos' | 'h2_2026';

export interface XauusdMeta {
  symbol: string;
  updated_at_epoch: number;
  updated_at_utc2: string;
  updated_at_bj: string;
  latest_bar_age_seconds: number;
  is_live_fresh: boolean;
  is_tick_live?: boolean;
  data_source: string;
  spread_points: number;
  spread_usd: number;
  period: string;
  period_label: string;
  window_days: number;
  window_start_utc2: string;
  window_start_bj: string;
  compute_ms: number;
  execution_mode: string;
}

export interface XauusdQuote {
  mid: number;
  bid: number;
  ask: number;
  spread: number;
  open_24h: number;
  high_24h: number;
  low_24h: number;
  change_24h_usd: number;
  change_24h_points: number;
  change_24h_pct: number;
  m5_atr: number;
  m15_atr: number;
  m5_adx: number;
  m15_adx: number;
  m15_er: number;
  is_live_tick?: boolean;
  tick_source?: string;
}

export interface XauusdBenchmark18m {
  net_points: number;
  net_pnl: number;
  max_dd_pct: number;
  sharpe: number;
  sortino: number;
  win_rate: number;
  avg_hold_min: number;
  win_months: string;
}

export interface XauusdStrategyInfo {
  id: string;
  name: string;
  short_name: string;
  badge: string;
  mode: string;
  mode_label: string;
  params_tag?: string;
  sizing: XauusdSizing;
  sizing_label: string;
  usd_per_point: number;
  summary: string;
  rules: string[];
  benchmark_18m: XauusdBenchmark18m;
}

export interface XauusdStrategyCard {
  id: string;
  name: string;
  short_name: string;
  badge: string;
  mode: string;
  mode_label: string;
  current_side: 'LONG' | 'SHORT' | 'PORTFOLIO' | 'FLAT';
  window_points: number;
  window_pnl: number;
  window_dd: number;
  window_trades: number;
  sharpe_18m: number;
  points_18m: number;
}

export interface XauusdSignalRow {
  tf: string;
  seconds: number;
  q_state: 'BUY' | 'SELL' | 'NONE';
  macd_dif: number;
  close: number;
  bar_end_bj: string;
  last_signal: string;
  last_signal_bj: string;
}

export interface XauusdRegimeState {
  name: string;
  state: 'BULL' | 'BEAR' | 'NEUTRAL';
}

export interface XauusdConditionCheck {
  name: string;
  category: string;
  passed: boolean;
  bias: 'LONG' | 'SHORT' | 'NEUTRAL';
  detail: string;
}

export interface XauusdPosition {
  side: 'LONG' | 'SHORT';
  lots: number;
  qty_oz: number;
  entry_price: number;
  current_exit_quote: number;
  initial_stop_price: number;
  current_stop_price: number;
  target_price: number | null;
  mfe_points: number;
  floating_points: number;
  floating_pnl_usd: number;
  entry_ts: number;
  entry_time_utc2: string;
  entry_time_bj: string;
  holding_minutes: number;
  trail_active: boolean;
  locked_points: number;
  act_points: number;
}

export interface XauusdRiskState {
  planned_next_sl_points: number;
  planned_next_lots: number;
  trail_activation_points: number;
  current_trail_pullback_points: number;
  trail_rule_short: string;
}

export interface XauusdSubPosition {
  id: string;
  name: string;
  weight_pct: number;
  position: XauusdPosition | null;
  risk_state: XauusdRiskState;
  window_points: number;
  window_pnl_usd: number;
  window_trades: number;
  window_win_rate: number;
}

export interface XauusdMetrics {
  initial_capital: number;
  balance: number;
  equity: number;
  net_pnl: number;
  net_points: number;
  max_dd_points: number;
  ret_pct: number;
  max_dd_pct: number;
  sharpe: number;
  sharpe_reliable?: boolean;
  sortino: number;
  calmar: number;
  trades: number;
  win_rate_pct: number;
  profit_factor: number;
  expectancy_usd: number;
  expectancy_points: number;
  avg_hold_min: number;
  med_hold_min: number;
  max_consec_losses: number;
  trading_days: number;
}

export interface XauusdCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  q_state: 'BUY' | 'SELL' | 'NONE';
  is_forming?: boolean;
  minute_count?: number;
  tick_count?: number;
  qt_mid?: number | null;
  qt_upper?: number | null;
  qt_lower?: number | null;
  macd_dif?: number | null;
  macd_dea?: number | null;
  macd_hist?: number | null;
  atr?: number | null;
}

export interface XauusdMarker {
  time: number;
  trade_uid: string;
  trade_id: number;
  side: 'LONG' | 'SHORT';
  kind: 'ENTRY' | 'EXIT';
  price: number;
  label: string;
  points: number | null;
  pnl_usd: number | null;
  reason: string;
  sub_strategy: string;
}

export interface XauusdEquityPoint {
  time: number;
  equity: number;
  balance: number;
  points?: number;
}

export interface XauusdTrade {
  id: number;
  trade_uid: string;
  sub_strategy: string;
  side: 'LONG' | 'SHORT';
  lots: number;
  entry_ts: number;
  exit_ts: number;
  entry_time_utc2: string;
  entry_time_bj: string;
  exit_time_utc2: string;
  exit_time_bj: string;
  entry_price: number;
  exit_price: number;
  initial_stop_price?: number;
  points: number;
  pnl_usd: number;
  holding_min: number;
  reason: string;
  initial_stop_points: number;
  mfe_points: number;
  weight_pct?: number;
}

export interface XauusdProximityItem {
  key: string;
  label: string;
  passed: boolean;
  bias: 'LONG' | 'SHORT' | 'NEUTRAL';
  value: string;
  hint: string;
}

export interface XauusdSignalProximity {
  stage: string;
  target_side: 'LONG' | 'SHORT';
  matched: number;
  total: number;
  headline: string;
  items: XauusdProximityItem[];
}

export interface XauusdSnapshot {
  meta: XauusdMeta;
  quote: XauusdQuote;
  strategy: XauusdStrategyInfo;
  strategy_cards: XauusdStrategyCard[];
  signal_matrix: XauusdSignalRow[];
  regime_states: XauusdRegimeState[];
  condition_checks: XauusdConditionCheck[];
  signal_proximity?: XauusdSignalProximity;
  live_execution: {
    status: string;
    status_label: string;
    position: XauusdPosition | null;
    sub_positions: XauusdSubPosition[];
    risk_state: XauusdRiskState;
  };
  metrics: XauusdMetrics;
  timeframe: XauusdTimeframe;
  candles: XauusdCandle[];
  markers: XauusdMarker[];
  equity_curve: XauusdEquityPoint[];
  trades: XauusdTrade[];
}

export async function fetchXauusdSnapshot(
  params: {
    strategy: string;
    sizing: XauusdSizing;
    timeframe: XauusdTimeframe;
    bars?: number;
    period: XauusdPeriod;
    focus_ts?: number | null;
  },
  signal?: AbortSignal,
): Promise<XauusdSnapshot> {
  const response = await requestResponse(
    '/api/v1/xauusd/snapshot',
    {
      strategy: params.strategy,
      sizing: params.sizing,
      timeframe: params.timeframe,
      bars: params.bars ?? 1500,
      period: params.period,
      focus_ts: params.focus_ts ?? undefined,
    },
    { signal, cache: 'no-store' },
  );
  const payload = (await response.json()) as { data: XauusdSnapshot };
  return payload.data;
}


export interface XauusdLiveTickPayload {
  meta: {
    updated_at_epoch: number;
    updated_at_bj: string;
    latest_bar_age_seconds: number;
    is_live_fresh: boolean;
    is_tick_live: boolean;
    data_source: string;
    spread_points: number;
    latest_1m_epoch: number;
  };
  quote: XauusdQuote;
  position: XauusdPosition | null;
  metrics: {
    net_points: number;
    net_pnl: number;
    equity: number;
    ret_pct: number;
  };
  forming_candle: XauusdCandle | null;
  signal_proximity?: XauusdSignalProximity;
}

export async function fetchXauusdLiveTick(
  params: {
    sizing: XauusdSizing;
    timeframe: XauusdTimeframe;
    period: XauusdPeriod;
  },
  signal?: AbortSignal,
): Promise<XauusdLiveTickPayload> {
  const response = await requestResponse(
    '/api/v1/xauusd/live-tick',
    {
      sizing: params.sizing,
      timeframe: params.timeframe,
      period: params.period,
    },
    { signal, cache: 'no-store' },
  );
  const payload = (await response.json()) as { data: XauusdLiveTickPayload };
  return payload.data;
}
