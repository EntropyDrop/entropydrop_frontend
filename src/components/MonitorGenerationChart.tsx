import { Icon } from '@iconify/react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { LangData } from '../constants/lang'

export interface GenerationCounts {
  gen_regular: number
  gen_pro: number
  gen_pet?: number
}

interface Props {
  current: LangData
  data: GenerationCounts[]
  hourly?: boolean
  showPets: boolean
}

export function MonitorGenerationChart({ current, data, hourly = false, showPets }: Props) {
  const isZh = current.lang === 'zh-hans'
  const axis = hourly ? 'time' : 'date'
  const title = hourly
    ? (isZh ? '每小时生成量（近 24 小时）' : 'Hourly Generations (Last 24h)')
    : (isZh ? '每日生成量（近 7 天）' : 'Daily Generations (7 Days)')
  const series = [
    { key: 'gen_regular', label: isZh ? '普通皮肤' : 'Free skins', color: '#60a5fa' },
    { key: 'gen_pro', label: isZh ? 'Pro 皮肤' : 'Pro skins', color: '#34d399' },
    { key: 'gen_pet', label: current.nav.pet, color: '#fbbf24' },
  ] as const
  const totals = series.filter(s => s.key !== 'gen_pet' || showPets).map(s => ({
    ...s, count: data.reduce((sum, row) => sum + (row[s.key] ?? 0), 0),
  }))

  return (
    <div className={`bg-white/5 border border-white/10 p-4 flex flex-col gap-3 shrink-0 min-w-0 ${hourly ? 'h-[250px]' : 'h-[300px]'}`}>
      <h3 className={`text-white/60 text-sm m-0 flex items-center gap-2 ${current.fontClass}`}>
        <Icon icon={hourly ? 'pixelarticons:loader' : 'pixelarticons:image'} />
        {title}
      </h3>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums">
        <span>{isZh ? '合计' : 'Total'} {totals.reduce((sum, s) => sum + s.count, 0)}</span>
        {totals.map(s => (
          <span key={s.key} style={{ color: s.color }}>{s.label} {s.count}</span>
        ))}
      </div>
      <div className="flex-1 min-h-0">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data}>
            <defs>
              {totals.map(s => (
                <linearGradient key={s.key} id={`${axis}-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={s.color} stopOpacity={0.3} />
                  <stop offset="95%" stopColor={s.color} stopOpacity={0} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="#ffffff10" vertical={false} />
            <XAxis dataKey={axis} stroke="#ffffff80" fontSize={10} tickLine={false} axisLine={false} />
            <YAxis width={40} allowDecimals={false} stroke="#ffffff80" fontSize={10} tickLine={false} axisLine={false} />
            <Tooltip contentStyle={{ backgroundColor: '#1a1a1a', border: '1px solid #333', fontSize: '11px' }} />
            {totals.map(s => (
              <Area
                key={s.key}
                type={hourly ? 'stepAfter' : 'monotone'}
                dataKey={s.key}
                name={s.label}
                stroke={s.color}
                fillOpacity={1}
                fill={`url(#${axis}-${s.key})`}
                strokeWidth={2}
                isAnimationActive={false}
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
