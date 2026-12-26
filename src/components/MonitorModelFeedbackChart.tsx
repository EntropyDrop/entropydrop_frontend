import { useCallback, useEffect, useId, useMemo, useState } from 'react'
import { Icon } from '@iconify/react'
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { type LangData } from '../constants/lang'
import { useAuthSession } from '../hooks/useAuthSession'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { useLatestRequest } from '../hooks/useLatestRequest'
import { useVisiblePolling } from '../hooks/useVisiblePolling'
import { apiFetch } from '../utils/api'

export interface ModelFeedbackStatItem {
  model: string
  model_version: string | null
  aux_model_version: string | null
  good_count: number
  bad_count: number
  total_count: number
  rated_logs_count: number
  approval_rate: number
  flaw_rate: number
}

export interface ModelFeedbackStatsSummary {
  model_count: number
  total_count: number
  good_count: number
  bad_count: number
  rated_logs_count: number
  overall_approval_rate: number | null
  overall_flaw_rate: number | null
}

export interface ModelFeedbackStatsData {
  timestamp: string
  days: number | null
  summary: ModelFeedbackStatsSummary
  items: ModelFeedbackStatItem[]
}

type DaysFilter = 'all' | 7 | 30 | 90
type ChartMode = 'ratio' | 'count'
type SortMode = 'volume' | 'rate_asc' | 'rate_desc'

const EMPTY_SUMMARY: ModelFeedbackStatsSummary = {
  model_count: 0,
  total_count: 0,
  good_count: 0,
  bad_count: 0,
  rated_logs_count: 0,
  overall_approval_rate: null,
  overall_flaw_rate: null,
}

function normalizeFeedbackStats(raw: unknown): ModelFeedbackStatsData {
  const record = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const rawSummary = (record.summary && typeof record.summary === 'object'
    ? record.summary
    : {}) as Record<string, unknown>
  const rawItems = Array.isArray(record.items) ? record.items : []

  const items: ModelFeedbackStatItem[] = rawItems
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map(entry => {
      const good = Number(entry.good_count) || 0
      const bad = Number(entry.bad_count) || 0
      const total = Number(entry.total_count) || good + bad
      const approval =
        typeof entry.approval_rate === 'number' && Number.isFinite(entry.approval_rate)
          ? entry.approval_rate
          : total > 0
            ? Number(((good / total) * 100).toFixed(2))
            : 0
      const flaw =
        typeof entry.flaw_rate === 'number' && Number.isFinite(entry.flaw_rate)
          ? entry.flaw_rate
          : total > 0
            ? Number((100 - approval).toFixed(2))
            : 0
      return {
        model: typeof entry.model === 'string' && entry.model.trim() ? entry.model : 'Unknown',
        model_version: typeof entry.model_version === 'string' ? entry.model_version : null,
        aux_model_version: typeof entry.aux_model_version === 'string' ? entry.aux_model_version : null,
        good_count: good,
        bad_count: bad,
        total_count: total,
        rated_logs_count: Number(entry.rated_logs_count) || 0,
        approval_rate: approval,
        flaw_rate: flaw,
      }
    })

  const totalCount = Number(rawSummary.total_count) || items.reduce((acc, item) => acc + item.total_count, 0)
  const goodCount = Number(rawSummary.good_count) || items.reduce((acc, item) => acc + item.good_count, 0)
  const badCount = Number(rawSummary.bad_count) || items.reduce((acc, item) => acc + item.bad_count, 0)
  const ratedLogsCount =
    Number(rawSummary.rated_logs_count) || items.reduce((acc, item) => acc + item.rated_logs_count, 0)
  const overallApproval =
    typeof rawSummary.overall_approval_rate === 'number' && Number.isFinite(rawSummary.overall_approval_rate)
      ? rawSummary.overall_approval_rate
      : totalCount > 0
        ? Number(((goodCount / totalCount) * 100).toFixed(2))
        : null
  const overallFlaw =
    typeof rawSummary.overall_flaw_rate === 'number' && Number.isFinite(rawSummary.overall_flaw_rate)
      ? rawSummary.overall_flaw_rate
      : overallApproval !== null
        ? Number((100 - overallApproval).toFixed(2))
        : null

  return {
    timestamp: typeof record.timestamp === 'string' ? record.timestamp : '',
    days: typeof record.days === 'number' ? record.days : null,
    summary: {
      model_count: Number(rawSummary.model_count) || items.length,
      total_count: totalCount,
      good_count: goodCount,
      bad_count: badCount,
      rated_logs_count: ratedLogsCount,
      overall_approval_rate: overallApproval,
      overall_flaw_rate: overallFlaw,
    },
    items,
  }
}

