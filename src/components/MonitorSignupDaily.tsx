import { useEffect, useState } from 'react'
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { apiFetch, apiResponseJson } from '../utils/api'

interface SignupDay {
    date: string
    signups: number
    covered: number
    unique_ips: number
    unknown: number
    duplicates: number
    ips_3plus: number
    ips_5plus: number
    max_per_ip: number
    partial: boolean
}

interface DailyReport {
    as_of: string
    days: number
    timezone: 'Asia/Shanghai'
    rows: SignupDay[]
}

const beijing = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})

function validDay(row: SignupDay) {
    return row && typeof row.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.date)
        && new Date(row.date).toISOString().slice(0, 10) === row.date && typeof row.partial === 'boolean'
        && [row.signups, row.covered, row.unique_ips, row.unknown, row.duplicates, row.ips_3plus, row.ips_5plus, row.max_per_ip]
            .every(n => Number.isSafeInteger(n) && n >= 0)
        && row.signups === row.covered + row.unknown && row.covered === row.unique_ips + row.duplicates
        && row.ips_5plus <= row.ips_3plus && row.ips_3plus <= row.unique_ips && row.max_per_ip <= row.covered
}

function ratio(row: SignupDay) {
    return row.covered ? (row.duplicates / row.covered * 100).toFixed(1) + '%' : '—'
}

// A day with missing addresses only has no measurable IP distribution.
function measurable(row: SignupDay) {
    return !row.signups || row.covered > 0
}

function cells(row: SignupDay) {
    const observed = (value: number) => measurable(row) ? value : '—'
    return [row.signups, observed(row.unique_ips), observed(row.duplicates), ratio(row), row.covered, row.unknown,
        observed(row.ips_3plus), observed(row.ips_5plus), observed(row.max_per_ip)]
}

function SignupReport({ data, isZh }: { data: DailyReport, isZh: boolean }) {
    const { rows } = data
    const latest = rows[rows.length - 1]
    const columns = isZh
        ? ['日期', '新增账号', '独立注册 IP', '同 IP 多出', '重复占比', '有效 IP 注册', '未知 IP 注册', '注册 ≥3 的 IP', '注册 ≥5 的 IP', '单 IP 最多注册']
        : ['Date', 'Signups', 'Unique IPs', 'Extra signups', 'Repeat rate', 'With IP', 'Unknown IP', 'IPs with ≥3', 'IPs with ≥5', 'Max per IP']
    const partial = isZh ? '部分时段' : 'Partial'
    const stamp = beijing.format(new Date(data.as_of))
    const summary = cells(latest).slice(0, 4)
    const trend = rows.map(row => ({
        label: row.date + (row.partial ? ' · ' + partial : ''),
        signups: row.signups, unique: measurable(row) ? row.unique_ips : null,
    }))
    return <>
        <div className="flex flex-wrap justify-between gap-2 text-xs text-white/75">
            <span>{isZh ? '最近记录' : 'Latest day'} <time dateTime={latest.date}>{latest.date}</time>
                {latest.partial && <span className="ml-2 text-amber-300">{partial}</span>}
            </span>
            <span>{isZh ? '截至' : 'As of'} <time dateTime={data.as_of}>{stamp}</time> UTC+8</span>
        </div>
        <dl className="grid grid-cols-2 gap-px bg-white/10 sm:grid-cols-4">
            {summary.map((value, i) => (
                <div key={columns[i+1]} className="bg-[#161a20] p-3">
                    <dt className="text-xs text-white/80">{columns[i+1]}</dt>
                    <dd className={'mt-1 text-xl font-bold tabular-nums ' + (i === 0 ? 'text-sky-300' : i === 1 ? 'text-emerald-300' : 'text-white')}>
                        {value}
                    </dd>
                </div>
            ))}
        </dl>
        <figure>
            <figcaption className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
                <span className="flex items-center gap-2"><span className="h-3 w-2 bg-sky-400/80" />{columns[1]}</span>
                <span className="flex items-center gap-2"><span className="h-0.5 w-4 bg-emerald-300" />{columns[2]}</span>
                <span className="text-white/70">{isZh ? '只显示有记录的日期，* 表示部分时段' : 'Recorded days only. * marks a partial day.'}</span>
            </figcaption>
            <div className="h-48 min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={trend} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
                        <CartesianGrid vertical={false} stroke="#ffffff22" strokeDasharray="3 3" />
                        <XAxis dataKey="label" fontSize={11} stroke="#ffffffb3" minTickGap={20} tickLine={false}
                            tickFormatter={label => label.slice(5, 10) + (label.length > 10 ? '*' : '')} />
                        <YAxis width={40} fontSize={11} stroke="#ffffffb3" tickLine={false} axisLine={false} allowDecimals={false} />
                        <Tooltip cursor={{ fill: '#ffffff0a' }} contentStyle={{ backgroundColor: '#161a20', border: '1px solid #444', fontSize: '12px' }} />
                        <Bar dataKey="signups" name={columns[1]} fill="#7dd3fc" fillOpacity={0.65} maxBarSize={48} isAnimationActive={false} />
                        <Line dataKey="unique" name={columns[2]} stroke="#6ee7b7" strokeWidth={2} dot={{ r: rows.length > 30 ? 1 : 3, fill: '#101820' }}
                            isAnimationActive={false} />
                    </ComposedChart>
                </ResponsiveContainer>
            </div>
        </figure>
        <p className="text-xs text-white/70 lg:hidden">{isZh ? '左右滑动表格查看全部指标' : 'Scroll sideways to see all columns.'}</p>
        <div className="max-h-80 overflow-auto custom-scrollbar border border-white/10" role="region" tabIndex={0} aria-labelledby="signup-table-caption">
            <table className="w-full border-separate border-spacing-0 whitespace-nowrap text-right text-xs tabular-nums">
                <caption id="signup-table-caption" className="sr-only">{isZh ? '每日注册明细，按北京时间倒序' : 'Daily signups, latest Beijing date first'}</caption>
                <thead className="sticky top-0 z-10 bg-[#222832]">
                    <tr>{columns.map(col => <th scope="col" key={col} className="p-2 first:sticky first:left-0 first:bg-[#222832] first:text-left">{col}</th>)}</tr>
                </thead>
                <tbody>{[...rows].reverse().map(row => (
                    <tr key={row.date} className="hover:bg-white/5">
                        <th scope="row" className="sticky left-0 border-t border-white/10 bg-[#161a20] p-2 text-left font-normal">
                            <time dateTime={row.date}>{row.date}</time>
                            {row.partial && <span className="block text-amber-300">{partial}</span>}
                        </th>
                        {cells(row).map((value, i) => (
                            <td key={columns[i+1]} className="border-t border-white/10 p-2 first-of-type:text-sky-300 nth-[3]:text-emerald-300">
                                {value}
                            </td>
                        ))}
                    </tr>
                ))}</tbody>
            </table>
        </div>
        <p className="text-xs leading-relaxed text-white/75">{isZh
            ? '仅统计非管理员首次建号。每个 IP 每天从第二个账号起计入多出数。重复占比 = 多出数 ÷ 有效 IP 注册数。破折号表示无法计算。每日独立 IP 数不能跨日相加。'
            : 'Only new non-admin accounts count. The repeat rate divides extra signups after the first per IP by signups with a valid IP. A dash means unavailable. Unique IPs reset daily and cannot be summed across days.'}</p>
    </>
}

