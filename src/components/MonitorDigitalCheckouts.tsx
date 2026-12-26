import { useCallback, useEffect, useState } from 'react'
import { apiFetch } from '../utils/api'
import { extractApiErrorMessage } from '../utils/apiError'
import { useAuthSession } from '../hooks/useAuthSession'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { useLatestRequest } from '../hooks/useLatestRequest'

type Checkout = {
  purchase_id: string
  user_id: string
  kind: string
  amount_cents: number
  stripe_checkout_session_id: string | null
  reason: string
  created_at: string
  review_history: { admin_id: string; at: string; action: string; note: string }[]
}

type ReviewPage = { items: Checkout[]; total_count: number; page: number }
const pageSize = 10
const button = 'px-3 py-2 border border-white/15 hover:bg-white/10 disabled:opacity-40 text-xs'
const field = 'w-full border border-white/15 bg-black/40 px-3 py-2 text-white text-sm'

export function MonitorDigitalCheckouts({ isZh, onResolved }: { isZh: boolean; onResolved: () => void }) {
  const authSession = useAuthSession()
  const { user } = useCurrentUser()
  const isAdmin = Boolean(authSession && user?.is_admin)
  const requests = useLatestRequest()
  const [data, setData] = useState<ReviewPage | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [authBlockedSession, setAuthBlockedSession] = useState<string | null>(null)
  const failed = isZh ? '无法核对付款，请刷新后重试。' : 'Could not verify payment. Refresh and try again.'
  const canLoad = isAdmin && authBlockedSession !== authSession

  useEffect(() => {
    requests.cancel()
    setAuthBlockedSession(null)
    setData(null)
    setBusy(false)
    setMessage('')
    setError('')
    return () => requests.cancel()
  }, [authSession, isAdmin, requests])

  const load = useCallback(async (page: number) => {
    if (!canLoad) return
    const ticket = requests.begin()
    try {
      const res = await apiFetch(`/api/monitor/digital-checkouts?page=${page}&page_size=${pageSize}`, {
        signal: ticket.signal,
        auth: 'required',
        skipGlobalError: true,
      })
      if (res.status === 401 || res.status === 403) {
        if (ticket.isCurrent()) {
          setAuthBlockedSession(authSession ?? '')
          setData(null)
          setError(failed)
        }
        return
      }
      if (!res.ok) throw new Error()
      const result = await res.json().catch(() => null) as ReviewPage | null
      if (!result) throw new Error()
      if (ticket.isCurrent()) {
        setData(result)
        setError('')
      }
    } catch {
      if (ticket.isCurrent()) setError(failed)
    }
  }, [canLoad, requests, authSession, failed])

  useEffect(() => {
    if (!canLoad) return
    void load(1)
  }, [canLoad, load])

  async function resolve(row: Checkout, action: string, note: string, sessionId: string) {
    if (!canLoad) return
    const question = action === 'retry'
      ? (isZh ? '重新核对 Stripe 并按原订单发放权益？' : 'Recheck Stripe and fulfill the original purchase?')
      : action === 'no_session'
        ? (isZh ? '已在 Stripe 人工确认不存在会话和付款，并记录核对依据？' : 'Have you independently confirmed no session or payment in Stripe and documented the check?')
        : (isZh ? '核对 Stripe 终态并结案？此操作不会发起退款。' : 'Verify final status and close? This does not initiate a refund.')
    if (busy || !window.confirm(question)) return
    requests.cancel()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const res = await apiFetch(`/api/monitor/digital-checkouts/${encodeURIComponent(row.purchase_id)}/resolve`, {
        method: 'POST',
        auth: 'required',
        skipGlobalError: true,
        body: JSON.stringify({ action, note, session_id: sessionId || undefined }),
      })
      const result = await res.json().catch(() => null)
      if (res.status === 401 || res.status === 403) {
        setAuthBlockedSession(authSession ?? '')
        setData(null)
        setError(extractApiErrorMessage(result?.detail, failed))
        return
      }
      if (!res.ok) {
        setError(extractApiErrorMessage(result?.detail, failed))
        return
      }
      setMessage(`${row.purchase_id} · ${result?.state ?? ''}`)
      onResolved()
      const page = data?.page ?? 1
      await load(data?.items.length === 1 && page > 1 ? page - 1 : page)
    } catch {
      setError(failed)
    } finally {
      setBusy(false)
    }
  }

  if (!isAdmin) return null

  return (
    <section className="bg-white/5 border border-white/10 p-4 sm:p-6 flex flex-col gap-3 text-white">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold">{isZh ? '数字订单人工复核' : 'Digital checkout reviews'} · {data?.total_count ?? '…'}</h2>
        <button type="button" className={button} disabled={busy || !canLoad} onClick={() => load(data?.page ?? 1)}>
          {isZh ? '刷新复核列表' : 'Refresh reviews'}
        </button>
      </div>
      {message && <p role="status" className="text-xs text-green-300 break-all">{message}</p>}
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      {data?.items.map(row => (
        <ReviewRow key={row.purchase_id} row={row} isZh={isZh} busy={busy} resolve={resolve} />
      ))}
      {data && (data.page > 1 || data.total_count > pageSize) && (
        <div className="flex items-center gap-3 text-xs">
          <button className={button} disabled={busy || data.page === 1} onClick={() => load(data.page - 1)}>{isZh ? '上一页' : 'Previous'}</button>
          {data.page}
          <button className={button} disabled={busy || data.page * pageSize >= data.total_count} onClick={() => load(data.page + 1)}>{isZh ? '下一页' : 'Next'}</button>
        </div>
      )}
    </section>
  )
}