function shortenModelTick(name: string) {
  if (name.length <= 18) return name
  return `${name.slice(0, 16)}…`
}

function formatGoodToBadRatio(good: number, bad: number, isZh: boolean) {
  if (good === 0 && bad === 0) return '--'
  if (bad === 0) return isZh ? `${good} : 0（无瑕疵反馈）` : `${good} : 0 (0 flawed)`
  const odds = (good / bad).toFixed(2)
  return `${good} : ${bad} (${odds} : 1)`
}

function approvalTierMeta(rate: number, isZh: boolean) {
  if (rate >= 75) {
    return {
      symbol: '✓',
      label: isZh ? '良好' : 'Good',
      badgeClass: 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300',
    }
  }
  if (rate >= 50) {
    return {
      symbol: '~',
      label: isZh ? '一般' : 'Fair',
      badgeClass: 'bg-amber-500/15 border-amber-400/40 text-amber-300',
    }
  }
  return {
    symbol: '!',
    label: isZh ? '待优化' : 'Needs Tuning',
    badgeClass: 'bg-red-500/15 border-red-400/40 text-red-300',
  }
}

interface CustomTooltipProps {
  active?: boolean
  payload?: Array<{ payload?: ModelFeedbackStatItem }>
  isZh: boolean
}

function FeedbackChartTooltip({ active, payload, isZh }: CustomTooltipProps) {
  const item = active && payload && payload.length > 0 ? payload[0]?.payload : undefined
  if (!item) return null

  return (
    <div className="bg-[#111111] border border-white/25 p-3 font-mono text-[11px] text-white shadow-xl max-w-xs">
      <div className="font-bold text-white break-all border-b border-white/10 pb-1.5 mb-2">
        {item.model}
      </div>
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-4">
          <span className="text-amber-300">{isZh ? '好评率:' : 'Approval Rate:'}</span>
          <span className="font-bold text-amber-300">{item.approval_rate.toFixed(1)}%</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-emerald-300">✓ {isZh ? '满意:' : 'Satisfied:'}</span>
          <span>
            {item.good_count} ({item.approval_rate.toFixed(1)}%)
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-red-300">✕ {isZh ? '有瑕疵:' : 'Flawed:'}</span>
          <span>
            {item.bad_count} ({item.flaw_rate.toFixed(1)}%)
          </span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-white/10 pt-1 mt-0.5 text-white/75">
          <span>{isZh ? '满意 : 有瑕疵:' : 'Good : Flawed:'}</span>
          <span>{formatGoodToBadRatio(item.good_count, item.bad_count, isZh)}</span>
        </div>
        <div className="flex items-center justify-between gap-4 text-white/60">
          <span>{isZh ? '总反馈 / 作品数:' : 'Votes / Skins:'}</span>
          <span>
            {item.total_count} / {item.rated_logs_count}
          </span>
        </div>
      </div>
    </div>
  )
}

