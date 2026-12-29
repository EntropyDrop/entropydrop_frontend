import { useCallback, useEffect, useState } from 'react'
import { apiFetch, apiResponseJson } from '../utils/api'

type State = {
    status: 'checking' | 'available' | 'maintenance' | 'unavailable'
    figureOrdersEnabled: boolean
    digitalTax?: 'inclusive' | 'exclusive'
}

const checking: State = { status: 'checking', figureOrdersEnabled: false }

/** Availability is never inferred from an old profile or a previous visit. */
export function usePaymentStatus() {
    const [state, setState] = useState<State>(checking)
    const [version, setVersion] = useState(0)
    const retry = useCallback(() => {
        setState(checking)
        setVersion(v => v + 1)
    }, [])

    useEffect(() => {
        const controller = new AbortController()
        const timeout = window.setTimeout(() => {
            controller.abort()
            setState({ status: 'unavailable', figureOrdersEnabled: false })
        }, 10_000)
        const onUpdate = (event: Event) => {
            const enabled = (event as CustomEvent).detail
            if (typeof enabled !== 'boolean') return
            controller.abort()
            window.clearTimeout(timeout)
            if (enabled) retry()
            else setState({ status: 'maintenance', figureOrdersEnabled: false })
        }
        const onShow = (event: PageTransitionEvent) => { if (event.persisted) retry() }
        window.addEventListener('payment-status-updated', onUpdate)
        window.addEventListener('pageshow', onShow)
        void apiFetch('/api/orders/payment/status', {
            auth: 'none', cache: 'no-store', signal: controller.signal, skipGlobalError: true,
        }).then(async response => {
            const data = response.ok ? await apiResponseJson(response) : null
            if (controller.signal.aborted) return
            if (typeof data?.payment_enabled !== 'boolean') throw new Error('Missing checkout status')
            setState({
                status: data.payment_enabled ? 'available' : 'maintenance',
                figureOrdersEnabled: data.figure_orders_enabled === true,
                digitalTax: data.digital_tax_behavior === 'inclusive' || data.digital_tax_behavior === 'exclusive'
                    ? data.digital_tax_behavior : undefined,
            })
        }).catch(() => {
            if (!controller.signal.aborted) setState({ status: 'unavailable', figureOrdersEnabled: false })
        }).finally(() => window.clearTimeout(timeout))

        return () => {
            controller.abort()
            window.clearTimeout(timeout)
            window.removeEventListener('payment-status-updated', onUpdate)
            window.removeEventListener('pageshow', onShow)
        }
    }, [version, retry])

    return {
        ...state,
        retry,
        isPaymentEnabled: state.status === 'available',
        isPaymentUnderMaintenance: state.status !== 'available',
        isFigurePaymentEnabled: state.status === 'available' && state.figureOrdersEnabled,
    }
}