export function MonitorSignupDaily({ days, isZh }: { days: number, isZh: boolean }) {
    const [result, setResult] = useState<DailyReport | 'error' | null>(null)
    useEffect(() => {
        const controller = new AbortController()
        const signal = controller.signal
        void apiFetch('/api/monitor/signup-daily?days=' + days, {
            auth: 'required', signal, cache: 'no-store', skipGlobalError: true,
        }).then(async response => {
            if (!response.ok) throw new Error('Daily metrics unavailable')
            const data: DailyReport = await apiResponseJson(response)
            if (data.days !== days || data.timezone !== 'Asia/Shanghai' || typeof data.as_of !== 'string' || !Number.isFinite(Date.parse(data.as_of))
                || !Array.isArray(data.rows) || data.rows.length > days || !data.rows.every(validDay)
                || new Set(data.rows.map(row => row.date)).size !== data.rows.length) {
                throw new Error('Invalid daily metrics')
            }
            if (!signal.aborted) setResult({ ...data, rows: [...data.rows].sort((a, b) => a.date.localeCompare(b.date)) })
        }).catch(() => { if (!signal.aborted) setResult('error') })
        return () => controller.abort()
    }, [days])

    return <section id="signup-daily" className="min-w-0 space-y-3 border-t border-white/15 pt-4">
        <h3 className="text-base font-bold">{isZh ? '每日注册与独立 IP（北京时间）' : 'Daily signups and unique IPs (Beijing time)'}</h3>
        {!result ? <p className="text-sm">{isZh ? '正在读取每日注册数据…' : 'Loading daily signups…'}</p>
            : result === 'error' ? <p className="text-sm text-amber-300" role="status">{isZh
                ? '每日注册数据暂不可用，请稍后刷新。' : 'Daily signup data is unavailable. Try refreshing.'}</p>
            : !result.rows.length ? <p role="status" className="text-sm">{isZh
                ? '所选时段暂无每日注册记录。未采集的日期不计为零。' : 'No daily records for this period. Missing days do not count as zero.'}</p>
            : <SignupReport data={result} isZh={isZh} />}
        <p className="text-xs leading-relaxed text-white/75">{isZh
            ? '共享网络可能让多人使用同一 IP，仅凭这一点无法判断是否为小号。先观察 7 天，注册和免费积分发放规则不变。'
            : 'People can share an IP. This alone cannot establish multiple accounts per person. The initial 7-day review leaves registration and free credits unchanged.'}</p>
    </section>
}
