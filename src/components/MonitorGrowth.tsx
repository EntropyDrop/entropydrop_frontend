import { useEffect, useState } from 'react'
import { apiFetch } from '../utils/api'
import { MonitorSignupDaily } from './MonitorSignupDaily'

interface Counts {
    signups: number
    generated: number
    paid_signups: number
    d1_eligible: number
    d1_retained: number
    d7_eligible: number
    d7_retained: number
    payers: number
    orders: number
    gross_cents: number
    refund_cents: number
    disputed_orders: number
    unknown_refund_orders: number
}

interface Growth {
    days: number
    as_of: string
    totals: Counts
    channels: (Counts & { source: string })[]
}

const pct = (count: number, total: number) => total ? (count / total * 100).toFixed(1) + '%' : '—'
const fraction = (count: number, total: number) => total ? pct(count, total) + ' (' + count + '/' + total + ')' : '—'
const usd = (cents: number) => '$' + (cents / 100).toFixed(2)

export function MonitorGrowth({ isZh }: { isZh: boolean }) {
    useEffect(() => {
        const scroll = () => {
            if (window.location.hash === '#growth') document.getElementById('growth')?.scrollIntoView?.({ block: 'start' })
        }
        scroll()
        window.addEventListener('hashchange', scroll)
        return () => window.removeEventListener('hashchange', scroll)
    }, [])
    const [days, setDays] = useState(30)
    const [retry, setRetry] = useState(0)
    const [result, setResult] = useState<Growth | 'error' | null>(null)
    useEffect(() => {
        const controller = new AbortController()
        const signal = controller.signal
        void apiFetch('/api/monitor/growth-stats?days=' + days, {
            auth: 'required', signal, cache: 'no-store', skipGlobalError: true,
        }).then(async response => {
            if (!response.ok) throw new Error('Metrics unavailable')
            const data: Growth = await response.json()
            if (!signal.aborted) setResult(data.days === days && data.totals && Array.isArray(data.channels) ? data : 'error')
        }).catch(() => { if (!signal.aborted) setResult('error') })
        return () => controller.abort()
    }, [days, retry])
    const columns = isZh
        ? ['首次来源','注册','首次生成','新客付费','D1 留存','D7 留存','付费人数','订单','实收 USD','退款 USD','争议订单']
        : ['First source','Signups','Generated','New payers','D1 retention','D7 retention','Payers','Orders','Gross USD','Refunds USD','Disputes']
    function row(source: string, c: Counts, total = false) {
        const label = isZh && source === 'direct' ? '直接访问' : isZh && source === 'unattributed' ? '未归因'
            : isZh && source === 'other' ? '其他' : source
        return <tr key={source} className={total ? 'bg-green-400/10 text-green-300 font-bold' : 'border-t border-white/10 text-white/85'}>
            <th className="p-2 text-left" scope="row">{label}</th>
            {[c.signups, fraction(c.generated, c.signups), fraction(c.paid_signups, c.signups),
                fraction(c.d1_retained, c.d1_eligible), fraction(c.d7_retained, c.d7_eligible), c.payers, c.orders,
                usd(c.gross_cents), (c.unknown_refund_orders ? '≥ ' : '') + usd(c.refund_cents), c.disputed_orders]
                .map((value, i) => <td key={columns[i+1]} className="p-2">{value}</td>)}
        </tr>
    }
    return <section id="growth" aria-labelledby="growth-heading" className="scroll-mt-20 min-w-0 border border-white/15 bg-black/25 p-4 space-y-3">
        <div className="flex items-center gap-3 flex-wrap">
            <h2 id="growth-heading" className="text-base font-bold mr-auto">{isZh ? '渠道、留存与数字订单' : 'Acquisition, retention and digital orders'}</h2>
            <select className="bg-black text-sm border border-white/30 p-2" aria-label={isZh ? '统计周期' : 'Date range'}
                value={days} onChange={event => { setResult(null); setDays(Number(event.target.value)) }}>
                {[1,7,30,90].map(n => <option key={n} value={n}>{n === 1 ? isZh ? '今天' : 'Today' : isZh ? '近 ' + n + ' 天' : 'Last ' + n + ' days'}</option>)}
            </select>
            <button type="button" className="border border-white/30 px-3 py-2 text-sm hover:bg-white/10 disabled:opacity-50" disabled={!result}
                onClick={() => { setResult(null); setRetry(n => n+1) }}>{isZh ? '刷新' : 'Refresh'}</button>
        </div>
        {!result ? <div role="status">{isZh ? '加载中…' : 'Loading…'}</div> : result === 'error'
            ? <div role="alert" className="text-amber-300">{isZh ? '统计暂不可用，请稍后刷新。' : 'Growth metrics are unavailable. Try refreshing.'}</div>
            : <>
                <div className="overflow-x-auto" tabIndex={0} role="region" aria-labelledby="growth-heading">
                    <table className="w-full text-right text-xs tabular-nums whitespace-nowrap">
                        <caption className="text-left text-white/65 pb-2">{isZh ? '截至 ' : 'As of '}{new Date(result.as_of).toISOString().slice(0,16).replace('T',' ')} UTC</caption>
                        <thead><tr>{columns.map(col => <th scope="col" key={col} className="first:text-left p-2">{col}</th>)}</tr></thead>
                        <tbody>{row(isZh ? '合计' : 'Total', result.totals, true)}
                            {result.channels.map(c => row(c.source, c))}</tbody>
                    </table>
                </div>
                <p className="text-xs leading-relaxed text-white/70">{isZh
                    ? '按 UTC 自然日统计，排除管理员。首次生成和新客付费以期内注册账号为分母，生成包含皮肤和照片宠物。D1、D7 仅统计注册当天有来源记录且对应回访日已结束的账号。破折号表示暂无符合条件的账号。'
                    : 'UTC calendar days, excluding admins. Generation (skin or photo pet) and first payment rates use signups in this period. D1 and D7 include only accounts observed on signup day whose return day has ended. A dash means no eligible accounts.'}</p>
                <p className="text-xs leading-relaxed text-white/70">{isZh
                    ? '付费人数和订单按期内付款统计，含老用户。实收含税，退款为这些订单截至目前已成功退款的金额。≥ 表示部分历史退款金额缺失。未归因包含历史账号和未记录来源的账号。'
                    : 'Payers and digital orders include existing customers who paid in this period. Gross includes tax. Refunds include successful refunds on those orders to date. ≥ marks incomplete historical refund amounts. Unattributed includes older accounts and missing sources.'}</p>
            </>}
        <MonitorSignupDaily key={days + '-' + retry} days={days} isZh={isZh} />
    </section>
}
