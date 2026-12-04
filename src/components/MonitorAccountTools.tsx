import { useState, type FormEvent } from 'react'
import { Icon } from '@iconify/react'
import type { LangData } from '../constants/lang'
import { apiFetch, apiResponseJson } from '../utils/api'

type MembershipLevel = 'free' | 'pro-plus' | 'pro-max'

type Account = {
  email: string
  username: string | null
  pro_level: MembershipLevel
  is_pro: boolean
  pro_expires_at: string | null
  pro_credit_grants_remaining: number
  credits: number
}

type Feedback = { type: 'error' | 'success'; text: string }

const inputClass = 'min-h-12 w-full min-w-0 border border-white/20 bg-black/40 px-3 text-base text-white focus-visible:outline-2 focus-visible:outline-purple-400 disabled:opacity-50'
const buttonClass = 'min-h-12 shrink-0 border border-purple-500/40 bg-purple-500/20 px-4 text-sm font-bold text-purple-300 hover:bg-purple-500/30 focus-visible:outline-2 focus-visible:outline-purple-400 disabled:opacity-50 cursor-pointer'

function toDateTimeLocalValue(iso: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function MonitorAccountTools({ current, onGift }: {
  current: LangData
  onGift: () => void
}) {
  const copy = current.monitor.accountTools
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const [account, setAccount] = useState<Account | null>(null)
  const [selectedLevel, setSelectedLevel] = useState<MembershipLevel>('pro-plus')
  const [expiryValue, setExpiryValue] = useState('')
  const [clearPendingGrants, setClearPendingGrants] = useState(false)
  const [pending, setPending] = useState<'lookup' | 'save' | null>(null)
  const [lookupError, setLookupError] = useState('')
  const [feedback, setFeedback] = useState<Feedback | null>(null)

  function formatLevel(level: MembershipLevel) {
    if (level === 'pro-max') return 'Pro-Max'
    if (level === 'pro-plus') return 'Pro-Plus'
    return copy.levelFree
  }

  function formatExpiry(iso: string | null) {
    if (!iso) return copy.noExpiry
    return new Intl.DateTimeFormat(current.lang, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso))
  }

  function syncFormFromAccount(next: Account) {
    setSelectedLevel(next.is_pro ? next.pro_level : 'pro-plus')
    setExpiryValue(toDateTimeLocalValue(next.pro_expires_at))
    setClearPendingGrants(false)
  }

  async function responseError(response: Response) {
    if (response.status === 404) return copy.accountNotFound
    if (response.status === 401 || response.status === 403) return current.monitor.adminAccessRequired
    const body = await response.json().catch(() => null)
    switch (body?.detail?.code) {
      case 'ambiguous_email': return copy.ambiguousEmail
      case 'expiry_in_past':
      case 'expiry_required': return copy.invalidExpiry
      default: return current.monitor.operationFailed
    }
  }

  async function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return

    const email = String(new FormData(event.currentTarget).get('email')).trim()
    setPending('lookup')
    setAccount(null)
    setLookupError('')
    setFeedback(null)
    try {
      const response = await apiFetch('/api/monitor/users/lookup', {
        method: 'POST',
        body: JSON.stringify({ email }),
        skipGlobalError: true,
      })
      if (response.ok) {
        const found = await apiResponseJson(response) as Account
        setAccount(found)
        syncFormFromAccount(found)
      } else {
        setLookupError(await responseError(response))
      }
    } catch {
      setLookupError(current.monitor.networkError)
    } finally {
      setPending(null)
    }
  }

  async function saveMembership(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!account || pending) return

    let isoExpiry: string | null = null
    if (selectedLevel !== 'free') {
      const input = event.currentTarget.elements.namedItem('expires_at') as HTMLInputElement
      const expiresAt = new Date(expiryValue)
      // A datetime-local control permits wall times skipped by a change in the local offset.
      const wallTime = expiresAt.getTime() - expiresAt.getTimezoneOffset() * 60_000
      if (!expiryValue || wallTime !== input.valueAsNumber || expiresAt.getTime() <= Date.now()) {
        input.setCustomValidity(copy.invalidExpiry)
        input.reportValidity()
        return
      }
      isoExpiry = expiresAt.toISOString()
    }

    setPending('save')
    setFeedback(null)
    try {
      const response = await apiFetch('/api/monitor/users/membership', {
        method: 'POST',
        body: JSON.stringify({
          email: account.email,
          pro_level: selectedLevel,
          expires_at: isoExpiry,
          clear_pending_grants: clearPendingGrants,
        }),
        skipGlobalError: true,
      })
      if (!response.ok) {
        const message = await responseError(response)
        if (response.status === 404) {
          setAccount(null)
          setLookupError(message)
        } else {
          setFeedback({ type: 'error', text: message })
        }
        return
      }

      const updated = await apiResponseJson(response) as Account
      setAccount(updated)
      syncFormFromAccount(updated)
      const successText = updated.pro_level === 'free'
        ? copy.clearedSuccess.replace('{email}', () => updated.email)
        : copy.saveSuccess
            .replace('{level}', () => formatLevel(updated.pro_level))
            .replace('{expiry}', () => formatExpiry(updated.pro_expires_at))
            .replace('{email}', () => updated.email)
      setFeedback({ type: 'success', text: successText })
      onGift()
    } catch {
      setFeedback({ type: 'error', text: current.monitor.networkError })
    } finally {
      setPending(null)
    }
  }

  return (
    <section className="flex items-start gap-3.5 border border-white/10 bg-white/5 p-4 sm:p-5">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center border border-purple-500/30 bg-purple-500/10 text-xl text-purple-400">
        <Icon icon="pixelarticons:calendar-month" aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1">
        <h3 id="monitor-account-tools" className={`m-0 text-sm text-white sm:text-base ${current.fontClass}`}>
          {copy.title}
        </h3>
        <form onSubmit={lookup} method="post" role="search" aria-labelledby="monitor-account-tools" className="mt-3">
          <label htmlFor="monitor-account-email" className="mb-1 block text-xs text-white/70">
            {copy.emailLabel}
          </label>
          <div className="flex max-w-xl flex-col items-start gap-2 sm:flex-row">
            <input
              id="monitor-account-email"
              name="email"
              type="email"
              required
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              disabled={pending !== null}
              className={inputClass}
              onInput={() => {
                setAccount(null)
                setLookupError('')
                setFeedback(null)
              }}
            />
            <button type="submit" disabled={pending !== null} className={buttonClass}>
              {pending === 'lookup' ? copy.lookingUp : copy.lookup}
            </button>
          </div>
        </form>
        <div role="status" className="break-words text-sm">
          {lookupError && <p className="mt-2 text-red-300">{lookupError}</p>}
          {account && (
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border border-white/10 bg-black/30 px-3 py-2 text-xs sm:text-sm">
              <span className="text-white">
                {copy.usernameLabel}: <strong>{account.username?.trim() || copy.noUsername}</strong>
                {' · '}
                <span className="text-white/65">{account.email}</span>
              </span>
              <span className="text-white/75">
                {copy.currentStatusLabel}:{' '}
                <strong className={account.is_pro ? 'text-[#a6df7a]' : 'text-white/80'}>
                  {formatLevel(account.pro_level)}
                </strong>
                {account.is_pro && (
                  <span className="text-white/65"> ({formatExpiry(account.pro_expires_at)})</span>
                )}
              </span>
              <span className="text-white/70">
                Credits: <strong className="text-white">{account.credits}</strong>
                {account.pro_credit_grants_remaining > 0 && (
                  <span className="text-purple-300">
                    {' · '}
                    {copy.pendingGrantsBadge.replace('{count}', String(account.pro_credit_grants_remaining))}
                  </span>
                )}
              </span>
            </div>
          )}
        </div>

        {account && (
          <form onSubmit={saveMembership} method="post" aria-label={copy.saveAction} className="mt-4 border-t border-white/10 pt-4">
            <div className="flex max-w-2xl flex-col gap-3">
              <div>
                <span className="mb-1.5 block text-xs text-white/70">{copy.levelLabel}</span>
                <div className="inline-flex flex-wrap gap-2">
                  {(['pro-plus', 'pro-max', 'free'] as const).map(level => {
                    const active = selectedLevel === level
                    return (
                      <button
                        key={level}
                        type="button"
                        disabled={pending !== null}
                        onClick={() => {
                          setSelectedLevel(level)
                          setFeedback(null)
                        }}
                        className={`px-3 py-2 text-xs font-bold border transition-colors cursor-pointer ${
                          active
                            ? level === 'free'
                              ? 'border-red-400/70 bg-red-500/20 text-red-200'
                              : 'border-purple-400 bg-purple-500/25 text-purple-200'
                            : 'border-white/15 bg-black/30 text-white/65 hover:border-white/30 hover:text-white'
                        }`}
                      >
                        {formatLevel(level)}
                      </button>
                    )
                  })}
                </div>
              </div>

              {selectedLevel !== 'free' ? (
                <div>
                  <label htmlFor="monitor-membership-expiry" className="mb-1 block text-xs text-white/70">
                    {copy.expiryLabel}
                  </label>
                  <div className="flex max-w-xl flex-col items-start gap-2 sm:flex-row">
                    <input
                      id="monitor-membership-expiry"
                      name="expires_at"
                      type="datetime-local"
                      required
                      value={expiryValue}
                      aria-describedby="monitor-membership-time-zone"
                      disabled={pending !== null}
                      className={`${inputClass} scheme-dark`}
                      onChange={event => {
                        event.currentTarget.setCustomValidity('')
                        setExpiryValue(event.target.value)
                        setFeedback(null)
                      }}
                    />
                    <button type="submit" disabled={pending !== null} className={buttonClass}>
                      {pending === 'save' ? copy.saving : copy.saveAction}
                    </button>
                  </div>
                  <p id="monitor-membership-time-zone" className="mt-1 text-xs text-white/65">
                    {copy.localTime.replace('{zone}', () => timeZone)}
                  </p>
                  {account.pro_credit_grants_remaining > 0 && (
                    <label className="mt-2 inline-flex items-center gap-2 text-xs text-white/75 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={clearPendingGrants}
                        disabled={pending !== null}
                        onChange={event => setClearPendingGrants(event.target.checked)}
                        className="accent-purple-400"
                      />
                      <span>
                        {copy.clearPendingGrantsLabel.replace('{count}', String(account.pro_credit_grants_remaining))}
                      </span>
                    </label>
                  )}
                </div>
              ) : (
                <div className="flex flex-col items-start gap-2">
                  <p className="m-0 text-xs text-amber-300/90">{copy.clearMembershipHint}</p>
                  <button
                    type="submit"
                    disabled={pending !== null}
                    className="min-h-12 shrink-0 border border-red-500/40 bg-red-500/20 px-4 text-sm font-bold text-red-200 hover:bg-red-500/30 focus-visible:outline-2 focus-visible:outline-red-400 disabled:opacity-50 cursor-pointer"
                  >
                    {pending === 'save' ? copy.saving : copy.clearAction}
                  </button>
                </div>
              )}
            </div>

            <div role="status" className="break-words text-sm">
              {feedback && (
                <p className={`mt-2 ${feedback.type === 'error' ? 'text-red-300' : 'text-green-400'}`}>
                  {feedback.text}
                </p>
              )}
            </div>
          </form>
        )}
      </div>
    </section>
  )
}
