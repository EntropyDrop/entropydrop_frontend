import { Component, lazy, Suspense, type ComponentType, type ReactNode } from 'react'
import { loadChunk } from '../utils/lazyModule'
import type { LangData } from '../constants/lang'
import { ConfirmModal } from './ConfirmModal'

type PreviewProps = { current: LangData } & ({ onClose: () => void } | { closeModal: () => void })

/** Keep the underlying page mounted while a preview loads or fails. */
export function lazyPreview<P extends PreviewProps>(
    load: () => Promise<ComponentType<P>>,
    fallback?: (props: P, retry?: () => void) => ReactNode,
) {
    const createPreview = () => lazy(async () => {
        try {
            return { default: await loadChunk(load) }
        } catch (error) {
            // React.lazy caches rejections, even if the user already closed the preview.
            shared = createPreview()
            throw error
        }
    })
    let shared = createPreview()

    return class PreviewBoundary extends Component<P> {
        state = { failed: false, Preview: shared }

        static getDerivedStateFromError() {
            return { failed: true }
        }

        render() {
            const props = this.props as P
            const { current } = props
            const onClose = 'closeModal' in props ? props.closeModal : props.onClose
            const { failed, Preview } = this.state
            const retry = failed ? () => this.setState({ failed: false, Preview: shared }) : undefined
            const notice = fallback ? fallback(props, retry) : (
                <ConfirmModal
                    isOpen
                    current={current}
                    title={current.orders.preview}
                    message={failed ? current.mcmodal.previewUnavailable : current.mcmodal.loading}
                    onClose={onClose}
                    confirmText={failed ? current.figurePrint.retry : current.modal.cancel}
                    onConfirm={retry}
                />
            )
            if (failed) return notice
            return <Suspense fallback={notice}><Preview {...this.props} /></Suspense>
        }
    }
}
