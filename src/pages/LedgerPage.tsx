import { PageContainer } from '../components/PageContainer'
import { Footer } from '../components/Footer'
import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { Icon } from '@iconify/react'
import { type LangData } from '../constants/lang'
import { motion } from 'framer-motion'
import { fetchLedgerPage, formatLedgerMoney, type LedgerProvider, summarizeLedger } from '../utils/publicLedger'

interface LedgerPageProps {
    current: LangData
}

export function LedgerPage({ current }: LedgerPageProps) {
    const navigate = useNavigate()
    const pageData = current.public_page.assets_pages.ledger
    const [ledger, setLedger] = useState<Awaited<ReturnType<typeof fetchLedgerPage>>>({ entries: [] })
    const [selectedProvider, setSelectedProvider] = useState<LedgerProvider>('all')
    const [offsets, setOffsets] = useState([0])
    const [response, setResponse] = useState<{ key: string; failed: boolean } | null>(null)
    const [retry, setRetry] = useState(0)
    const offset = offsets[offsets.length - 1]
    // Unpaginated legacy responses have no summaries. Filter those locally.
    const provider = ledger.summaries ? selectedProvider : 'all'
    const key = `${provider}:${offset}:${retry}`
    const isLoading = response?.key !== key
    const failed = response?.failed

    useEffect(() => {
        const controller = new AbortController()
        void fetchLedgerPage(controller.signal, offset, provider).then(page => {
            if (controller.signal.aborted) return
            setLedger(page)
            setResponse({ key, failed: false })
        }).catch(() => {
            if (!controller.signal.aborted) setResponse({ key, failed: true })
        })
        return () => controller.abort()
    }, [offset, provider, key])

    const providerStyles = (provider?: string, type?: string) => {
        if (provider === 'stripe')
            return {
                icon: 'fa6-brands:stripe',
                color: 'text-[#8c85ff]',
                bg: 'bg-[#635BFF]/15',
                border: 'border-[#635BFF]/30',
            }
        if (provider === 'aws')
            return {
                icon: 'pixelarticons:device-laptop',
                color: 'text-yellow-400',
                bg: 'bg-yellow-400/10',
                border: 'border-yellow-400/20',
            }
        if (type === 'expense')
            return {
                icon: 'pixelarticons:arrow-down',
                color: 'text-red-400',
                bg: 'bg-red-400/10',
                border: 'border-red-400/20',
            }
        return {
            icon: 'pixelarticons:briefcase',
            color: 'text-white/50',
            bg: 'bg-white/5',
            border: 'border-white/10',
        }
    }

    const typeColor = (type: string) => (type === 'revenue' ? 'text-green-500' : 'text-red-400')
    const entries = ledger.entries
    const visibleEntries =
        selectedProvider === 'all' ? entries : entries.filter((tx) => tx.provider === selectedProvider)
    const syncLastUpdate =
        ledger.sync?.aws?.last_synced_at || ledger.sync?.generated_at || pageData.sync.empty

    const summaries = {
        all: ledger.summaries?.all ?? summarizeLedger(entries),
        aws: ledger.summaries?.aws ?? summarizeLedger(entries, 'aws'),
        stripe: ledger.summaries?.stripe ?? summarizeLedger(entries, 'stripe'),
    }
    const count = summaries[selectedProvider].count
    const end = offset + visibleEntries.length

    const filters: { id: LedgerProvider; label: string; count: number }[] = [
        { id: 'all', label: pageData.filters.all, count: summaries.all.count },
        { id: 'aws', label: pageData.filters.aws, count: summaries.aws.count },
        ...(summaries.stripe.count > 0
            ? [{ id: 'stripe' as const, label: pageData.filters.stripe, count: summaries.stripe.count }]
            : []),
    ]

    const stats = [
        {
            label: pageData.stats.net,
            totals: summaries.all.totals,
            sub: `${pageData.sync.records}: ${summaries.all.count}`,
            icon: 'pixelarticons:trending-up',
            color: 'text-green-500',
        },
        {
            label: pageData.stats.aws,
            totals: summaries.aws.totals,
            sub: `${pageData.sync.records}: ${summaries.aws.count}`,
            icon: 'pixelarticons:device-laptop',
            color: 'text-yellow-400',
        },
    ]

    return (
        <PageContainer
            bg="bg-black/60 backdrop-blur-xl"
            animate="animate-in fade-in slide-in-from-bottom-4 duration-500"
            className={current.fontClass}
        >
            <title>{`${pageData.title} | ${current.title}`}</title>
            <button
                type="button"
                onClick={() => navigate('/public/about')}
                className="flex items-center gap-2 text-white/50 hover:text-green-500 transition-colors self-start group cursor-pointer"
            >
                <Icon
                    icon="pixelarticons:arrow-left"
                    className="text-xl transform group-hover:-translate-x-1 transition-transform"
                />
                <span className="text-xs uppercase tracking-widest">{current.public_page.assets_pages.backToAbout}</span>
            </button>

            <div className="flex flex-col lg:flex-row gap-4 lg:items-end lg:justify-between">
                <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-3 text-yellow-500">
                        <Icon icon="pixelarticons:script" className="text-3xl" />
                        <h1 className={`text-2xl sm:text-3xl font-bold ${current.fontClass}`}>{pageData.title}</h1>
                    </div>
                    <p className={`text-white/60 text-sm sm:text-base max-w-3xl ${current.fontClass}`}>
                        {pageData.desc}
                    </p>
                    <div className="flex items-center gap-2 text-[10px] uppercase tracking-widest text-white/35">
                        <Icon icon="pixelarticons:building" className="text-sm text-blue-400" />
                        <span>{pageData.bankLedger}</span>
                    </div>
                </div>
                <div className="flex max-w-sm items-start gap-2 text-[10px] uppercase tracking-widest text-white/40">
                    <Icon icon="pixelarticons:calendar" className="mt-0.5 text-sm text-blue-400" />
                    <div className="flex flex-col gap-1">
                        <span>
                            {pageData.sync.lastUpdate}: {syncLastUpdate || '-'}
                        </span>
                        <span className="normal-case tracking-normal leading-relaxed text-white/35">
                            {pageData.sync.rateLimit}
                        </span>
                    </div>
                </div>
            </div>

            <div className="flex items-center gap-3 bg-yellow-500/10 border border-yellow-500/20 px-4 py-3 text-xs text-yellow-500/90 backdrop-blur-md relative overflow-hidden group">
                <div className="absolute inset-0 bg-gradient-to-r from-yellow-500/0 via-yellow-500/5 to-yellow-500/0 -translate-x-full group-hover:translate-x-full transition-transform duration-1000 ease-out" />
                <Icon icon="pixelarticons:info-box" className="text-lg flex-shrink-0 animate-pulse text-yellow-500" />
                <span className="leading-normal font-medium">{pageData.betaNotice}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {stats.map((stat) => (
                    <div
                        key={stat.label}
                        className="border border-white/10 bg-white/5 p-4 min-h-[112px] flex flex-col justify-between"
                    >
                        <div className="flex items-center gap-2 text-white/40">
                            <Icon icon={stat.icon} className="text-base" />
                            <span className="text-[10px] uppercase tracking-wider truncate">{stat.label}</span>
                        </div>
                        <div className="flex flex-col gap-1 min-w-0">
                            {stat.totals.length ? (
                                stat.totals.map((total) => (
                                    <span
                                        key={total.currency}
                                        className={`text-xl sm:text-2xl font-bold tabular-nums break-words ${
                                            total.value < 0 ? 'text-red-400' : stat.color
                                        }`}
                                    >
                                        {formatLedgerMoney(total.value, total.currency)}
                                    </span>
                                ))
                            ) : (
                                <span className="text-xl text-white/40">—</span>
                            )}
                            <span className="text-[10px] text-white/35 truncate">{stat.sub}</span>
                        </div>
                    </div>
                ))}
            </div>

            <div className="flex flex-wrap gap-2">
                {filters.map((filter) => {
                    const active = selectedProvider === filter.id
                    return (
                        <button
                            key={filter.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => {
                                setSelectedProvider(filter.id)
                                setOffsets([0])
                            }}
                            className={`h-9 px-3 border text-[10px] uppercase tracking-widest transition-colors flex items-center gap-2 cursor-pointer ${
                                active
                                    ? 'border-green-500/50 bg-green-500/10 text-green-500'
                                    : 'border-white/10 bg-white/5 text-white/45 hover:text-white/80 hover:bg-white/10'
                            }`}
                        >
                            <span>{filter.label}</span>
                            <span className="text-white/30 tabular-nums">{filter.count}</span>
                        </button>
                    )
                })}
            </div>

            <div className="flex-1 overflow-hidden border border-white/10 bg-white/5 flex flex-col min-h-[500px]">
                <div className="grid grid-cols-12 gap-3 p-4 border-b border-white/10 bg-white/5 text-[10px] text-white/40 uppercase tracking-widest">
                    <span className="col-span-3">{pageData.headers.date}</span>
                    <span className="col-span-2">{pageData.headers.source}</span>
                    <span className="col-span-5">{pageData.headers.desc}</span>
                    <span className="col-span-2 text-right">{pageData.headers.amount}</span>
                </div>

                {isLoading ? (
                    <div role="status" className="flex-1 flex flex-col justify-center items-center gap-3 min-h-[400px]">
                        <Icon icon="pixelarticons:script" className="text-4xl text-green-500 animate-pulse" />
                        <span className="text-xs tracking-widest text-green-500/80 animate-pulse uppercase">
                            Connecting to ledger stream...
                        </span>
                    </div>
                ) : failed ? (
                    <div className="flex-1 flex flex-col items-center justify-center gap-3 text-sm">
                        <p role="alert">{current.common.requestFailed}</p>
                        <button type="button" className="p-2 underline cursor-pointer" onClick={() => setRetry(n => n + 1)}>
                            {current.collection.retry}
                        </button>
                    </div>
                ) : visibleEntries.length === 0 ? (
                    <div className="flex-1 flex flex-col justify-center items-center gap-3 min-h-[400px] text-white/35">
                        <Icon icon="pixelarticons:info-box" className="text-3xl" />
                        <span className="text-xs tracking-widest uppercase">{pageData.sync.empty}</span>
                    </div>
                ) : (
                    <div className="flex-1 overflow-y-auto custom-scrollbar">
                        {visibleEntries.map((tx, i) => {
                            const styles = providerStyles(tx.provider, tx.type)
                            return (
                                <motion.div
                                    key={tx.id}
                                    initial={{ opacity: 0, y: 10 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{ delay: Math.min(i, 10) * 0.02 }}
                                    className="grid grid-cols-12 gap-3 p-4 border-b border-white/5 hover:bg-white/5 transition-colors items-center group"
                                >
                                    <div className="col-span-3 flex flex-col min-w-0">
                                        <span className="text-[11px] text-white/60 tabular-nums truncate">
                                            {tx.date}
                                        </span>
                                        <span className="text-[9px] text-white/30 truncate">{tx.id}</span>
                                    </div>
                                    <div className="col-span-2 flex items-center gap-2 min-w-0">
                                        <div className={`p-1.5 border ${styles.bg} ${styles.color} ${styles.border}`}>
                                            <Icon icon={styles.icon} className="text-xs" />
                                        </div>
                                        <span className={`text-[10px] uppercase truncate ${styles.color}`}>
                                            {tx.provider || tx.type}
                                        </span>
                                    </div>
                                    <div className="col-span-5 flex flex-col min-w-0">
                                        <span className="text-xs text-white/80 group-hover:text-white transition-colors truncate">
                                            {tx.desc}
                                        </span>
                                        <span className="text-[9px] text-white/25 uppercase truncate">
                                            {`${tx.source || pageData.headers.source} / ${tx.status || 'posted'}`}
                                        </span>
                                    </div>
                                    <span
                                        className={`col-span-2 text-xs text-right font-bold tabular-nums break-words ${typeColor(
                                            tx.type,
                                        )}`}
                                    >
                                        {tx.amount}
                                    </span>
                                </motion.div>
                            )
                        })}
                    </div>
                )}
            </div>

            {(offset > 0 || count > visibleEntries.length) && (
                <div className="flex flex-wrap gap-4 justify-center items-center text-xs">
                    <button type="button" className="border border-white/30 p-3 cursor-pointer disabled:opacity-40"
                        disabled={isLoading || !offset}
                        onClick={() => setOffsets(prev => prev.slice(0, -1))}>
                        {current.collection.previousPage}
                    </button>
                    <span role="status" className="tabular-nums">
                        {!isLoading && !failed && visibleEntries.length > 0 ? `${offset + 1}–${end} / ${count}` : '—'}
                    </span>
                    <button type="button" className="border border-white/30 p-3 cursor-pointer disabled:opacity-40"
                        disabled={isLoading || failed || !visibleEntries.length || end >= count}
                        onClick={() => setOffsets(prev => [...prev, end])}>
                        {current.collection.nextPage}
                    </button>
                </div>
            )}

            <div className="text-[10px] text-white/20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <span>
                    {pageData.sync.records}: <span className="tabular-nums">{count}</span>
                </span>
                <span>FILTER: {selectedProvider.toUpperCase()}</span>
                <span>LAST_UPDATE: {syncLastUpdate || '-'}</span>
            </div>

            <Footer current={current} />
        </PageContainer>
    )
}
