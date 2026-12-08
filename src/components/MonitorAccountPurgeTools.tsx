import { useEffect, useId, useRef, useState } from 'react'
import { Icon } from '@iconify/react'
import type { LangData } from '../constants/lang'
import { apiFetch } from '../utils/api'

type DeletionBlocker = {
  code: string
  count: number
  message?: string
}

type PurgeFeedback = {
  type: 'success' | 'error'
  text: string
  blockers?: DeletionBlocker[]
}

type ConfirmAction = {
  kind: 'freeze' | 'delete'
  email: string
}

type FrozenNotice = {
  email: string
  deletion_frozen_at: string | null
}

function formatBlockerLabel(blocker: DeletionBlocker, isZh: boolean): string {
  const n = blocker.count
  switch (blocker.code) {
    case 'running_tasks':
      return isZh ? `正在运行的生成任务：${n} 个` : `Running generation task(s): ${n}`
    case 'queued_tasks':
      return isZh ? `排队中的生成任务：${n} 个` : `Queued generation task(s): ${n}`
    case 'redis_active_jobs':
      return isZh ? `Redis 活跃队列任务：${n} 个` : `Active Redis queue job(s): ${n}`
    case 'withdrawing_assets':
      return isZh ? `撤回中资产：${n} 项` : `Asset withdrawal(s) in progress: ${n}`
    case 'unsettled_orders':
      return isZh ? `未结算/进行中订单：${n} 笔` : `Unsettled/active order(s): ${n}`
    case 'space_credit_authorizations':
      return isZh ? `Space 信用授权记录 (RESTRICT)：${n} 条` : `Space credit authorization(s) (RESTRICT): ${n}`
    case 'space_credit_reservations':
      return isZh ? `Space 信用预占记录 (RESTRICT)：${n} 条` : `Space credit reservation(s) (RESTRICT): ${n}`
    case 'space_worlds':
      return isZh ? `名下 Space 世界 (RESTRICT)：${n} 个` : `Owned Space world(s) (RESTRICT): ${n}`
    case 'space_world_entities':
      return isZh ? `名下 Space 实体 (RESTRICT)：${n} 个` : `Owned Space entity record(s) (RESTRICT): ${n}`
    default:
      return blocker.message || `${blocker.code}: ${n}`
  }
}

function parseErrorFeedback(
  status: number,
  body: { detail?: string | { code?: string; message?: string; blockers?: DeletionBlocker[] } } | null,
  action: 'freeze' | 'unfreeze' | 'delete',
  isZh: boolean,
  current: LangData,
): PurgeFeedback {
  if (status === 404) {
    return {
      type: 'error',
      text: isZh ? '未找到该邮箱对应的账号。' : 'No account was found for that email.',
    }
  }
  if (status === 401 || status === 403) {
    return {
      type: 'error',
      text: current.monitor.adminAccessRequired,
    }
  }

  const detail = body?.detail
  if (detail && typeof detail === 'object') {
    switch (detail.code) {
      case 'ambiguous_email':
        return {
          type: 'error',
          text: isZh
            ? '检测到多个账号匹配该邮箱，已中止操作，请人工核查数据库。'
            : 'Multiple accounts match this email. Action aborted for manual review.',
        }
      case 'cannot_delete_self':
        return {
          type: 'error',
          text: isZh
            ? '不能冻结或删除当前登录的管理员账号。'
            : 'Cannot freeze or delete the currently signed-in admin account.',
        }
      case 'cannot_delete_admin':
        return {
          type: 'error',
          text: isZh
            ? '不能冻结或删除管理员账号。'
            : 'Cannot freeze or delete an administrator account.',
        }
      case 'freeze_required':
        return {
          type: 'error',
          text: isZh
            ? '该账号尚未进入预备删除冻结状态，请先点击「冻结」完成前置检查并禁止写入，再执行删除。'
            : 'Account is not frozen yet. Click FREEZE to run pre-checks and disable writes before deleting.',
        }
      case 'deletion_blocked':
        return {
          type: 'error',
          text:
            action === 'freeze'
              ? isZh
                ? '前置检查未通过，无法进入预备删除冻结状态，请先处理以下阻塞项：'
                : 'Pre-freeze check failed. Resolve the following blocking items first:'
              : isZh
                ? '删除前复查未通过，存在阻塞项，已中止删除：'
                : 'Pre-deletion check failed. Deletion aborted due to blocking items:',
          blockers: Array.isArray(detail.blockers) ? detail.blockers : undefined,
        }
      default:
        if (detail.message) {
          return { type: 'error', text: detail.message }
        }
    }
  }

  if (typeof detail === 'string' && detail.trim()) {
    return { type: 'error', text: detail }
  }

  if (action === 'freeze') {
    return {
      type: 'error',
      text: isZh ? `冻结账号失败（HTTP ${status}）` : `Failed to freeze account (HTTP ${status})`,
    }
  }
  if (action === 'unfreeze') {
    return {
      type: 'error',
      text: isZh ? `解除冻结失败（HTTP ${status}）` : `Failed to unfreeze account (HTTP ${status})`,
    }
  }
  return {
    type: 'error',
    text: current.monitor.deleteUserFailed + status,
  }
}