type RowProps = {
  row: Checkout
  isZh: boolean
  busy: boolean
  resolve: (row: Checkout, action: string, note: string, sessionId: string) => void
}

function ReviewRow({ row, isZh, busy, resolve }: RowProps) {
  const [action, setAction] = useState('')
  const [note, setNote] = useState('')
  const [session, setSession] = useState('')
  const missing = !row.stripe_checkout_session_id && action !== 'no_session'
  return (
    <form className="grid gap-3 border-t border-white/10 pt-3 text-xs" onSubmit={event => {
      event.preventDefault()
      resolve(row, action, note.trim(), missing ? session.trim() : '')
    }}>
      <div className="flex flex-wrap gap-3">
        <strong>{row.kind} · USD {(row.amount_cents / 100).toFixed(2)}</strong>
        <span className="text-amber-300">{row.reason}</span>
        <time dateTime={row.created_at}>{new Date(row.created_at).toLocaleString()}</time>
      </div>
      <div className="break-all font-mono text-white/70">
        {row.purchase_id} · {row.user_id} · {row.stripe_checkout_session_id ?? (isZh ? '无会话编号' : 'No session ID')}
      </div>
      {row.review_history.map(item => <p key={item.at} className="break-words">{item.at} · {item.admin_id} · {item.action} · {item.note}</p>)}
      <fieldset disabled={busy} className="flex flex-col gap-2 sm:flex-row">
        <select required className={field} aria-label={isZh ? '复核操作' : 'Review action'} value={action} onChange={e => setAction(e.target.value)}>
          <option value="">{isZh ? '选择复核操作' : 'Choose an action'}</option>
          <option value="retry">{isZh ? '核验并重试发放' : 'Verify and retry fulfillment'}</option>
          <option value="close">{isZh ? '核验已退款、拒付败诉或未付款关闭' : 'Verify refund, lost dispute or closed unpaid session'}</option>
          {!row.stripe_checkout_session_id && row.reason === 'create_outcome_unknown' && (
            <option value="no_session">{isZh ? '人工确认无会话和付款' : 'Confirmed no session or payment'}</option>
          )}
        </select>
        {missing && <input required maxLength={120} className={field} aria-label="Stripe session ID" placeholder="cs_…" value={session} onChange={e => setSession(e.target.value)} />}
        <input required maxLength={500} className={field} aria-label={isZh ? '核对依据' : 'Review note'} placeholder={isZh ? '核对依据或工单号' : 'Evidence or case reference'} value={note} onChange={e => setNote(e.target.value)} />
        <button type="submit" className={button + ' whitespace-nowrap text-amber-300'} disabled={!action || note.trim().length < 3 || (missing && !session.trim())}>
          {isZh ? '提交复核' : 'Submit review'}
        </button>
      </fieldset>
    </form>
  )
}