export function MonitorModelFeedbackChart({
  current,
  isZh,
}: {
  current: LangData
  isZh: boolean
}) {
  const authSession = useAuthSession()
  const { user } = useCurrentUser()
  const isAdmin = Boolean(authSession && user?.is_admin)
  const [daysFilter, setDaysFilter] = useState<DaysFilter>('all')
  const [chartMode, setChartMode] = useState<ChartMode>('ratio')
  const [sortMode, setSortMode] = useState<SortMode>('volume')
  const [data, setData] = useState<ModelFeedbackStatsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [authBlockedSession, setAuthBlockedSession] = useState<string | null>(null)

  const requests = useLatestRequest()
  const chartCaptionId = useId()
  const tableCaptionId = useId()
  const canPoll = isAdmin && authBlockedSession !== authSession

  useEffect(() => {
    requests.cancel()
    setAuthBlockedSession(null)
    setData(null)
    setError(false)
    setLoading(isAdmin)
    return () => requests.cancel()
  }, [authSession, isAdmin, requests])

  const fetchFeedbackStats = useCallback(async () => {
    if (!canPoll) return
    const ticket = requests.begin()
    setLoading(true)
    try {
      const query = daysFilter === 'all' ? '' : `?days=${daysFilter}`
      const response = await apiFetch(`/api/monitor/model-feedback-stats${query}`, {
        signal: ticket.signal,
        auth: 'required',
        skipGlobalError: true,
      })
      if (response.status === 401 || response.status === 403) {
        if (ticket.isCurrent()) {
          setAuthBlockedSession(authSession ?? '')
          setData(null)
          setError(true)
        }
        return
      }
      if (!response.ok) throw new Error(`Feedback stats failed: ${response.status}`)
      const json = await response.json().catch(() => null)
      if (!json) throw new Error('Feedback stats returned invalid JSON')
      if (!ticket.isCurrent()) return
      setData(normalizeFeedbackStats(json))
      setError(false)
    } catch {
      if (!ticket.isCurrent()) return
      setError(true)
    } finally {
      if (ticket.isCurrent()) setLoading(false)
    }
  }, [canPoll, daysFilter, requests, authSession])

  useVisiblePolling(fetchFeedbackStats, 60_000, canPoll ? `${authSession}:${daysFilter}` : null)

  const summary = data?.summary ?? EMPTY_SUMMARY

  const sortedItems = useMemo(() => {
    const list = [...(data?.items ?? [])]
    if (sortMode === 'rate_asc') {
      list.sort(
        (a, b) =>
          a.approval_rate - b.approval_rate ||
          b.bad_count - a.bad_count ||
          b.total_count - a.total_count ||
          a.model.localeCompare(b.model),
      )
    } else if (sortMode === 'rate_desc') {
      list.sort(
        (a, b) =>
          b.approval_rate - a.approval_rate ||
          b.total_count - a.total_count ||
          a.model.localeCompare(b.model),
      )
    } else {
      list.sort(
        (a, b) =>
          b.total_count - a.total_count ||
          b.approval_rate - a.approval_rate ||
          a.model.localeCompare(b.model),
      )
    }
    return list
  }, [data?.items, sortMode])

  const dayOptions: Array<{ value: DaysFilter; label: string }> = [
    { value: 'all', label: isZh ? '全部' : 'All' },
    { value: 7, label: isZh ? '近 7 天' : '7D' },
    { value: 30, label: isZh ? '近 30 天' : '30D' },
    { value: 90, label: isZh ? '近 90 天' : '90D' },
  ]

  const toggleBtnBase =
    'min-h-7 min-w-7 px-2.5 py-1 text-[11px] font-mono font-bold border transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400'

  if (!isAdmin) return null

  return (
    <section className="bg-white/5 border border-white/10 p-4 sm:p-5 flex flex-col gap-4 shrink-0">
      {/* Header & Controls */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 flex items-center justify-center text-xl shrink-0">
            <Icon icon="pixelarticons:chart" />
          </div>
          <div>
            <h2 className={`text-white text-sm sm:text-base m-0 ${current.fontClass}`}>
              {isZh ? '各模型用户好评率与质量反馈' : 'Model Approval Rate & Quality Feedback'}
            </h2>
            <p className="text-white/50 text-[10px] mt-1 font-mono">
              {isZh
                ? `按生成时间统计各模型的「满意（${current.mcmodal.feedbackGood}）/ ${current.mcmodal.feedbackBad}」比例与好评率，辅助定位待优化模型`
                : `Per-model Satisfied (${current.mcmodal.feedbackGood}) vs. Flawed (${current.mcmodal.feedbackBad}) ratio and approval rate by generation date`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Time Window Filter */}
          <div
            role="group"
            aria-label={isZh ? '反馈统计时间范围' : 'Feedback time window'}
            className="flex items-center gap-1"
          >
            {dayOptions.map(option => {
              const active = daysFilter === option.value
              return (
                <button
                  key={String(option.value)}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setDaysFilter(option.value)}
                  className={`${toggleBtnBase} ${
                    active
                      ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-300'
                      : 'bg-white/5 border-white/15 text-white/70 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {option.label}
                </button>
              )
            })}
          </div>

          {/* Chart Mode Toggle */}
          <div
            role="group"
            aria-label={isZh ? '图表显示模式' : 'Chart display mode'}
            className="flex items-center gap-1"
          >
            <button
              type="button"
              aria-pressed={chartMode === 'ratio'}
              onClick={() => setChartMode('ratio')}
              className={`${toggleBtnBase} ${
                chartMode === 'ratio'
                  ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-300'
                  : 'bg-white/5 border-white/15 text-white/70 hover:text-white hover:bg-white/10'
              }`}
            >
              {isZh ? '比例%' : 'Ratio %'}
            </button>
            <button
              type="button"
              aria-pressed={chartMode === 'count'}
              onClick={() => setChartMode('count')}
              className={`${toggleBtnBase} ${
                chartMode === 'count'
                  ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-300'
                  : 'bg-white/5 border-white/15 text-white/70 hover:text-white hover:bg-white/10'
              }`}
            >
              {isZh ? '反馈量' : 'Volume'}
            </button>
          </div>

          {/* Sort Mode Toggle */}
          <div
            role="group"
            aria-label={isZh ? '模型排序方式' : 'Model sort order'}
            className="flex items-center gap-1"
          >
            <button
              type="button"
              aria-pressed={sortMode === 'volume'}
              onClick={() => setSortMode('volume')}
              className={`${toggleBtnBase} ${
                sortMode === 'volume'
                  ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                  : 'bg-white/5 border-white/15 text-white/70 hover:text-white hover:bg-white/10'
              }`}
            >
              {isZh ? '按样本量' : 'By Volume'}
            </button>
            <button
              type="button"
              aria-pressed={sortMode === 'rate_asc'}
              onClick={() => setSortMode('rate_asc')}
              className={`${toggleBtnBase} ${
                sortMode === 'rate_asc'
                  ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                  : 'bg-white/5 border-white/15 text-white/70 hover:text-white hover:bg-white/10'
              }`}
            >
              {isZh ? '好评率↑' : 'Rate ↑'}
            </button>
            <button
              type="button"
              aria-pressed={sortMode === 'rate_desc'}
              onClick={() => setSortMode('rate_desc')}
              className={`${toggleBtnBase} ${
                sortMode === 'rate_desc'
                  ? 'bg-amber-500/20 border-amber-400/60 text-amber-300'
                  : 'bg-white/5 border-white/15 text-white/70 hover:text-white hover:bg-white/10'
              }`}
            >
              {isZh ? '好评率↓' : 'Rate ↓'}
            </button>
          </div>

          <button
            type="button"
            onClick={() => void fetchFeedbackStats()}
            disabled={loading || !canPoll}
            aria-label={isZh ? '刷新模型好评率数据' : 'Refresh model feedback stats'}
            className="min-h-7 min-w-7 px-2 flex items-center justify-center bg-white/5 border border-white/15 text-white/70 hover:text-white hover:bg-white/10 transition-colors disabled:opacity-50 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            <Icon
              icon="pixelarticons:reload"
              className={loading ? 'animate-spin text-emerald-400' : ''}
            />
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 font-mono">
        <div className="bg-black/25 border border-white/15 p-3.5 flex flex-col gap-1">
          <span className="text-white/60 text-[10px] uppercase tracking-wider">
            {isZh ? '总体好评率' : 'Overall Approval Rate'}
          </span>
          <span className="text-amber-300 text-2xl font-bold">
            {summary.overall_approval_rate !== null
              ? `${summary.overall_approval_rate.toFixed(1)}%`
              : '--'}
          </span>
          <span className="text-white/50 text-[10px] truncate">
            {isZh ? '满意 : 有瑕疵 ' : 'Ratio '}
            {formatGoodToBadRatio(summary.good_count, summary.bad_count, isZh)}
          </span>
        </div>

        <div className="bg-emerald-500/[0.05] border border-emerald-400/25 p-3.5 flex flex-col gap-1">
          <span className="text-emerald-300 text-[10px] uppercase tracking-wider">
            ✓ {isZh ? '满意反馈' : 'Satisfied Feedback'}
          </span>
          <div className="flex items-baseline gap-2">
            <span className="text-emerald-300 text-2xl font-bold">{summary.good_count}</span>
            {summary.overall_approval_rate !== null && (
              <span className="text-emerald-300/80 text-xs">
                ({summary.overall_approval_rate.toFixed(1)}%)
              </span>
            )}
          </div>
          <span className="text-white/50 text-[10px]">
            {isZh ? `用户评价「${current.mcmodal.feedbackGood}」` : `Rated "${current.mcmodal.feedbackGood}"`}
          </span>
        </div>

        <div className="bg-red-500/[0.05] border border-red-400/25 p-3.5 flex flex-col gap-1">
          <span className="text-red-300 text-[10px] uppercase tracking-wider">
            ✕ {isZh ? '有瑕疵反馈' : 'Flawed Feedback'}
          </span>
          <div className="flex items-baseline gap-2">
            <span className="text-red-300 text-2xl font-bold">{summary.bad_count}</span>
            {summary.overall_flaw_rate !== null && (
              <span className="text-red-300/80 text-xs">
                ({summary.overall_flaw_rate.toFixed(1)}%)
              </span>
            )}
          </div>
          <span className="text-white/50 text-[10px]">
            {isZh ? `用户评价「${current.mcmodal.feedbackBad}」` : `Rated "${current.mcmodal.feedbackBad}"`}
          </span>
        </div>

        <div className="bg-black/25 border border-white/15 p-3.5 flex flex-col gap-1">
          <span className="text-white/60 text-[10px] uppercase tracking-wider">
            {isZh ? '覆盖模型 / 总反馈' : 'Rated Models / Total Votes'}
          </span>
          <div className="flex items-baseline gap-2">
            <span className="text-white text-2xl font-bold">{summary.model_count}</span>
            <span className="text-white/60 text-xs">
              / {summary.total_count} {isZh ? '票' : 'votes'}
            </span>
          </div>
          <span className="text-white/50 text-[10px]">
            {isZh
              ? `涉及 ${summary.rated_logs_count} 个公开生成作品`
              : `Across ${summary.rated_logs_count} public generated skins`}
          </span>
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div
          role="alert"
          className="p-3 bg-red-500/10 border border-red-400/35 text-red-300 text-xs font-mono flex items-center gap-2"
        >
          <Icon icon="pixelarticons:alert" className="shrink-0 text-base" />
          <span>
            {isZh
              ? '无法加载模型好评率数据，请点击右上角刷新重试。'
              : 'Failed to load model approval rate statistics. Please refresh to retry.'}
          </span>
        </div>
      )}

      {/* Chart + Accessible Data Table */}
      {loading && !data ? (
        <div className="h-64 flex items-center justify-center border border-dashed border-white/15 text-white/40">
          <Icon icon="pixelarticons:reload" className="animate-spin text-2xl text-emerald-400" />
        </div>
      ) : sortedItems.length === 0 ? (
        <div className="h-52 flex flex-col items-center justify-center border border-dashed border-white/15 text-white/50 gap-2 font-mono">
          <Icon icon="pixelarticons:chart" className="text-3xl" />
          <span className="text-xs">
            {isZh
              ? '所选时间范围内暂无用户质量反馈记录'
              : 'No user quality feedback recorded in the selected time window'}
          </span>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <figure className="m-0 flex flex-col gap-2" aria-labelledby={chartCaptionId}>
            <div className="h-[310px] bg-black/25 border border-white/10 p-3">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={sortedItems}
                  margin={{ top: 10, right: 8, left: -12, bottom: 26 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#ffffff12" vertical={false} />
                  <XAxis
                    dataKey="model"
                    stroke="#ffffff60"
                    fontSize={10}
                    tickLine={false}
                    axisLine={false}
                    interval={0}
                    angle={sortedItems.length > 4 ? -18 : 0}
                    textAnchor={sortedItems.length > 4 ? 'end' : 'middle'}
                    height={sortedItems.length > 4 ? 52 : 28}
                    tickFormatter={shortenModelTick}
                  />
                  <YAxis
                    yAxisId="left"
                    stroke="#ffffff60"
                    fontSize={10}
                    tickLine={false}
                    axisLine={false}
                    domain={chartMode === 'ratio' ? [0, 100] : [0, 'auto']}
                    allowDecimals={false}
                    tickFormatter={chartMode === 'ratio' ? value => `${value}%` : undefined}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    domain={[0, 100]}
                    stroke="#fbbf2499"
                    fontSize={10}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={value => `${value}%`}
                  />
                  <Tooltip content={<FeedbackChartTooltip isZh={isZh} />} />
                  <Legend
                    verticalAlign="top"
                    height={30}
                    wrapperStyle={{ fontSize: '10px', fontFamily: 'monospace' }}
                  />
                  <Bar
                    yAxisId="left"
                    stackId="feedback"
                    dataKey={chartMode === 'ratio' ? 'approval_rate' : 'good_count'}
                    name={
                      chartMode === 'ratio'
                        ? isZh
                          ? '满意占比 (%)'
                          : 'Satisfied (%)'
                        : isZh
                          ? '满意票数'
                          : 'Satisfied Votes'
                    }
                    fill="#34d399"
                    maxBarSize={48}
                    isAnimationActive={false}
                  />
                  <Bar
                    yAxisId="left"
                    stackId="feedback"
                    dataKey={chartMode === 'ratio' ? 'flaw_rate' : 'bad_count'}
                    name={
                      chartMode === 'ratio'
                        ? isZh
                          ? '有瑕疵占比 (%)'
                          : 'Flawed (%)'
                        : isZh
                          ? '有瑕疵票数'
                          : 'Flawed Votes'
                    }
                    fill="#f87171"
                    maxBarSize={48}
                    isAnimationActive={false}
                  />
                  {summary.overall_approval_rate !== null && (
                    <ReferenceLine
                      yAxisId="right"
                      y={summary.overall_approval_rate}
                      stroke="#22d3ee"
                      strokeDasharray="4 4"
                    />
                  )}
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="approval_rate"
                    name={isZh ? '好评率 (%)' : 'Approval Rate (%)'}
                    stroke="#fbbf24"
                    strokeWidth={2}
                    dot={{ r: 3.5, fill: '#fbbf24', stroke: '#111111', strokeWidth: 1 }}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <figcaption id={chartCaptionId} className="text-[10px] text-white/55 font-mono">
              {isZh
                ? `柱状图展示各模型满意（绿）与有瑕疵（红）的${chartMode === 'ratio' ? '百分比构成' : '反馈票数'}，琥珀色折线对应右侧 0%–100% 好评率坐标轴${
                    summary.overall_approval_rate !== null
                      ? `，青色虚线为总体平均好评率（${summary.overall_approval_rate.toFixed(1)}%）`
                      : ''
                  }。下方表格提供完整明细。`
                : `Stacked bars show per-model Satisfied (emerald) vs. Flawed (red) ${
                    chartMode === 'ratio' ? 'percentage split' : 'vote counts'
                  }; the amber line plots Approval Rate (0%–100% right axis)${
                    summary.overall_approval_rate !== null
                      ? ` and the dashed cyan line marks overall average approval (${summary.overall_approval_rate.toFixed(1)}%)`
                      : ''
                  }. Full data is listed in the table below.`}
            </figcaption>
          </figure>

          {/* Accessible Responsive Data Table */}
          <div
            tabIndex={0}
            role="region"
            aria-labelledby={tableCaptionId}
            className="overflow-auto max-w-full max-h-[420px] border border-white/15 bg-black/35 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 custom-scrollbar"
          >
            <table className="w-full min-w-[700px] border-separate border-spacing-0 text-left font-mono text-xs">
              <caption
                id={tableCaptionId}
                className="px-3 py-2 text-left text-[10px] uppercase tracking-wider text-white/60 bg-white/[0.03] border-b border-white/10"
              >
                {isZh
                  ? '各模型满意 / 有瑕疵比例与好评率明细表'
                  : 'Per-Model Satisfied / Flawed Ratio & Approval Rate Breakdown'}
              </caption>
              <thead className="sticky top-0 z-10 bg-[#141414] text-white/65 text-[11px] uppercase tracking-wider">
                <tr>
                  <th scope="col" className="py-2.5 px-3 border-b border-white/10 sticky left-0 z-20 bg-[#141414]">
                    {isZh ? '模型版本' : 'Model'}
                  </th>
                  <th scope="col" className="py-2.5 px-3 border-b border-white/10">
                    {isZh ? '好评率' : 'Approval Rate'}
                  </th>
                  <th scope="col" className="py-2.5 px-3 border-b border-white/10 min-w-[230px]">
                    {isZh ? '满意 / 有瑕疵 比例' : 'Satisfied / Flawed Ratio'}
                  </th>
                  <th scope="col" className="py-2.5 px-3 border-b border-white/10 text-right">
                    {isZh ? '满意' : 'Satisfied'}
                  </th>
                  <th scope="col" className="py-2.5 px-3 border-b border-white/10 text-right">
                    {isZh ? '有瑕疵' : 'Flawed'}
                  </th>
                  <th scope="col" className="py-2.5 px-3 border-b border-white/10 text-right">
                    {isZh ? '总反馈 (作品数)' : 'Total (Skins)'}
                  </th>
                </tr>
              </thead>
              <tbody>
                {sortedItems.map(item => {
                  const tier = approvalTierMeta(item.approval_rate, isZh)
                  const lowSample = item.total_count < 5
                  return (
                    <tr key={item.model} className="hover:bg-white/[0.04] transition-colors">
                      <th
                        scope="row"
                        className="py-2.5 px-3 border-b border-white/5 font-bold text-white sticky left-0 z-[1] bg-[#101010] whitespace-nowrap"
                      >
                        <div className="flex items-center gap-2">
                          <span>{item.model}</span>
                          {lowSample && (
                            <span className="px-1.5 py-0.5 text-[9px] font-normal bg-white/10 border border-white/20 text-white/75">
                              {isZh ? '样本少' : 'Low n'}
                            </span>
                          )}
                        </div>
                      </th>
                      <td className="py-2.5 px-3 border-b border-white/5 whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <span className="text-white font-bold text-sm">
                            {item.approval_rate.toFixed(1)}%
                          </span>
                          <span
                            className={`px-1.5 py-0.5 text-[10px] border ${tier.badgeClass}`}
                          >
                            <span aria-hidden="true" className="mr-1">
                              {tier.symbol}
                            </span>
                            {tier.label}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 border-b border-white/5">
                        <div className="flex flex-col gap-1">
                          <div
                            className="w-full h-2.5 flex overflow-hidden bg-white/5 border border-white/20"
                            aria-hidden="true"
                          >
                            {item.good_count > 0 && (
                              <div
                                className="h-full bg-emerald-400/85 border-r border-black/40"
                                style={{ width: `${item.approval_rate}%` }}
                              />
                            )}
                            {item.bad_count > 0 && (
                              <div
                                className="h-full bg-red-400/85"
                                style={{ width: `${item.flaw_rate}%` }}
                              />
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[10px] text-white/70">
                            <span>
                              ✓ {item.approval_rate.toFixed(1)}% / ✕ {item.flaw_rate.toFixed(1)}%
                            </span>
                            <span className="text-white/55">
                              {formatGoodToBadRatio(item.good_count, item.bad_count, isZh)}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 border-b border-white/5 text-right text-emerald-300 font-bold whitespace-nowrap">
                        {item.good_count}
                      </td>
                      <td className="py-2.5 px-3 border-b border-white/5 text-right text-red-300 font-bold whitespace-nowrap">
                        {item.bad_count}
                      </td>
                      <td className="py-2.5 px-3 border-b border-white/5 text-right text-white/80 whitespace-nowrap">
                        {item.total_count}{' '}
                        <span className="text-white/50 text-[10px]">({item.rated_logs_count})</span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  )
}