export function MonitorAccountPurgeTools({
  current,
  isZh,
  onMutated,
}: {
  current: LangData
  isZh: boolean
  onMutated: () => void
}) {
  const emailInputId = useId()
  const dialogTitleId = useId()
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null)

  const [emailInput, setEmailInput] = useState('')
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null)
  const [pending, setPending] = useState<'freeze' | 'unfreeze' | 'delete' | null>(null)
  const [feedback, setFeedback] = useState<PurgeFeedback | null>(null)
  const [frozenNotice, setFrozenNotice] = useState<FrozenNotice | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (confirmAction) {
      cancelButtonRef.current?.setAttribute('autofocus', '')
      if (!dialog.open && typeof dialog.showModal === 'function') {
        dialog.showModal()
      }
      cancelButtonRef.current?.focus()
    } else if (dialog.open && typeof dialog.close === 'function') {
      dialog.close()
    }
  }, [confirmAction])

  function closeDialog() {
    if (pending !== null) return
    setConfirmAction(null)
  }

  async function executeFreeze(email: string) {
    setPending('freeze')
    setFeedback(null)
    try {
      const response = await apiFetch('/api/monitor/users/freeze', {
        method: 'POST',
        body: JSON.stringify({ email }),
        skipGlobalError: true,
      })
      const body = await response.json().catch(() => null)
      if (response.ok) {
        const resolvedEmail = body?.email || email
        setFrozenNotice({
          email: resolvedEmail,
          deletion_frozen_at: body?.deletion_frozen_at ?? null,
        })
        setFeedback({
          type: 'success',
          text: body?.already_frozen
            ? isZh
              ? `账号 ${resolvedEmail} 已处于预备删除冻结状态（禁止写入），可执行删除。`
              : `Account ${resolvedEmail} is already frozen (writes disabled) and ready for deletion.`
            : isZh
              ? `账号 ${resolvedEmail} 已通过前置检查并进入预备删除冻结状态（已禁止写入并吊销登录态），现在可以执行删除。`
              : `Account ${resolvedEmail} passed pre-checks and is now frozen (writes disabled & sessions revoked). You may now purge it.`,
        })
        onMutated()
      } else {
        setFeedback(parseErrorFeedback(response.status, body, 'freeze', isZh, current))
      }
    } catch {
      setFeedback({ type: 'error', text: current.monitor.networkError })
    } finally {
      setPending(null)
      setConfirmAction(null)
    }
  }

  async function executeUnfreeze(email: string) {
    setPending('unfreeze')
    setFeedback(null)
    try {
      const response = await apiFetch('/api/monitor/users/unfreeze', {
        method: 'POST',
        body: JSON.stringify({ email }),
        skipGlobalError: true,
      })
      const body = await response.json().catch(() => null)
      if (response.ok) {
        const resolvedEmail = body?.email || email
        setFrozenNotice(null)
        setFeedback({
          type: 'success',
          text: isZh
            ? `已解除账号 ${resolvedEmail} 的预备删除冻结状态。`
            : `Account ${resolvedEmail} has been unfrozen.`,
        })
        onMutated()
      } else {
        setFeedback(parseErrorFeedback(response.status, body, 'unfreeze', isZh, current))
      }
    } catch {
      setFeedback({ type: 'error', text: current.monitor.networkError })
    } finally {
      setPending(null)
    }
  }

  async function executeDelete(email: string) {
    setPending('delete')
    setFeedback(null)
    try {
      const response = await apiFetch(`/api/monitor/users/by-email?email=${encodeURIComponent(email)}`, {
        method: 'DELETE',
        skipGlobalError: true,
      })
      const body = await response.json().catch(() => null)
      if (response.ok) {
        setFeedback({
          type: 'success',
          text: current.monitor.deleteUserSuccess.replace('{email}', email),
        })
        setEmailInput('')
        setFrozenNotice(null)
        onMutated()
      } else {
        setFeedback(parseErrorFeedback(response.status, body, 'delete', isZh, current))
      }
    } catch {
      setFeedback({ type: 'error', text: current.monitor.networkError })
    } finally {
      setPending(null)
      setConfirmAction(null)
    }
  }

  const trimmedEmail = emailInput.trim()
  const isCurrentEmailFrozen =
    frozenNotice !== null &&
    trimmedEmail.length > 0 &&
    frozenNotice.email.toLowerCase() === trimmedEmail.toLowerCase()

  return (
    <section className="bg-red-500/5 border border-red-500/20 p-4 sm:p-5 flex flex-col gap-3 animate-in fade-in slide-in-from-top-2 duration-300">
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 flex-1 w-full">
          <div className="w-10 h-10 border flex items-center justify-center text-xl bg-red-500/10 border-red-500/30 text-red-400 shrink-0">
            <Icon icon="pixelarticons:shield-attention" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-0.5">
            <h3 className={`text-red-400 text-sm sm:text-base m-0 flex items-center gap-2 ${current.fontClass}`}>
              {isZh ? '账号紧急删除工具 (Admin)' : 'Emergency User Account Purge (Admin)'}
            </h3>
            <p className="text-white/50 text-[10px] sm:text-xs font-mono">
              {isZh
                ? '安全两步删除：先点击「冻结」完成无运行/排队任务、无撤回中资产、无未结算订单及 Space 依赖检查并禁止写入，再点击「删除」彻底清除'
                : 'Safe 2-step purge: click FREEZE first to verify no active tasks/withdrawals/unsettled orders/Space dependencies and disable writes, then click PURGE'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto shrink-0 self-end md:self-auto">
          <label htmlFor={emailInputId} className="sr-only">
            {isZh ? '待冻结或删除的用户邮箱' : 'User email to freeze or delete'}
          </label>
          <input
            id={emailInputId}
            type="email"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder={isZh ? '输入邮箱 (如: user@example.com)' : 'Enter User Email...'}
            value={emailInput}
            disabled={pending !== null}
            onChange={(e) => {
              setEmailInput(e.target.value.trim())
              setFeedback(null)
            }}
            className="flex-1 min-w-[200px] min-h-9 px-3 bg-black/60 border border-white/15 text-white font-mono text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 transition-colors placeholder:text-white/30 disabled:opacity-50"
          />
          <button
            type="button"
            onClick={() => {
              if (!trimmedEmail) return
              setConfirmAction({ kind: 'freeze', email: trimmedEmail })
            }}
            disabled={!trimmedEmail || pending !== null}
            className="min-h-9 px-4 bg-amber-950/40 border border-amber-500/40 text-amber-300 hover:bg-amber-500/20 hover:border-amber-400 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 text-xs font-bold font-mono uppercase tracking-wider transition-all disabled:opacity-30 disabled:pointer-events-none active:scale-95 cursor-pointer flex items-center gap-1.5"
          >
            <Icon icon="pixelarticons:lock" aria-hidden="true" />
            {pending === 'freeze' ? (isZh ? '冻结中...' : 'FREEZING...') : isZh ? '冻结' : 'FREEZE'}
          </button>
          <button
            type="button"
            onClick={() => {
              if (!trimmedEmail) return
              setConfirmAction({ kind: 'delete', email: trimmedEmail })
            }}
            disabled={!trimmedEmail || pending !== null}
            className="min-h-9 px-4 bg-red-950/40 border border-red-500/30 text-red-400 hover:bg-red-500/20 hover:border-red-500 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400 text-xs font-bold font-mono uppercase tracking-wider transition-all disabled:opacity-30 disabled:pointer-events-none active:scale-95 cursor-pointer flex items-center gap-1.5"
          >
            <Icon icon="pixelarticons:trash" aria-hidden="true" />
            {pending === 'delete' ? (isZh ? '删除中...' : 'PURGING...') : isZh ? '删除' : 'PURGE'}
          </button>
        </div>
      </div>

      {isCurrentEmailFrozen && frozenNotice && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-mono text-amber-200"
        >
          <span className="flex items-center gap-2">
            <Icon icon="pixelarticons:lock" aria-hidden="true" className="shrink-0" />
            {isZh
              ? `已冻结（禁止写入）：${frozenNotice.email} — 现在可安全执行删除`
              : `Frozen (write-disabled): ${frozenNotice.email} — ready for permanent deletion`}
          </span>
          <button
            type="button"
            disabled={pending !== null}
            onClick={() => executeUnfreeze(frozenNotice.email)}
            className="min-h-7 px-2.5 border border-amber-400/40 bg-black/40 text-amber-200 hover:bg-amber-500/20 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 text-[11px] font-bold uppercase cursor-pointer disabled:opacity-40"
          >
            {pending === 'unfreeze' ? (isZh ? '解冻中...' : 'UNFREEZING...') : isZh ? '解除冻结' : 'UNFREEZE'}
          </button>
        </div>
      )}

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`p-3 border font-mono text-xs flex items-start justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-green-500/10 border-green-500/30 text-green-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          <div className="flex flex-col gap-1.5 min-w-0">
            <div className="flex items-start gap-2">
              <Icon
                icon={feedback.type === 'success' ? 'pixelarticons:check' : 'pixelarticons:close'}
                aria-hidden="true"
                className="text-base shrink-0 mt-0.5"
              />
              <span className="break-words">{feedback.text}</span>
            </div>
            {feedback.blockers && feedback.blockers.length > 0 && (
              <ul className="m-0 pl-6 list-disc flex flex-col gap-0.5 text-red-200/90">
                {feedback.blockers.map((blocker) => (
                  <li key={blocker.code}>{formatBlockerLabel(blocker, isZh)}</li>
                ))}
              </ul>
            )}
          </div>
          <button
            type="button"
            aria-label={isZh ? '关闭提示' : 'Dismiss message'}
            onClick={() => setFeedback(null)}
            className="min-w-7 min-h-7 flex items-center justify-center text-white/50 hover:text-white focus-visible:outline-2 focus-visible:outline-white/70 transition-colors cursor-pointer bg-transparent border-0 shrink-0"
          >
            <Icon icon="pixelarticons:close" aria-hidden="true" />
          </button>
        </div>
      )}

      <dialog
        ref={dialogRef}
        aria-labelledby={dialogTitleId}
        onCancel={(event) => {
          if (pending !== null) {
            event.preventDefault()
          }
        }}
        onClose={(event) => {
          event.currentTarget.returnValue = ''
          setConfirmAction(null)
        }}
        className={`m-auto w-full max-w-md bg-[#0a0a0a]/95 p-6 text-white shadow-2xl backdrop:bg-black/80 backdrop:backdrop-blur-sm border ${
          confirmAction?.kind === 'freeze' ? 'border-amber-500/40' : 'border-red-500/30'
        }`}
      >
        {confirmAction && (
          <div className="flex flex-col gap-6">
            <div className="flex items-start gap-4">
              <div
                className={`w-10 h-10 border flex items-center justify-center text-2xl shrink-0 ${
                  confirmAction.kind === 'freeze'
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-400'
                    : 'bg-red-500/10 border-red-500/30 text-red-500'
                }`}
              >
                <Icon
                  icon={confirmAction.kind === 'freeze' ? 'pixelarticons:lock' : 'pixelarticons:shield-attention'}
                  aria-hidden="true"
                />
              </div>
              <div className="flex flex-col gap-1">
                <h1 id={dialogTitleId} className={`text-white text-base m-0 ${current.fontClass}`}>
                  {confirmAction.kind === 'freeze'
                    ? isZh
                      ? '确认冻结该账号（预备删除）吗？'
                      : 'Confirm Account Freeze (Pre-Deletion)'
                    : isZh
                      ? '确认要彻底删除该账号吗？'
                      : 'Confirm Permanent Account Purge'}
                </h1>
                <p className="text-white/70 text-xs leading-relaxed mt-1 m-0">
                  {confirmAction.kind === 'freeze' ? (
                    isZh ? (
                      <>
                        系统将先检查账号 <strong>{confirmAction.email}</strong> 是否存在运行中/排队中任务、撤回中资产、未结算订单或 Space 外键依赖。
                        全部通过后才会将其置为<b>禁止写入</b>状态并吊销全部登录会话与 API Key（删除前可随时解除冻结）。
                      </>
                    ) : (
                      <>
                        The server will first verify that <strong>{confirmAction.email}</strong> has no running/queued tasks, withdrawing assets, unsettled orders, or Space RESTRICT dependencies.
                        Only if all checks pass will writes be <b>disabled</b> and all active sessions/API keys revoked (reversible before purge).
                      </>
                    )
                  ) : isZh ? (
                    <>
                      您正在请求彻底删除账号 <strong>{confirmAction.email}</strong>（需已处于冻结状态）。
                      这将永久注销该用户，并<b>彻底物理清除</b>其所有生成日志、S3 文件、收藏夹、订单、积分流水、论坛帖子与回复等数据。此操作不可逆！
                    </>
                  ) : (
                    <>
                      You are about to permanently delete <strong>{confirmAction.email}</strong> (account must already be frozen).
                      This will <b>physically erase</b> all generation logs, S3 assets, collections, orders, credit logs, and forum posts/replies. This action is irreversible.
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex gap-3 justify-end">
              <button
                ref={cancelButtonRef}
                type="button"
                autoFocus
                onClick={closeDialog}
                disabled={pending !== null}
                className="min-h-9 px-4 py-2 bg-white/5 border border-white/15 text-white/85 hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/70 text-xs font-mono font-bold uppercase transition-all disabled:opacity-50 cursor-pointer active:scale-95"
              >
                {isZh ? '取消' : 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirmAction.kind === 'freeze') {
                    void executeFreeze(confirmAction.email)
                  } else {
                    void executeDelete(confirmAction.email)
                  }
                }}
                disabled={pending !== null}
                className={`min-h-9 px-4 py-2 text-xs font-mono font-bold uppercase transition-all disabled:opacity-50 cursor-pointer active:scale-95 flex items-center gap-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 ${
                  confirmAction.kind === 'freeze'
                    ? 'bg-amber-950/40 border border-amber-500/40 text-amber-300 hover:bg-amber-500/20 hover:border-amber-400 hover:text-white focus-visible:outline-amber-400'
                    : 'bg-red-950/40 border border-red-500/30 text-red-400 hover:bg-red-500/20 hover:border-red-500 hover:text-white focus-visible:outline-red-400'
                }`}
              >
                {pending !== null ? (
                  <Icon icon="pixelarticons:reload" aria-hidden="true" className="animate-spin" />
                ) : (
                  <Icon
                    icon={confirmAction.kind === 'freeze' ? 'pixelarticons:lock' : 'pixelarticons:trash'}
                    aria-hidden="true"
                  />
                )}
                {confirmAction.kind === 'freeze'
                  ? isZh
                    ? '确认冻结'
                    : 'CONFIRM FREEZE'
                  : isZh
                    ? '确认删除'
                    : 'CONFIRM PURGE'}
              </button>
            </div>
          </div>
        )}
      </dialog>
    </section>
  )
}
