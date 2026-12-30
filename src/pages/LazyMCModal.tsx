import { lazyPreview } from '../components/lazyPreview'
import { SkinModalFrame } from '../components/mcmodal/Frame'

export const MCModal = lazyPreview(
    () => import('../components/MCModal').then(m => m.MCModal),
    ({ current, closeModal, embedded }, retry) => <SkinModalFrame
        current={current} closeModal={closeModal} embedded={embedded}
        error={retry && current.mcmodal.previewUnavailable} retry={retry} />,
)
