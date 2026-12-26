import { PageContainer } from '../components/PageContainer';
import { Footer } from '../components/Footer';
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '@iconify/react'
import { type LangData } from '../constants/lang'
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend } from 'recharts'
import { fetchLedgerPage, formatLedgerMoney, ledgerFlows, type LedgerEntry } from '../utils/publicLedger'

interface FinancialsPageProps {
    current: LangData
}

function monthKey(date: string) {
    return date?.slice(0, 7) || 'unknown'
}

function displayName(value?: string) {
    if (!value) return 'Other'
    if (value === 'stripe') return 'Stripe'
    if (value === 'aws') return 'AWS'
    return value.replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase())
}

const pieColors = ['#22c55e', '#3b82f6', '#f59e0b', '#ef4444', '#a855f7', '#14b8a6']

export function FinancialsPage({ current }: FinancialsPageProps) {
    const navigate = useNavigate()
    const pageData = current.public_page.assets_pages?.financials || {}
    const [entries, setEntries] = useState<LedgerEntry[]>([])
    const [selectedCurrency, setSelectedCurrency] = useState('USD')
    const currencies = Array.from(new Set(entries.map(entry => entry.currency))).sort()
    const currency = currencies.includes(selectedCurrency) ? selectedCurrency : currencies[0] ?? 'USD'
    const formatMoney = (value: number) => formatLedgerMoney(value, currency, false)
    const [lastUpdate, setLastUpdate] = useState<string | null>(null)
    const [isLoading, setIsLoading] = useState(true)
    const [failed, setFailed] = useState(false)
    const [retry, setRetry] = useState(0)

    useEffect(() => {
        const controller = new AbortController()
        const { signal } = controller
        async function fetchLedger() {
            try {
                const data = await fetchLedgerPage(signal)
                // Monthly trends and provider breakdowns need the same period as the net total.
                const entries = [...data.entries]
                const count = data.summaries?.all?.count ?? entries.length
                while (!signal.aborted && entries.length < count) {
                    const page = await fetchLedgerPage(signal, entries.length)
                    if (!page.entries.length || page.summaries?.all?.count !== count) {
                        throw new Error('Ledger changed during pagination')
                    }
                    entries.push(...page.entries)
                }
                if (signal.aborted) return
                if (data.summaries && (count !== entries.length || new Set(entries.map(e => e.id)).size !== count)) {
                    throw new Error('Incomplete ledger')
                }
                setEntries(entries)
                setLastUpdate(
                    data.sync?.aws?.last_synced_at
                    || data.sync?.generated_at
                    || null
                )
            } catch {
                if (!signal.aborted) setFailed(true)
            } finally {
                if (!signal.aborted) setIsLoading(false)
            }
        }
        fetchLedger()
        return () => controller.abort()
    }, [retry])

    const financials = useMemo(() => {
        const trendMap = new Map<string, { name: string; revenue: number; expenditure: number }>()
        const revenueMap = new Map<string, number>()
        const expenseMap = new Map<string, number>()

        let revenue = 0
        let expenditure = 0

        entries.forEach((entry) => {
            if (entry.currency !== currency) return
            const flows = ledgerFlows(entry)
            const key = monthKey(entry.date)
            const trendRow = trendMap.get(key) || { name: key, revenue: 0, expenditure: 0 }

            const source = displayName(entry.provider || entry.category)
            if (flows.revenue > 0) {
                revenue += flows.revenue
                trendRow.revenue += flows.revenue
                revenueMap.set(source, (revenueMap.get(source) || 0) + flows.revenue)
            }
            if (flows.expense < 0) {
                const abs = -flows.expense
                expenditure += abs
                trendRow.expenditure += abs
                expenseMap.set(source, (expenseMap.get(source) || 0) + abs)
            }

            trendMap.set(key, trendRow)
        })

        const toPie = (source: Map<string, number>) => Array.from(source.entries())
            .map(([name, value], index) => ({ name, value: Number(value.toFixed(2)), color: pieColors[index % pieColors.length] }))

        return {
            revenue,
            expenditure,
            net: revenue - expenditure,
            trend: Array.from(trendMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
            revenueBreakdown: toPie(revenueMap),
            expenditureBreakdown: toPie(expenseMap),
        }
    }, [entries, currency])

    const hasEntries = entries.some(entry => entry.currency === currency)

    const stats = [
        { label: pageData.stats?.net_profit, value: hasEntries ? formatMoney(financials.net) : pageData.empty?.value, icon: 'pixelarticons:trending-up', color: financials.net >= 0 ? 'text-yellow-400' : 'text-red-400' },
        { label: pageData.stats?.revenue, value: hasEntries ? formatMoney(financials.revenue) : pageData.empty?.value, icon: 'pixelarticons:dollar', color: 'text-green-500' },
        { label: pageData.stats?.expenditure, value: hasEntries ? formatMoney(financials.expenditure) : pageData.empty?.value, icon: 'pixelarticons:cart', color: 'text-red-400' },
        { label: pageData.stats?.runway, value: pageData.empty?.value, icon: 'pixelarticons:calendar', color: 'text-white/45' },
    ]

    return (
        <PageContainer
            maxWidth="max-w-6xl"
            bg="bg-black/60 backdrop-blur-xl"
            gap="gap-8"
            animate="animate-in fade-in slide-in-from-bottom-4 duration-500"
        >
            <button
                onClick={() => navigate('/public/about')}
                className="flex items-center gap-2 text-white/50 hover:text-green-500 transition-colors self-start group"
            >
                <Icon icon="pixelarticons:arrow-left" className="text-xl transform group-hover:-translate-x-1 transition-transform" />
                <span className="text-xs font-mono uppercase tracking-widest">{current.public_page.assets_pages.backToAbout}</span>
            </button>

            <div className="flex flex-col gap-2">
                <div className="flex items-center gap-3 text-green-500">
                    <Icon icon="pixelarticons:chart-add" className="text-3xl" />
                    <h1 className={`text-2xl sm:text-3xl font-bold ${current.fontClass}`}>{pageData.title}</h1>
                </div>
                <p className={`text-white/60 text-sm sm:text-base max-w-2xl ${current.fontClass}`}>
                    {pageData.desc}
                </p>
            </div>

            {currencies.length > 0 && (
                <div className="flex flex-wrap items-center gap-3 text-xs text-white/60">
                    <label className="flex items-center gap-2">
                        {pageData.currency}
                        <select aria-label={pageData.currency} value={currency} onChange={event => setSelectedCurrency(event.target.value)}
                            className="border border-white/20 bg-black p-2 text-white">
                            {currencies.map(value => <option key={value} value={value}>{value}</option>)}
                        </select>
                    </label>
                    <span>{pageData.currencyNote}</span>
                </div>
            )}

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {stats.map((stat, i) => (
                    <div key={i} className="bg-white/5 border border-white/10 p-4 flex flex-col gap-1 hover:bg-white/10 transition-all">
                        <div className="flex items-center gap-2 text-white/40 mb-1">
                            <Icon icon={stat.icon} className="text-sm" />
                            <span className="text-[10px] uppercase tracking-wider font-mono truncate">{stat.label}</span>
                        </div>
                        <span className={`text-xl font-bold font-mono ${stat.color}`}>{stat.value || '-'}</span>
                    </div>
                ))}
            </div>

            <div className="bg-white/5 border border-white/10 p-6 flex flex-col gap-6">
                <div className="flex justify-between items-center border-b border-white/5 pb-4">
                    <h3 className="text-sm font-mono text-white/40 uppercase tracking-widest">{pageData.charts?.trend}</h3>
                    <span className="text-[10px] text-white/30 font-mono uppercase">{pageData.source}</span>
                </div>
                <div className="h-[300px] w-full">
                    {isLoading ? (
                        <div className="h-full flex items-center justify-center text-xs font-mono text-green-500/80 uppercase animate-pulse">
                            Loading verified ledger...
                        </div>
                    ) : failed ? (
                        <div className="h-full flex flex-col items-center justify-center gap-3 text-sm">
                            <p role="alert">{current.common.requestFailed}</p>
                            <button type="button" className="p-2 underline cursor-pointer" onClick={() => {
                                setFailed(false)
                                setIsLoading(true)
                                setRetry(n => n + 1)
                            }}>
                                {current.collection.retry}
                            </button>
                        </div>
                    ) : !hasEntries ? (
                        <div className="h-full flex flex-col items-center justify-center gap-3 text-white/35">
                            <Icon icon="pixelarticons:info-box" className="text-3xl" />
                            <span className="text-xs font-mono uppercase tracking-widest">{pageData.empty?.financials}</span>
                        </div>
                    ) : (
                        <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={financials.trend}>
                                <defs>
                                    <linearGradient id="colorRev" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#22c55e" stopOpacity={0.2} />
                                        <stop offset="95%" stopColor="#22c55e" stopOpacity={0} />
                                    </linearGradient>
                                    <linearGradient id="colorExp" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#f87171" stopOpacity={0.2} />
                                        <stop offset="95%" stopColor="#f87171" stopOpacity={0} />
                                    </linearGradient>
                                </defs>
                                <CartesianGrid strokeDasharray="3 3" stroke="#ffffff10" vertical={false} />
                                <XAxis dataKey="name" stroke="#ffffff40" fontSize={10} tickLine={false} axisLine={false} dy={10} />
                                <YAxis stroke="#ffffff40" fontSize={10} tickLine={false} axisLine={false} tickFormatter={(v) => `${currency} ${Number(v) / 1000}k`} />
                                <Tooltip formatter={(value) => formatMoney(Number(value))} contentStyle={{ backgroundColor: '#000', border: '1px solid #ffffff20', borderRadius: '0px' }} />
                                <Area type="monotone" dataKey="revenue" stroke="#22c55e" fill="url(#colorRev)" strokeWidth={2} />
                                <Area type="monotone" dataKey="expenditure" stroke="#f87171" fill="url(#colorExp)" strokeWidth={2} />
                            </AreaChart>
                        </ResponsiveContainer>
                    )}
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {[
                    { title: pageData.charts?.revenue_breakdown, data: financials.revenueBreakdown },
                    { title: pageData.charts?.expenditure_breakdown, data: financials.expenditureBreakdown },
                ].map((chart) => (
                    <div key={chart.title} className="bg-white/5 border border-white/10 p-6 flex flex-col gap-4">
                        <h3 className="text-sm font-mono text-white/40 uppercase tracking-widest">{chart.title}</h3>
                        <div className="h-[250px]">
                            {!hasEntries || chart.data.length === 0 ? (
                                <div className="h-full flex items-center justify-center text-xs font-mono text-white/35 uppercase tracking-widest">
                                    {pageData.empty?.breakdown}
                                </div>
                            ) : (
                                <ResponsiveContainer width="100%" height="100%">
                                    <PieChart>
                                        <Pie data={chart.data} innerRadius={60} outerRadius={80} paddingAngle={5} dataKey="value">
                                            {chart.data.map((entry, index) => <Cell key={index} fill={entry.color} />)}
                                        </Pie>
                                        <Tooltip formatter={(value) => formatMoney(Number(value))} contentStyle={{ backgroundColor: '#000', border: '1px solid #ffffff20', borderRadius: '0px' }} />
                                        <Legend verticalAlign="bottom" formatter={(v) => <span className="text-[10px] font-mono text-white/40">{v}</span>} />
                                    </PieChart>
                                </ResponsiveContainer>
                            )}
                        </div>
                    </div>
                ))}
            </div>

            <div className="text-[10px] text-white/20 font-mono flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <Icon icon="pixelarticons:info-box" />
                    <span>{pageData.source}</span>
                </div>
                <span>LAST_UPDATE: {lastUpdate || pageData.empty?.value}</span>
            </div>
            <Footer current={current} />
        </PageContainer>
    )
}
